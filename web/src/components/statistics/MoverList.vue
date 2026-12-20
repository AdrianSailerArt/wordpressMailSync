<script setup lang="ts">
/** Seiten, deren Google-Klicks gegenüber dem Zeitraum davor gestiegen oder gefallen sind. */
import { formatNumber, type Mover } from "../../api";
import Panel from "../Panel.vue";

defineProps<{ title: string; items: Mover[]; empty: string }>();
</script>

<template>
  <Panel :title="title">
    <p v-if="!items.length" class="text-sm text-fg-muted">{{ empty }}</p>
    <ul v-else>
      <li v-for="m in items" :key="m.link" class="flex items-start gap-3 border-t border-line-soft py-2 text-sm first:border-t-0 first:pt-0">
        <a :href="m.link" target="_blank" rel="noopener" class="line-clamp-2 min-w-0 flex-1 underline-offset-2 hover:underline">{{ m.title }}</a>
        <span class="shrink-0 text-right tabular-nums">
          <b :class="m.clicks > m.previous ? 'text-success' : 'text-danger'">{{ m.clicks > m.previous ? "▲ +" : "▼ −" }}{{ formatNumber(Math.abs(m.clicks - m.previous)) }}</b>
          <span class="block text-xs text-fg-muted">{{ formatNumber(m.previous) }} → {{ formatNumber(m.clicks) }} Klicks</span>
        </span>
      </li>
    </ul>
  </Panel>
</template>
