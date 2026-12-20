<script setup lang="ts">
/** Kennzahl: Bezeichnung, großer Wert, kurze Einordnung, auf Wunsch Veränderungen. */
export type Trend = { text: string; direction: "better" | "worse" | "same"; label: string };
defineProps<{ label: string; value: string; hint?: string; trends?: Trend[] }>();
const color = { better: "text-success", worse: "text-danger", same: "text-fg-muted" };
</script>

<template>
  <div class="card p-4">
    <dt class="eyebrow">{{ label }}</dt>
    <dd class="mt-2 text-3xl leading-none font-black tracking-tight tabular-nums text-fg">{{ value }}</dd>
    <dd v-if="hint" class="mt-2 text-xs text-fg-muted">{{ hint }}</dd>
    <dd v-for="t in trends" :key="t.label" class="mt-1 text-xs text-fg-muted first-of-type:mt-2">
      <span class="font-bold whitespace-nowrap tabular-nums" :class="color[t.direction]">{{ t.text }}</span> {{ t.label }}
    </dd>
  </div>
</template>
