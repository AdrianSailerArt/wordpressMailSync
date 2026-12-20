<script setup lang="ts">
/** Aufrufe pro Tag, vermutlich echte und Bots gestapelt. */
import type { EChartsOption } from "echarts";
import { computed } from "vue";
import { formatDay, formatNumber, type DayStat } from "../../api";
import { chartFont, chartTooltip, useChartTheme } from "../../chart-theme";
import ChartFrame from "./ChartFrame.vue";

const props = defineProps<{ days: DayStat[]; hideBots: boolean }>();
const theme = useChartTheme();
const rated = computed(() => props.days.some((d) => d.suspicious !== null));

const option = computed<EChartsOption>(() => {
  const c = theme.value;
  const bots = rated.value && !props.hideBots;
  return {
    textStyle: { fontFamily: chartFont },
    grid: { left: 4, right: 4, top: 36, bottom: 4, outerBoundsMode: "same", outerBoundsContain: "axisLabel" },
    legend: { top: 0, left: 0, icon: "rect", itemWidth: 12, itemHeight: 12, textStyle: { color: c.fg }, selectedMode: false },
    tooltip: { ...chartTooltip(c), trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => formatNumber(Number(v)) },
    xAxis: { type: "category", data: props.days.map((d) => formatDay(d.date)), axisTick: { show: false }, axisLine: { lineStyle: { color: c.line } }, axisLabel: { color: c.muted } },
    yAxis: { type: "value", minInterval: 1, splitLine: { lineStyle: { color: c.lineSoft } }, axisLabel: { color: c.muted, formatter: (v: number) => formatNumber(v) } },
    series: [
      { name: rated.value ? "Vermutlich echt" : "Aufrufe", type: "bar", stack: "views", itemStyle: { color: c.info }, data: props.days.map((d) => d.views - (d.suspicious ?? 0)) },
      ...(bots
        ? [{
            name: "Vermutlich Bots", type: "bar" as const, stack: "views", data: props.days.map((d) => d.suspicious ?? 0),
            // schraffiert, damit die Unterscheidung nicht nur an der Farbe hängt
            itemStyle: { color: c.danger, decal: { symbol: "rect", dashArrayX: [1, 0], dashArrayY: [2, 4], rotation: -Math.PI / 4, color: c.surface } },
          }]
        : []),
    ],
  };
});
</script>

<template>
  <ChartFrame :option="option" label="Aufrufe pro Tag, aufgeteilt in vermutlich echte Besucher und vermutliche Bots" />
</template>
