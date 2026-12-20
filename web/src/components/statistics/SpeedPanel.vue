<script setup lang="ts">
/** Ladezeit nach Google PageSpeed: letzte Messung, neue auf Knopfdruck. */
import { computed, onMounted, ref } from "vue";
import { api, formatDate, type SpeedResult, type SpeedState } from "../../api";
import Icon from "../Icon.vue";
import Panel from "../Panel.vue";

const state = ref<SpeedState | null>(null);
const measuring = ref(false);
const error = ref("");

const load = async (task: () => Promise<SpeedState>) => {
  error.value = "";
  try {
    state.value = await task();
  } catch (e) {
    error.value = (e as Error).message;
  }
};
onMounted(() => load(api.speed));
const measure = async () => {
  measuring.value = true;
  await load(api.measureSpeed);
  measuring.value = false;
};

const problems = computed(() => [error.value, ...(state.value?.errors ?? [])].filter(Boolean));
// Grenzen von Google: ab 90 gut, ab 50 mittel
const rating = (score: number) => (score >= 90 ? { badge: "badge-green", label: "gut" } : score >= 50 ? { badge: "badge-amber", label: "mittel" } : { badge: "badge-rose", label: "langsam" });
const DEVICE: Record<SpeedResult["strategy"], string> = { mobile: "Handy", desktop: "Desktop" };
const seconds = (n: number) => `${n.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
</script>

<template>
  <Panel title="Ladezeit">
    <template #actions>
      <button type="button" class="btn btn-sm" :disabled="measuring" @click="measure">
        <Icon name="refresh" :size="12" :class="measuring && 'animate-spin motion-reduce:animate-none'" />{{ measuring ? "Misst …" : "Jetzt messen" }}
      </button>
    </template>
    <div aria-live="polite">
      <p v-if="measuring" class="mb-3 text-sm text-fg-muted">Google ruft die Seiten auf, das dauert bis zu zwei Minuten.</p>
      <p v-for="p in problems" :key="p" class="alert alert-error mb-3"><Icon name="alert" class="mt-0.5" /><span class="min-w-0 break-words">{{ p }}</span></p>
    </div>
    <p v-if="!state?.results.length" class="text-sm text-fg-muted">Noch nicht gemessen. Geprüft werden die Startseite und dein bei Google meistgeklickter Beitrag.</p>
    <template v-else>
      <ul>
        <li v-for="r in state.results" :key="r.link + r.strategy" class="flex items-start gap-3 border-t border-line-soft py-2.5 text-sm first:border-t-0 first:pt-0">
          <span class="min-w-0 flex-1">
            <a :href="r.link" target="_blank" rel="noopener" class="line-clamp-2 underline-offset-2 hover:underline">{{ r.title }}</a>
            <span class="text-xs text-fg-muted">{{ DEVICE[r.strategy] }} · Hauptinhalt nach {{ seconds(r.lcp) }}</span>
          </span>
          <span class="shrink-0 text-right"><b class="text-lg leading-none tabular-nums">{{ r.score }}</b> <span class="badge ml-1" :class="rating(r.score).badge">{{ rating(r.score).label }}</span></span>
        </li>
      </ul>
      <p class="mt-3 text-xs text-fg-muted">Punkte von 0 bis 100 nach Google PageSpeed · gemessen {{ formatDate(state.results[0]!.measuredAt) }}</p>
    </template>
  </Panel>
</template>
