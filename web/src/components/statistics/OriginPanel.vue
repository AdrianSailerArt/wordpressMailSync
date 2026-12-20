<script setup lang="ts">
/** Herkunft der Aufrufe: Karte, Ländertabelle mit Bot-Einschätzung und verdächtige Städte. */
import { computed, ref } from "vue";
import { formatNumber, type Statistics } from "../../api";
import { RATING_BADGE, RATING_LABEL } from "../../ratings";
import CountryFlag from "../CountryFlag.vue";
import WorldMap from "../charts/WorldMap.vue";

const props = defineProps<{ stats: Statistics }>();
const area = ref<"world" | "europe">("world");
const showAll = ref(false);
const SHORT = 8;

const STEPS = [1, 10, 50, 200] as const;
const STEP_CLASSES = ["bg-map-1", "bg-map-2", "bg-map-3", "bg-map-4"];
const legend = STEPS.map((min, i) => ({ class: STEP_CLASSES[i], label: STEPS[i + 1] ? `${min}–${STEPS[i + 1]! - 1}` : `ab ${min}` }));

const visited = computed(() => props.stats.countries.filter((c) => c.views || c.rating === "suspicious"));
const rows = computed(() => (showAll.value ? visited.value : visited.value.slice(0, SHORT)));
const cities = computed(() => props.stats.cities.slice(0, 12));
</script>

<template>
  <section class="card" aria-labelledby="origin-title">
    <div class="card-header">
      <h2 id="origin-title" class="mr-auto text-sm font-bold">Herkunft und Bots</h2>
      <div class="segmented" role="group" aria-label="Kartenausschnitt">
        <button type="button" :aria-pressed="area === 'world'" @click="area = 'world'">Welt</button>
        <button type="button" :aria-pressed="area === 'europe'" @click="area = 'europe'">Europa</button>
      </div>
    </div>

    <div class="grid xl:grid-cols-[3fr_2fr]">
      <div class="min-w-0 p-4">
        <WorldMap :countries="stats.countries" :area="area" :steps="STEPS" />
        <ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-fg-muted" aria-label="Legende: Aufrufe je Land">
          <li v-for="l in legend" :key="l.label" class="flex items-center gap-1.5"><span class="size-3" :class="l.class" />{{ l.label }}</li>
          <li class="flex items-center gap-1.5"><span class="size-3 bg-danger" />vermutlich Bots</li>
        </ul>

        <div v-if="cities.length" class="mt-6">
          <h3 class="eyebrow">Städte mit Bot-Muster</h3>
          <ul class="mt-2 flex flex-wrap gap-2">
            <li v-for="c in cities" :key="c.code + c.city" class="inline-flex items-center gap-2 border border-line-soft px-2 py-1 text-xs">
              <CountryFlag :code="c.code" />{{ c.city }}
              <span class="font-bold tabular-nums">{{ formatNumber(c.signals.sessions) }}</span>
              <span v-if="c.dataCenter" class="badge badge-amber">Rechenzentren</span>
            </li>
          </ul>
          <p class="mt-2 text-xs text-fg-muted">Sitzungen laut Google Analytics: höchstens 10 % aktiv und im Schnitt unter 3 Sekunden.</p>
        </div>
      </div>

      <div class="min-w-0 border-t border-line p-4 xl:border-t-0 xl:border-l">
        <p v-if="!visited.length" class="text-sm text-fg-muted">Für diesen Zeitraum liegen keine Länder vor.</p>
        <table v-else class="w-full text-sm">
          <caption class="sr-only">Aufrufe je Land mit Einschätzung, ob es Bots sind</caption>
          <thead>
            <tr class="eyebrow text-left">
              <th scope="col" class="pb-2">Land</th>
              <th scope="col" class="pb-2 text-right">Aufrufe</th>
              <th scope="col" class="pb-2 pl-4">Einschätzung</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in rows" :key="c.code" class="border-t border-line-soft align-top">
              <td class="py-2"><CountryFlag :code="c.code" with-name /></td>
              <td class="py-2 text-right font-bold tabular-nums">{{ formatNumber(c.views) }}</td>
              <td class="py-2 pl-4">
                <span class="badge" :class="RATING_BADGE[c.rating]">{{ RATING_LABEL[c.rating] }}</span>
                <ul v-if="c.rating === 'suspicious' || c.rating === 'notable'" class="mt-1 text-xs text-fg-muted">
                  <li v-for="r in c.reasons" :key="r">{{ r }}</li>
                </ul>
              </td>
            </tr>
          </tbody>
        </table>
        <button v-if="visited.length > SHORT" type="button" class="btn btn-sm mt-3" :aria-expanded="showAll" @click="showAll = !showAll">
          {{ showAll ? "Weniger zeigen" : `Alle ${visited.length} Länder` }}
        </button>
      </div>
    </div>
    <p class="border-t border-line-soft px-4 py-3 text-xs text-fg-muted">
      „Vermutlich Bots“ heißt: kaum aktive Sitzungen, sehr kurze Besuche und fast nur Direktzugriffe zugleich – oder viel mehr Aufrufe als Sitzungen in Google Analytics. Das ist ein Hinweis, kein Beweis; einzelne echte Besucher können darunter sein.
    </p>
  </section>
</template>
