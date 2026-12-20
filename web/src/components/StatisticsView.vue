<script setup lang="ts">
/** Statistik in vier Reitern: Überblick, Beiträge, Suche, Herkunft. */
import { computed, ref, watch } from "vue";
import {
  api, formatDate, formatDay, formatNumber, formatPosition,
  type Insights, type Statistics, type StatisticsRange,
} from "../api";
import { trendsOf } from "../trends";
import SearchChart from "./charts/SearchChart.vue";
import ViewsChart from "./charts/ViewsChart.vue";
import Icon from "./Icon.vue";
import PageHeader from "./PageHeader.vue";
import Panel from "./Panel.vue";
import RankList from "./RankList.vue";
import StatTile from "./StatTile.vue";
import MoverList from "./statistics/MoverList.vue";
import OpportunityTable from "./statistics/OpportunityTable.vue";
import OriginPanel from "./statistics/OriginPanel.vue";
import PostsTable from "./statistics/PostsTable.vue";
import SourcePanel from "./statistics/SourcePanel.vue";
import SpeedPanel from "./statistics/SpeedPanel.vue";
import TopicTable from "./statistics/TopicTable.vue";
import TabBar from "./TabBar.vue";

const tabs = [
  { id: "overview", label: "Überblick" }, { id: "posts", label: "Beiträge" }, { id: "search", label: "Suche" }, { id: "origin", label: "Herkunft" },
] as const;
const tab = ref<(typeof tabs)[number]["id"]>("overview");
const ranges: StatisticsRange[] = [7, 30, 90];
const range = ref<StatisticsRange>(30);
const stats = ref<Statistics | null>(null);
/** Auswertungen kommen ein paar Sekunden nach dem Überblick */
const insights = ref<Insights | null>(null);
const ignored = ref<string[]>([]);
const seoChanged = ref<Record<string, string>>({});
const error = ref("");
const loading = ref(false);
const hideBots = ref(false);

let request = 0;
const load = async (refresh = false) => {
  const current = ++request;
  loading.value = true;
  error.value = "";
  try {
    const result = await api.statistics(range.value, refresh);
    // Antwort einer überholten Auswahl verwerfen
    if (current !== request) return;
    // Auswertungen eines anderen Zeitraums nicht neben den neuen Zahlen stehen lassen
    if (insights.value?.range !== result.range) insights.value = null;
    stats.value = result;
    const more = await api.insights(range.value, refresh);
    if (current !== request) return;
    ignored.value = more.ignored;
    seoChanged.value = more.seoChanged;
    insights.value = more;
  } catch (e) {
    if (current === request) error.value = (e as Error).message;
  } finally {
    if (current === request) loading.value = false;
  }
};
watch(range, () => load(), { immediate: true });

/** der gewählte Zeitraum ist noch nicht da – alte Zahlen blass zeigen */
const stale = computed(() => loading.value && stats.value?.range !== range.value);
const problems = computed(() => [...new Set(Object.values({ ...stats.value?.errors, ...insights.value?.errors }))]);
const real = computed(() => {
  const t = stats.value?.totals;
  return t && t.suspicious !== null ? t.views - t.suspicious : null;
});
const botShare = computed(() => {
  const t = stats.value?.totals;
  return t?.suspicious && t.views ? Math.round((t.suspicious / t.views) * 100) : 0;
});
const search = computed(() => stats.value?.totals.search ?? null);
const comparison = computed(() => insights.value?.comparison);
const topPosts = computed(() => (stats.value?.topPosts ?? []).map((p) => ({ name: p.title, value: p.views, link: p.link })));
const referrers = computed(() => (stats.value?.referrers ?? []).map((r) => ({ name: r.name, value: r.views })));
const queries = computed(() => (stats.value?.queries ?? []).map((q) => ({
  name: q.query, value: q.clicks, detail: `${formatNumber(q.impressions)} ${q.impressions === 1 ? "Einblendung" : "Einblendungen"} · Position ${formatPosition(q.position)}`,
})));
const DEVICES: Record<string, string> = { MOBILE: "Handy", DESKTOP: "Desktop", TABLET: "Tablet" };
const devices = computed(() => (insights.value?.devices ?? []).map((d) => ({ name: DEVICES[d.device] ?? d.device, value: d.clicks, detail: `Position ${formatPosition(d.position)}` })));
const sections = computed(() => (insights.value?.sections ?? []).slice(0, 10).map((s) => ({ name: s.name, value: s.clicks, detail: `${formatNumber(s.pages)} ${s.pages === 1 ? "Seite" : "Seiten"} bei Google` })));
</script>

