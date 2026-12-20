<script setup lang="ts">
/** Vorgeschlagene Aktualisierung eines veröffentlichten Beitrags prüfen, bearbeiten und freigeben. */
import { computed, ref, useId, watch } from "vue";
import type { PostUpdateView, Replacement } from "../../api";
import Icon from "../Icon.vue";
import MailCompare from "../MailCompare.vue";

const props = defineProps<{ update: PostUpdateView; busy: string }>();
const emit = defineEmits<{ save: [{ note_html: string; replacements: Replacement[] }]; publish: []; discard: [] }>();

const id = useId();
const note = ref("");
const replacements = ref<Replacement[]>([]);
watch(() => props.update, (u) => {
  note.value = u.note_html;
  replacements.value = u.replacements.map((r) => ({ ...r }));
}, { immediate: true });

const dirty = computed(() => note.value !== props.update.note_html || JSON.stringify(replacements.value) !== JSON.stringify(props.update.replacements));
const unchanged = computed(() => props.update.result === props.update.post.content);
const skipped = (r: Replacement) => props.update.skipped.includes(r.old);
const publishHint = computed(() => (dirty.value ? "Erst speichern" : unchanged.value ? "Noch keine Änderung am Beitrag" : "Änderungen in WordPress übernehmen"));
</script>

<template>
  <div class="space-y-6">
    <div>
      <p class="eyebrow">Beitrag aktualisieren</p>
      <h3 class="mt-1 text-base font-semibold">
        <a :href="update.post.link" target="_blank" rel="noopener" class="break-words underline underline-offset-2">{{ update.post.title }}</a>
      </h3>
      <p v-if="update.reason" class="mt-1 text-sm text-fg-muted">{{ update.reason }}</p>
    </div>

    <p v-if="update.unknownDates.length" class="alert alert-warn" role="alert">
      <Icon name="alert" class="mt-0.5" />
      <span>Bitte prüfen: {{ update.unknownDates.join(", ") }} steht weder in der Mail noch im bisherigen Beitrag.</span>
    </p>

    <div>
      <label :for="`${id}-note`" class="label">Absatz „Update vom …“ <span class="font-normal text-fg-muted">steht ganz oben · HTML</span></label>
      <textarea :id="`${id}-note`" v-model="note" rows="5" class="field font-mono text-xs leading-relaxed" />
    </div>

    <fieldset>
      <legend class="label">Stellen im Beitrag ersetzen</legend>
      <p v-if="!replacements.length" class="text-sm text-fg-muted">Keine – der bisherige Text bleibt unverändert.</p>
      <ul v-else class="space-y-3">
        <li v-for="(r, i) in replacements" :key="i" class="border border-line p-3">
          <div class="grid gap-3 md:grid-cols-2">
            <div>
              <label :for="`${id}-old-${i}`" class="label">Bisher</label>
              <textarea :id="`${id}-old-${i}`" v-model="r.old" rows="2" class="field" :aria-describedby="skipped(r) ? `${id}-skip-${i}` : undefined" />
            </div>
            <div>
              <label :for="`${id}-new-${i}`" class="label">Neu</label>
              <textarea :id="`${id}-new-${i}`" v-model="r.new" rows="2" class="field" />
            </div>
          </div>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <p v-if="skipped(r)" :id="`${id}-skip-${i}`" class="flex items-center gap-1.5 text-xs font-medium text-danger">
              <Icon name="alert" :size="13" />Nicht ersetzt: Die Stelle kommt im Beitrag nicht genau einmal vor.
            </p>
            <button type="button" class="btn btn-sm ml-auto" :aria-label="`Ersetzung ${i + 1} entfernen`" @click="replacements.splice(i, 1)"><Icon name="trash" :size="13" />Entfernen</button>
          </div>
        </li>
      </ul>
      <button type="button" class="btn btn-sm mt-3" @click="replacements.push({ old: '', new: '' })"><Icon name="plus" :size="13" />Stelle hinzufügen</button>
    </fieldset>

    <div>
      <h4 class="label">Vergleich</h4>
      <p v-if="dirty" class="mb-2 text-xs text-fg-muted">Zeigt den zuletzt gespeicherten Stand.</p>
      <MailCompare :original="update.post.content" original-html :html="update.result" title="" :labels="['Bisheriger Beitrag', 'Nach der Aktualisierung']" />
    </div>

    <div class="sticky bottom-20 z-10 flex flex-wrap items-center gap-2 border border-line bg-surface px-3 py-2.5 lg:bottom-4">
      <button type="button" class="btn mr-auto" :disabled="!!busy" @click="emit('discard')"><Icon name="x" />Verwerfen</button>
      <button type="button" class="btn" :disabled="!dirty || !!busy" @click="emit('save', { note_html: note, replacements })"><Icon name="save" />{{ busy === "save" ? "Speichert …" : "Speichern" }}</button>
      <button type="button" class="btn btn-primary" :disabled="dirty || unchanged || !!busy" :title="publishHint" @click="emit('publish')"><Icon name="send" />{{ busy === "publish" ? "Aktualisiert …" : "Beitrag aktualisieren" }}</button>
    </div>
  </div>
</template>
