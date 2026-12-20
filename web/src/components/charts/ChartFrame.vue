<script setup lang="ts">
/** Rahmen für alle Diagramme: registriert die benötigten ECharts-Teile, feste Höhe, Breite passt sich an. */
import { BarChart, LineChart, MapChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { use } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";
import VChart from "vue-echarts";

use([CanvasRenderer, BarChart, LineChart, MapChart, GridComponent, LegendComponent, TooltipComponent]);

withDefaults(defineProps<{ option: EChartsOption; label: string; height?: number }>(), { height: 240 });
const animation = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
</script>

<template>
  <VChart :option="{ animation, ...option }" autoresize role="img" :aria-label="label" :style="{ height: `${height}px` }" />
</template>
