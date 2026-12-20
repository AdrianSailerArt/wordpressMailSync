<script setup lang="ts">
/** Neuer SEO-Titel für einen veröffentlichten Beitrag: Vorschläge vom Modell, bearbeiten, freigeben. */
import { computed, onMounted, ref, useId } from "vue";
import { META_MAX, SEO_TITLE_GOOD, SEO_TITLE_MAX, unknownFacts } from "../../../../shared/seo";
import { api, type SeoProposal, type StatisticsRange } from "../../api";
import Icon from "../Icon.vue";

const props = defineProps<{ link: string; range: StatisticsRange }>();
const emit = defineEmits<{ close: []; saved: [changed: Record<string, string>] }>();

const id = useId();
const proposal = ref<SeoProposal | null>(null);
const title = ref("");
const description = ref("");
const busy = ref<"" | "load" | "save">("");
const error = ref("");

const load = async () => {
  busy.value = "load";
  error.value = "";
  try {
    const result = await api.seoProposal(props.link, props.range);
    proposal.value = result;
    title.value = result.titles[0]!;
    description.value = result.meta_description;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = "";
  }
};
onMounted(load);

const save = async () => {
  if (!proposal.value) return;
  const { seo_title, meta_description } = proposal.value.post;
  busy.value = "save";
  error.value = "";
  try {
    emit("saved", await api.publishSeo({ link: props.link, seo_title: title.value, meta_description: description.value, previous: { seo_title, meta_description } }));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = "";
  }
};

const unknown = computed(() => (proposal.value ? unknownFacts(`${title.value}\n${description.value}`, `${proposal.value.post.title}\n${proposal.value.post.text}`) : []));
const valid = computed(() => !!title.value.trim() && title.value.length <= SEO_TITLE_MAX && description.value.length <= META_MAX);
</script>

<template>
  <section class="border border-line p-4 text-left" :aria-labelledby="`${id}-h`">
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <h3 :id="`${id}-h`" class="mr-auto text-sm font-semibold">Titel bei Google verbessern</h3>
      <button v-if="busy === 'load'" type="button" class="btn btn-sm btn-danger" @click="api.cancelLlm()"><Icon name="stop" :size="13" />Abbrechen</button>
      <button v-else-if="proposal" type="button" class="btn btn-sm" :disabled="!!busy" @click="load"><Icon name="refresh" :size="13" />Neue Vorschläge</button>
    </div>

    <div v-if="busy === 'load'" class="space-y-2" role="status">
      <p class="text-sm">Das Modell liest den Beitrag und schreibt Vorschläge. Lokal kann das eine Minute dauern.</p>
      <div v-for="n in 3" :key="n" class="skeleton h-8" />
    </div>

    <form v-else-if="proposal" class="space-y-4" @submit.prevent="save">
      <dl class="text-sm">
        <dt class="label">Bisher bei Google</dt>
        <dd class="font-medium break-words">{{ proposal.post.shown }}</dd>
        <dd class="break-words text-fg-muted">{{ proposal.post.meta_description || "Keine eigene Beschreibung" }}</dd>
      </dl>

      <fieldset>
        <legend class="label">Vorschläge</legend>
        <label v-for="t in proposal.titles" :key="t" class="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
          <input v-model="title" type="radio" :name="`${id}-t`" :value="t" /><span class="min-w-0 break-words">{{ t }}</span>
        </label>
      </fieldset>

      <div>
        <label :for="`${id}-title`" class="label">Neuer Titel</label>
        <input :id="`${id}-title`" v-model="title" class="field" required :maxlength="SEO_TITLE_MAX" :aria-describedby="`${id}-title-n`" />
        <p :id="`${id}-title-n`" class="mt-1 text-xs text-fg-muted tabular-nums">
          {{ title.length }} von {{ SEO_TITLE_MAX }} Zeichen<template v-if="title.length > SEO_TITLE_GOOD"> · ab etwa {{ SEO_TITLE_GOOD }} kürzt Google</template>
        </p>
      </div>
      <div>
        <label :for="`${id}-desc`" class="label">Neue Beschreibung</label>
        <textarea :id="`${id}-desc`" v-model="description" rows="3" class="field" :maxlength="META_MAX" :aria-describedby="`${id}-desc-n`" />
        <p :id="`${id}-desc-n`" class="mt-1 text-xs text-fg-muted tabular-nums">{{ description.length }} von {{ META_MAX }} Zeichen</p>
      </div>

      <div aria-live="polite">
        <p v-if="unknown.length" class="alert alert-warn"><Icon name="alert" class="mt-0.5" />Bitte prüfen: {{ unknown.join(", ") }} steht nicht im Beitrag.</p>
      </div>
      <p class="text-xs text-fg-muted">Geändert werden nur Titel und Beschreibung für Suchmaschinen. Überschrift, Text und Adresse bleiben. Google übernimmt das nach Tagen bis Wochen und zeigt manchmal einen eigenen Titel.</p>

      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" class="btn" :disabled="!!busy" @click="emit('close')">Schließen</button>
        <button type="submit" class="btn btn-primary" :disabled="!valid || !!busy"><Icon name="send" />{{ busy === "save" ? "Wird geändert …" : "In WordPress ändern" }}</button>
      </div>
    </form>

    <div v-if="error" class="alert alert-error mt-3" role="alert">
      <Icon name="alert" class="mt-0.5" /><span class="min-w-0 flex-1 break-words">{{ error }}</span>
      <template v-if="!proposal">
        <button type="button" class="btn btn-sm" @click="load">Erneut versuchen</button>
        <button type="button" class="btn btn-sm" @click="emit('close')">Schließen</button>
      </template>
    </div>
  </section>
</template>
