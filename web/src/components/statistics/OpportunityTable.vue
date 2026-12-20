<script setup lang="ts">
/** SEO-Chancen: viel gesehen, kaum geklickt – mit Tipp und der Möglichkeit, unpassende Begriffe auszublenden. */
import { computed, ref } from "vue";
import { api, formatDate, formatNumber, formatPosition, type Insights, type OpportunityKind, type StatisticsRange } from "../../api";
import Icon from "../Icon.vue";
import Panel from "../Panel.vue";
import SeoTitleEditor from "./SeoTitleEditor.vue";

const props = defineProps<{ items: Insights["opportunities"]; range: StatisticsRange }>();
/** ausgeblendete Suchbegriffe */
const ignored = defineModel<string[]>("ignored", { required: true });
/** Beitragsadresse → wann der SEO-Titel geändert wurde */
const changed = defineModel<Record<string, string>>("changed", { required: true });
/** Suchbegriff, zu dessen Beitrag gerade Titel vorgeschlagen werden */
const editing = ref("");
const isHome = (link: string) => new URL(link).pathname === "/";
const onSaved = (next: Record<string, string>) => {
  changed.value = next;
  editing.value = "";
};

const TIP: Record<OpportunityKind, { label: string; badge: string; text: string }> = {
  snippet: { label: "Titel schärfen", badge: "badge-amber", text: "Steht weit oben, wird aber kaum angeklickt." },
  content: { label: "Inhalt ausbauen", badge: "badge-sky", text: "Knapp hinter den ersten Treffern." },
};
const SHORT = 10;
const showAll = ref(false);
const showIgnored = ref(false);
const error = ref("");

const hidden = computed(() => new Set(ignored.value));
const matching = computed(() => props.items.filter((o) => hidden.value.has(o.query) === showIgnored.value));
const rows = computed(() => (showAll.value ? matching.value : matching.value.slice(0, SHORT)));
const hiddenCount = computed(() => props.items.filter((o) => hidden.value.has(o.query)).length);

const toggle = async (query: string) => {
  error.value = "";
  try {
    ignored.value = await api.ignoreQuery(query, !hidden.value.has(query));
    if (!hiddenCount.value) showIgnored.value = false;
  } catch (e) {
    error.value = (e as Error).message;
  }
};
</script>

<template>
  <Panel title="SEO-Chancen">
    <template #actions>
      <button v-if="hiddenCount || showIgnored" type="button" class="btn btn-sm" :aria-pressed="showIgnored" @click="showIgnored = !showIgnored">
        {{ showIgnored ? "Zurück zu den Chancen" : `${hiddenCount} ausgeblendet` }}
      </button>
    </template>
    <p class="mb-4 max-w-3xl text-sm text-fg-muted">
      Suchbegriffe, bei denen deine Website oft auf Position 1 bis 15 erscheint, aber kaum jemand klickt.
      <b class="text-fg">Titel schärfen:</b> SEO-Titel und Beschreibung des Beitrags überarbeiten.
      <b class="text-fg">Inhalt ausbauen:</b> Beitrag ergänzen und von anderen Beiträgen verlinken.
    </p>
    <p v-if="error" class="alert alert-error mb-4" role="alert"><Icon name="alert" class="mt-0.5" />{{ error }}</p>
    <p v-if="!matching.length" class="text-sm text-fg-muted">Keine auffälligen Suchbegriffe im Zeitraum. Ein längerer Zeitraum zeigt oft mehr.</p>
    <table v-else class="w-full text-sm">
      <caption class="sr-only">Suchbegriffe mit vielen Einblendungen und wenigen Klicks</caption>
      <thead>
        <tr class="eyebrow text-right">
          <th scope="col" class="pb-2 text-left">Suchbegriff</th>
          <th scope="col" class="hidden pb-2 pl-4 text-left md:table-cell">Tipp</th>
          <th scope="col" class="pb-2 pl-3"><span class="sm:hidden">Gesehen</span><span class="hidden sm:inline">Einblendungen</span></th>
          <th scope="col" class="hidden pb-2 pl-3 sm:table-cell">Klicks</th>
          <th scope="col" class="hidden pb-2 pl-3 sm:table-cell">Position</th>
          <th scope="col" class="pb-2"><span class="sr-only">Ausblenden</span></th>
        </tr>
      </thead>
      <tbody>
        <template v-for="o in rows" :key="o.query">
        <tr class="border-t border-line-soft text-right align-top">
          <td class="py-2.5 text-left">
            <span class="font-semibold break-words">{{ o.query }}</span>
            <a :href="o.link" target="_blank" rel="noopener" class="mt-0.5 block text-xs text-fg-muted underline-offset-2 hover:underline">{{ o.title }}</a>
            <span v-if="changed[o.link]" class="badge badge-green mt-1 mr-1">Titel geändert am {{ formatDate(changed[o.link]!) }}</span>
            <button v-if="!isHome(o.link)" type="button" class="btn btn-sm mt-1.5" :aria-expanded="editing === o.query" :aria-label="`Titel verbessern: ${o.title}, Suchbegriff ${o.query}`" :disabled="!!editing && editing !== o.query" @click="editing = editing === o.query ? '' : o.query">
              <Icon name="sparkles" :size="13" />Titel verbessern
            </button>
            <span class="badge mt-1 md:hidden" :class="TIP[o.kind].badge">{{ TIP[o.kind].label }}</span>
          </td>
          <td class="hidden py-2.5 pl-4 text-left md:table-cell">
            <span class="badge" :class="TIP[o.kind].badge">{{ TIP[o.kind].label }}</span>
            <span class="mt-0.5 block text-xs text-fg-muted">{{ TIP[o.kind].text }}</span>
          </td>
          <td class="py-2.5 pl-3 font-bold tabular-nums">{{ formatNumber(o.impressions) }}</td>
          <td class="hidden py-2.5 pl-3 tabular-nums sm:table-cell">{{ formatNumber(o.clicks) }}</td>
          <td class="hidden py-2.5 pl-3 tabular-nums sm:table-cell">{{ formatPosition(o.position) }}</td>
          <td class="py-1.5 pl-2">
            <button type="button" class="btn btn-ghost btn-icon" :aria-label="`„${o.query}“ ${showIgnored ? 'wieder anzeigen' : 'ausblenden'}`" :title="showIgnored ? 'Wieder anzeigen' : 'Ausblenden'" @click="toggle(o.query)">
              <Icon :name="showIgnored ? 'plus' : 'x'" :size="14" />
            </button>
          </td>
        </tr>
        <tr v-if="editing === o.query"><td colspan="6" class="pb-4"><SeoTitleEditor :link="o.link" :range="range" @close="editing = ''" @saved="onSaved" /></td></tr>
        </template>
      </tbody>
    </table>
    <button v-if="matching.length > SHORT" type="button" class="btn btn-sm mt-3" :aria-expanded="showAll" @click="showAll = !showAll">
      {{ showAll ? "Weniger zeigen" : `Alle ${matching.length} Begriffe` }}
    </button>
  </Panel>
</template>
