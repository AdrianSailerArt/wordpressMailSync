<script setup lang="ts">
/** Erfolg der über Bühnenpost veröffentlichten Beiträge, sortierbar. */
import { computed, ref } from "vue";
import { formatDuration, formatNumber, formatPosition, type PostStat } from "../../api";

/** realViews: Aufrufe ohne Bot-Länder aus Google Analytics; sonst ersatzweise die von Jetpack */
const props = defineProps<{ posts: PostStat[]; viewsFloor: number; searchAvailable: boolean; viewsAvailable: boolean; realViews: boolean }>();

type Column = "publishedAt" | "views" | "duration" | "clicks" | "impressions" | "position";
const columns: { id: Column; label: string; class: string }[] = [
  { id: "publishedAt", label: "Datum", class: "hidden md:table-cell" },
  { id: "views", label: "Aufrufe", class: "" },
  { id: "duration", label: "Dauer", class: "hidden lg:table-cell" },
  { id: "clicks", label: "Klicks", class: "" },
  { id: "impressions", label: "Einblendungen", class: "hidden md:table-cell" },
  { id: "position", label: "Position", class: "hidden sm:table-cell" },
];
const sort = ref<Column>("clicks");
const showAll = ref(false);
const SHORT = 10;

const viewsOf = (p: PostStat) => (props.realViews ? p.realViews : p.views);
const value = (p: PostStat, column: Column): number => {
  switch (column) {
    case "publishedAt": return Date.parse(p.publishedAt);
    case "views": return viewsOf(p) ?? -1;
    case "duration": return p.duration ?? -1;
    // Position 1 ist die beste, deshalb umgekehrt
    case "position": return p.search ? -p.search.position : -Infinity;
    default: return p.search?.[column] ?? -1;
  }
};
const sorted = computed(() => [...props.posts].sort((a, b) => value(b, sort.value) - value(a, sort.value) || (viewsOf(b) ?? 0) - (viewsOf(a) ?? 0)));
const rows = computed(() => (showAll.value ? sorted.value : sorted.value.slice(0, SHORT)));

const cell = (p: PostStat, column: Column): string => {
  switch (column) {
    case "publishedAt": return new Date(p.publishedAt).toLocaleDateString("de-DE", { dateStyle: "medium" });
    case "duration": return p.duration === null ? "–" : formatDuration(p.duration);
    case "views": return props.realViews ? formatNumber(p.realViews ?? 0) : !props.viewsAvailable ? "–" : p.views !== null ? formatNumber(p.views) : props.viewsFloor ? `≤ ${props.viewsFloor}` : "0";
    case "position": return p.search ? formatPosition(p.search.position) : "–";
    default: return props.searchAvailable ? formatNumber(p.search?.[column] ?? 0) : "–";
  }
};
</script>

<template>
  <section class="card" aria-labelledby="posts-title">
    <div class="card-header">
      <h2 id="posts-title" class="mr-auto text-sm font-bold">Beiträge aus Bühnenpost</h2>
      <span class="badge">{{ posts.length }} veröffentlicht</span>
    </div>
    <p v-if="!posts.length" class="card-body text-sm text-fg-muted">
      Noch nichts veröffentlicht. Sobald du im Postfach einen Entwurf freigibst, erscheint er hier.
    </p>
    <div v-else class="card-body">
      <table class="w-full text-sm">
        <caption class="sr-only">Aufrufe und Google-Suche je Beitrag, sortierbar über die Spaltenköpfe</caption>
        <thead>
          <tr class="eyebrow">
            <th scope="col" class="pb-2 text-left">Beitrag</th>
            <th v-for="c in columns" :key="c.id" scope="col" class="pb-2 pl-3 text-right" :class="c.class" :aria-sort="sort === c.id ? (c.id === 'position' ? 'ascending' : 'descending') : undefined">
              <button type="button" class="min-h-6 cursor-pointer tracking-[inherit] uppercase underline-offset-4 hover:underline" :class="sort === c.id && 'underline decoration-accent decoration-2'" @click="sort = c.id">{{ c.label }}</button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in rows" :key="p.link" class="border-t border-line-soft align-top">
            <td class="py-2.5">
              <a :href="p.link" target="_blank" rel="noopener" class="font-semibold underline-offset-2 hover:underline">{{ p.title }}</a>
              <span v-if="p.queries.length" class="mt-0.5 block text-xs text-fg-muted">Gesucht: {{ p.queries.join(" · ") }}</span>
            </td>
            <td v-for="c in columns" :key="c.id" class="py-2.5 pl-3 text-right whitespace-nowrap tabular-nums" :class="[c.class, sort === c.id && 'font-bold']">{{ cell(p, c.id) }}</td>
          </tr>
        </tbody>
      </table>
      <button v-if="posts.length > SHORT" type="button" class="btn btn-sm mt-3" :aria-expanded="showAll" @click="showAll = !showAll">
        {{ showAll ? "Weniger zeigen" : `Alle ${posts.length} Beiträge` }}
      </button>
      <p class="mt-3 text-xs text-fg-muted">Werte gelten für den gewählten Zeitraum, neue Beiträge hatten also weniger Zeit.
        <template v-if="realViews">Aufrufe und Besuchsdauer stammen aus Google Analytics, ohne Länder mit vermutlichen Bots.</template>
        <template v-else>Aufrufe können Bots enthalten, Klicks aus der Google-Suche sind die verlässlichere Zahl.</template></p>
    </div>
  </section>
</template>
