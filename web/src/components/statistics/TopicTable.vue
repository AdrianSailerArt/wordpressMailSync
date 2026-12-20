<script setup lang="ts">
/** Durchschnittlicher Erfolg je Beitrag, nach Thema oder Schlagwort. */
import { formatAverage, type TopicStat } from "../../api";
import Panel from "../Panel.vue";

defineProps<{ title: string; nameLabel: string; items: TopicStat[]; empty: string }>();
/** unter so vielen Beiträgen ist der Durchschnitt Zufall */
const FEW = 3;
</script>

<template>
  <Panel :title="title">
    <p v-if="!items.length" class="text-sm text-fg-muted">{{ empty }}</p>
    <table v-else class="w-full text-sm">
      <caption class="sr-only">{{ title }}: Durchschnitt je Beitrag</caption>
      <thead>
        <tr class="eyebrow text-right">
          <th scope="col" class="pb-2 text-left">{{ nameLabel }}</th>
          <th scope="col" class="pb-2 pl-3">Beiträge</th>
          <th scope="col" class="pb-2 pl-3">Ø Klicks</th>
          <th scope="col" class="hidden pb-2 pl-3 sm:table-cell">Ø Aufrufe</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="t in items" :key="t.name" class="border-t border-line-soft text-right tabular-nums">
          <td class="py-2 text-left"><span class="flex flex-wrap items-center gap-x-2 gap-y-1">{{ t.name }}<span v-if="t.posts < FEW" class="badge">wenig Daten</span></span></td>
          <td class="py-2 pl-3">{{ t.posts }}</td>
          <td class="py-2 pl-3 font-bold">{{ formatAverage(t.clicks) }}</td>
          <td class="hidden py-2 pl-3 sm:table-cell">{{ t.realViews === null ? "–" : formatAverage(t.realViews) }}</td>
        </tr>
      </tbody>
    </table>
  </Panel>
</template>
