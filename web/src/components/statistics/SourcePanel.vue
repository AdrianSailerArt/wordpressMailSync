<script setup lang="ts">
/** Besucherquellen nach aktiven Besuchen; KI-Assistenten sind gekennzeichnet, darunter ihre Zielseiten. */
import { computed } from "vue";
import { formatNumber, type Insights } from "../../api";
import Panel from "../Panel.vue";

const props = defineProps<{ sources: Insights["sources"]; pages: Insights["aiPages"] }>();
// KI-Quellen immer zeigen, auch wenn sie hinter den ersten zehn liegen
const rows = computed(() => props.sources.filter((s, i) => i < 10 || s.ai));
const ai = computed(() => props.sources.filter((s) => s.ai).reduce((n, s) => n + s.engaged, 0));
</script>

<template>
  <Panel title="Besucherquellen">
    <template #actions><span class="badge badge-sky">{{ formatNumber(ai) }} aktiv über KI</span></template>
    <p v-if="!rows.length" class="text-sm text-fg-muted">Keine Quellen im Zeitraum.</p>
    <table v-else class="w-full text-sm">
      <caption class="sr-only">Quellen mit aktiven Besuchen und allen Sitzungen</caption>
      <thead>
        <tr class="eyebrow text-right"><th scope="col" class="pb-2 text-left">Quelle</th><th scope="col" class="pb-2 pl-3">Aktiv</th><th scope="col" class="pb-2 pl-3">Sitzungen</th></tr>
      </thead>
      <tbody>
        <tr v-for="s in rows" :key="s.name" class="border-t border-line-soft text-right tabular-nums">
          <td class="py-2 text-left break-words">{{ s.name }} <span v-if="s.ai" class="badge badge-sky ml-1">KI</span></td>
          <td class="py-2 pl-3 font-bold">{{ formatNumber(s.engaged) }}</td>
          <td class="py-2 pl-3">{{ formatNumber(s.sessions) }}</td>
        </tr>
      </tbody>
    </table>
    <template v-if="pages.length">
      <h3 class="eyebrow mt-6">Von KI-Assistenten verlinkt</h3>
      <ul class="mt-2 text-sm">
        <li v-for="p in pages" :key="p.link" class="flex gap-3 border-t border-line-soft py-1.5">
          <a :href="p.link" target="_blank" rel="noopener" class="line-clamp-2 min-w-0 flex-1 underline-offset-2 hover:underline">{{ p.title }}</a>
          <span class="font-bold tabular-nums">{{ formatNumber(p.sessions) }}</span>
        </li>
      </ul>
    </template>
  </Panel>
</template>
