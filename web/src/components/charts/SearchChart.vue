<script setup lang="ts">
/** Klicks aus der Google-Suche (Balken) und Einblendungen (Linie) pro Tag. */
import type { EChartsOption } from "echarts";
import { computed } from "vue";
import { formatDay, formatNumber, type Statistics } from "../../api";
import { chartFont, chartTooltip, useChartTheme } from "../../chart-theme";
import ChartFrame from "./ChartFrame.vue";

const props = defineProps<{ days: Statistics["searchDays"] }>();
const theme = useChartTheme();

const option = computed<EChartsOption>(() => {
  const c = theme.value;
  const axis = { type: "value" as const, minInterval: 1, axisLabel: { color: c.muted, formatter: (v: number) => formatNumber(v) }, nameTextStyle: { color: c.muted } };
  return {
    textStyle: { fontFamily: chartFont },
    grid: { left: 4, right: 4, top: 36, bottom: 4, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    legend: { top: 0, left: 0, itemWidth: 12, itemHeight: 12, textStyle: { color: c.fg }, selectedMode: false },
    tooltip: { ...chartTooltip(c), trigger: "axis", valueFormatter: (v) => formatNumber(Number(v)) },
    xAxis: { type: "category", data: props.days.map((d) => formatDay(d.date)), axisTick: { show: false }, axisLine: { lineStyle: { color: c.line } }, axisLabel: { color: c.muted } },
    yAxis: [{ ...axis, splitLine: { lineStyle: { color: c.lineSoft } } }, { ...axis, splitLine: { show: false } }],
    series: [
      { name: "Klicks (links)", type: "bar", itemStyle: { color: c.info }, data: props.days.map((d) => d.clicks) },
      { name: "Einblendungen (rechts)", type: "line", yAxisIndex: 1, showSymbol: false, lineStyle: { color: c.accent, width: 2 }, itemStyle: { color: c.accent }, data: props.days.map((d) => d.impressions) },
    ],
  };
});
</script>

<template>
  <ChartFrame :option="option" label="Klicks und Einblendungen in der Google-Suche pro Tag" />
</template>