<template>
  <div>
    <PageHeader title="Statistik">
      <template #description>
        <template v-if="stats">{{ formatDay(stats.from) }} bis {{ formatDay(stats.to) }} · abgerufen {{ formatDate(stats.fetchedAt) }}</template>
        <template v-else>Besucher, Herkunft und Erfolg deiner Beiträge.</template>
      </template>
      <template #actions>
        <div class="segmented" role="group" aria-label="Zeitraum">
          <button v-for="r in ranges" :key="r" type="button" class="min-h-9" :aria-pressed="range === r" @click="range = r">{{ r }} Tage</button>
        </div>
        <button type="button" class="btn" :disabled="loading" @click="load(true)">
          <Icon name="refresh" :class="loading && 'animate-spin motion-reduce:animate-none'" />{{ loading ? "Lädt …" : "Aktualisieren" }}
        </button>
      </template>
    </PageHeader>

    <div aria-live="polite">
      <div v-if="error" class="alert alert-error mb-6">
        <Icon name="alert" class="mt-0.5" />
        <span class="min-w-0 flex-1 break-words">{{ error }}</span>
        <button type="button" class="btn btn-sm" @click="load()">Erneut versuchen</button>
      </div>
      <div v-if="problems.length" class="alert alert-warn mb-6">
        <Icon name="alert" class="mt-0.5" />
        <div class="min-w-0 flex-1"><p class="font-semibold">Ein Teil der Daten fehlt</p><p v-for="p in problems" :key="p" class="break-words">{{ p }}</p></div>
        <button type="button" class="btn btn-sm" :disabled="loading" @click="load()">Erneut versuchen</button>
      </div>
      <p v-if="loading && !stats" class="sr-only">Statistik wird geladen</p>
    </div>

    <div v-if="!stats && loading" class="space-y-6" aria-hidden="true">
      <div class="grid grid-cols-2 gap-4 lg:grid-cols-4"><div v-for="i in 4" :key="i" class="skeleton h-36" /></div>
      <div class="skeleton h-72" /><div class="skeleton h-96" />
    </div>

    <template v-else-if="stats">
      <TabBar v-model="tab" :tabs="tabs" label="Bereiche der Statistik" class="mb-6" />
      <div :id="`panel-${tab}`" role="tabpanel" :aria-labelledby="`tab-${tab}`" class="space-y-6 transition-opacity" :class="stale && 'opacity-50'" :aria-busy="loading">
        <template v-if="tab === 'overview'">
          <dl class="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Echte Aufrufe" :value="real === null ? '–' : formatNumber(real)" :hint="real === null ? 'braucht Jetpack und Google Analytics' : `vermutlich, von ${formatNumber(stats.totals.views)}${botShare ? ` – ${botShare} % Bots` : ''}`" />
            <StatTile label="Aktive Besuche" :value="comparison?.visits ? formatNumber(comparison.visits.current) : insights ? '–' : '…'" :trends="trendsOf(comparison?.visits)" />
            <StatTile label="Google-Klicks" :value="search ? formatNumber(search.clicks) : '–'" :trends="trendsOf(comparison?.clicks)" />
            <StatTile label="Einblendungen" :value="search ? formatNumber(search.impressions) : '–'" :trends="trendsOf(comparison?.impressions)" />
          </dl>
          <div class="grid gap-6 xl:grid-cols-2">
            <Panel v-if="stats.days.length" title="Aufrufe pro Tag">
              <template #actions>
                <label v-if="stats.totals.suspicious" class="flex min-h-6 cursor-pointer items-center gap-2 text-xs"><input v-model="hideBots" type="checkbox" />Bots ausblenden</label>
              </template>
              <ViewsChart :days="stats.days" :hide-bots="hideBots" />
            </Panel>
            <Panel v-if="stats.searchDays.length" title="Google-Suche pro Tag"><SearchChart :days="stats.searchDays" /></Panel>
          </div>
          <div class="grid gap-6 lg:grid-cols-2">
            <Panel title="Meistgelesen auf der Website"><RankList :items="topPosts" empty="Keine Aufrufe im Zeitraum." /></Panel>
            <Panel title="Woher die Aufrufe kommen"><RankList :items="referrers" empty="Keine Verweise im Zeitraum." /></Panel>
          </div>
          <p class="text-xs text-fg-muted">Aktive Besuche: Sitzungen in Google Analytics über 10 Sekunden oder mit mehreren Seiten, ohne Bot-Länder. Verglichen wird mit dem gleich langen Zeitraum davor und denselben Wochentagen im Vorjahr.</p>
        </template>

        <PostsTable v-if="tab === 'posts'" :posts="stats.posts" :views-floor="stats.viewsFloor" :views-available="!stats.errors.jetpack" :search-available="!stats.errors.search" :real-views="!stats.errors.analytics" />
        <OriginPanel v-if="tab === 'origin' && stats.countries.length" :stats="stats" />

        <div v-if="tab !== 'overview' && !insights && loading" class="grid gap-6 lg:grid-cols-2" aria-hidden="true"><div class="skeleton h-72" /><div class="skeleton h-72" /></div>
        <template v-else-if="insights && tab === 'posts'">
          <div class="grid items-start gap-6 xl:grid-cols-3">
            <TopicTable title="Welche Themen laufen" name-label="Thema" :items="insights.topics" empty="Noch keine Beiträge." />
            <TopicTable title="Welche Schlagwörter laufen" name-label="Schlagwort" :items="insights.tags" empty="Noch kein Schlagwort mit mindestens zwei Beiträgen." />
            <Panel title="Google-Klicks nach Bereich"><RankList :items="sections" empty="Keine Klicks im Zeitraum." /></Panel>
          </div>
          <p class="text-xs text-fg-muted">Themen erkennt Bühnenpost an Wörtern im Titel, ein Beitrag kann zu mehreren gehören. Bereiche gelten für die ganze Website.</p>
        </template>
        <template v-else-if="insights && tab === 'search'">
          <OpportunityTable v-model:ignored="ignored" v-model:changed="seoChanged" :range="insights.range" :items="insights.opportunities" />
          <div class="grid items-start gap-6 lg:grid-cols-2">
            <MoverList title="Gewinner" :items="insights.winners" empty="Keine Seite mit deutlich mehr Klicks als im Zeitraum davor." />
            <MoverList title="Verlierer" :items="insights.losers" empty="Keine Seite mit deutlich weniger Klicks als im Zeitraum davor." />
            <Panel title="Suchbegriffe nach Klicks"><RankList :items="queries" empty="Keine Suchbegriffe im Zeitraum." /></Panel>
            <Panel title="Klicks nach Gerät"><RankList :items="devices" empty="Keine Klicks im Zeitraum." /></Panel>
          </div>
        </template>
        <div v-else-if="insights && tab === 'origin'" class="grid items-start gap-6 lg:grid-cols-2">
          <SourcePanel :sources="insights.sources" :pages="insights.aiPages" />
          <SpeedPanel />
        </div>
      </div>
    </template>
  </div>
</template>
