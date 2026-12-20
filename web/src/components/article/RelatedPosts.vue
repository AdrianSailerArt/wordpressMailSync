<script setup lang="ts">
/**
 * Veröffentlichte Beiträge der Website zum selben Thema: unter „Mehr zum Thema“ verlinken oder – bei Zusatzterminen
 * und Verlegungen – den vorhandenen Beitrag aktualisieren, statt einen zweiten zu veröffentlichen.
 */
import { computed, ref, useId, watch } from "vue";
import { api, formatDate, type InternalLink, type WpPost } from "../../api";
import Icon from "../Icon.vue";

const props = defineProps<{
  uid: number;
  /** ändert sich, wenn der Entwurf gespeichert wurde – dann neu vorschlagen */
  savedKey: string;
  links: InternalLink[];
  /** ungespeicherte Änderungen gingen beim Wechsel zur Aktualisierung verloren */
  dirty: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{ change: [InternalLink[]]; update: [WpPost] }>();

const id = useId();
const available = ref(true);
const loading = ref(false);
const error = ref("");
const suggestions = ref<WpPost[]>([]);
const results = ref<WpPost[]>([]);
const query = ref("");
/** Suchbegriff der angezeigten Ergebnisse; leer = Vorschläge */
const searched = ref("");
const posts = computed(() => (searched.value ? results.value : suggestions.value));

/** Nur die letzte Anfrage zählt – eine langsame ältere Antwort darf die neue Liste nicht überschreiben */
let request = 0;
const run = async (load: () => Promise<void>) => {
  const current = ++request;
  loading.value = true;
  error.value = "";
  try {
    await load();
  } catch (e) {
    if (current === request) error.value = (e as Error).message;
  } finally {
    if (current === request) loading.value = false;
  }
};

const suggest = () => run(async () => {
  const uid = props.uid;
  const r = await api.relatedPosts(uid);
  if (uid !== props.uid) return;
  available.value = r.available;
  suggestions.value = r.items;
});

const search = () => {
  const q = query.value.trim();
  if (!q) return reset();
  return run(async () => {
    results.value = await api.searchPosts(q);
    searched.value = q;
  });
};
const reset = () => {
  query.value = "";
  searched.value = "";
  error.value = "";
};
watch(() => [props.uid, props.savedKey], suggest, { immediate: true });

const linked = (p: WpPost) => props.links.some((l) => l.url === p.link);
const toggle = (p: WpPost) =>
  emit("change", linked(p) ? props.links.filter((l) => l.url !== p.link) : [...props.links, { url: p.link, title: p.title }]);
/** Gewählte Links, die nicht in der angezeigten Liste stehen */
const elsewhere = computed(() => props.links.filter((l) => !posts.value.some((p) => p.link === l.url)));
</script>

<template>
  <section v-if="available" :aria-labelledby="id">
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <Icon name="layers" class="text-fg-muted" />
      <h3 :id="id" class="text-sm font-semibold">Passende Beiträge auf der Website</h3>
      <span class="text-xs text-fg-muted">
        {{ searched ? `${results.length} Treffer für „${searched}“` : "verlinken oder statt eines neuen Beitrags aktualisieren" }}
      </span>
    </div>

    <form class="mb-3 flex flex-wrap items-end gap-2" role="search" @submit.prevent="search">
      <div class="min-w-0 flex-1">
        <label :for="`${id}-q`" class="label">Andere Beiträge suchen</label>
        <input :id="`${id}-q`" v-model="query" type="search" class="field" placeholder="z. B. Bandname" />
      </div>
      <button type="submit" class="btn" :disabled="loading"><Icon :name="loading ? 'refresh' : 'search'" :class="loading && 'animate-spin'" />Suchen</button>
      <button v-if="searched" type="button" class="btn" @click="reset">Vorschläge zeigen</button>
    </form>

    <div aria-live="polite">
      <p v-if="error" class="alert alert-error mb-3 text-xs">
        <Icon name="alert" :size="14" class="mt-0.5" />
        <span class="min-w-0 break-words">Beiträge nicht abrufbar: {{ error }}</span>
        <button type="button" class="ml-auto shrink-0 underline underline-offset-2" @click="query.trim() ? search() : suggest()">Erneut versuchen</button>
      </p>
      <div v-if="loading && !posts.length" class="space-y-2"><div v-for="n in 3" :key="n" class="skeleton h-12" /></div>
      <p v-else-if="!posts.length && !error" class="empty py-6">
        {{ searched ? `Nichts gefunden für „${searched}“.` : "Noch kein passender Beitrag. Oben nach Band oder Thema suchen." }}
      </p>
      <ul v-else-if="posts.length" class="divide-y divide-line-soft border border-line">
        <li v-for="p in posts" :key="p.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
          <div class="min-w-0 flex-1 basis-60">
            <a :href="p.link" target="_blank" rel="noopener" class="text-sm font-medium break-words underline-offset-2 hover:underline">{{ p.title }}</a>
            <p class="text-xs text-fg-muted">{{ formatDate(p.date) }}<template v-if="p.matched?.length"> · passt: {{ p.matched.join(", ") }}</template></p>
          </div>
          <label class="flex min-h-7 cursor-pointer items-center gap-2 text-xs font-semibold">
            <input type="checkbox" :checked="linked(p)" :aria-label="`Verlinken: ${p.title}`" @change="toggle(p)" />Verlinken
          </label>
          <button
            type="button" class="btn btn-sm" :disabled="dirty || busy" :aria-label="`Aktualisieren: ${p.title}`"
            :title="dirty ? 'Erst den Entwurf speichern' : 'Diesen Beitrag mit den Neuigkeiten aus der Mail ergänzen'" @click="emit('update', p)"
          ><Icon name="pencil" :size="13" />Aktualisieren</button>
        </li>
      </ul>
    </div>

    <div v-if="elsewhere.length" class="mt-3 flex flex-wrap items-center gap-2 text-xs">
      <span class="text-fg-muted">Außerdem verlinkt:</span>
      <button v-for="l in elsewhere" :key="l.url" type="button" class="btn btn-sm max-w-full" :aria-label="`Link entfernen: ${l.title}`" @click="emit('change', links.filter((x) => x.url !== l.url))">
        <span class="truncate">{{ l.title }}</span><Icon name="x" :size="12" />
      </button>
    </div>
  </section>
</template>
