<script setup lang="ts">
/** Rangliste mit Balken im Hintergrund: Name links, Wert rechts. */
import { computed } from "vue";
import { formatNumber } from "../api";

export type RankItem = { name: string; value: number; link?: string; detail?: string };
const props = defineProps<{ items: RankItem[]; empty: string }>();
const max = computed(() => Math.max(1, ...props.items.map((i) => i.value)));
</script>

<template>
  <p v-if="!items.length" class="text-sm text-fg-muted">{{ empty }}</p>
  <ol v-else class="space-y-1">
    <li v-for="(item, i) in items" :key="i" class="relative flex min-h-8 items-center gap-3 px-2 py-1.5 text-sm">
      <span class="absolute inset-y-0 left-0 bg-info/15" :style="{ width: `${(item.value / max) * 100}%` }" aria-hidden="true" />
      <span class="relative min-w-0 flex-1">
        <a v-if="item.link" :href="item.link" target="_blank" rel="noopener" class="line-clamp-2 underline-offset-2 hover:underline">{{ item.name }}</a>
        <span v-else class="line-clamp-2">{{ item.name }}</span>
        <span v-if="item.detail" class="block text-xs text-fg-muted">{{ item.detail }}</span>
      </span>
      <span class="relative font-bold tabular-nums">{{ formatNumber(item.value) }}</span>
    </li>
  </ol>
</template>
