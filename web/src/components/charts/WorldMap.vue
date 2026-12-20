<script setup lang="ts">
/** Weltkarte: Aufrufe je Land in vier Stufen, vermutliche Bot-Herkunft rot und beschriftet. */
import type { EChartsOption } from "echarts";
import { registerMap } from "echarts/core";
import codes from "i18n-iso-countries/codes.json";
import type { Geometry, Position } from "geojson";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-50m.json";
import { computed } from "vue";
import { formatNumber, type CountryStat } from "../../api";
import { chartFont, chartTooltip, useChartTheme } from "../../chart-theme";
import { countryName } from "../../countries";
import { RATING_LABEL } from "../../ratings";
import ChartFrame from "./ChartFrame.vue";

const props = defineProps<{ countries: CountryStat[]; area: "world" | "europe"; steps: readonly number[] }>();
const theme = useChartTheme();

// Die Karte kennt Länder unter ihrer ISO-Nummer, die Statistik unter dem zweistelligen Code
const alpha2 = new Map((codes as string[][]).map(([two, , number]) => [number!, two!]));
const topology = world as unknown as Topology<{ countries: GeometryCollection }>;
const geo = feature(topology, topology.objects.countries);
/** Länder über der Datumsgrenze (Russland, Fidschi) springen von 180° auf −180° – östlich weiterzählen statt quer über die Karte */
const unwrap = (ring: Position[]): Position[] => {
  const crosses = ring.some((p, i) => i > 0 && Math.abs(p[0]! - ring[i - 1]![0]!) > 180);
  return crosses ? ring.map(([lon, lat]) => [lon! < 0 ? lon! + 360 : lon!, lat!]) : ring;
};
const flat = (g: Geometry): Geometry =>
  g.type === "Polygon" ? { ...g, coordinates: g.coordinates.map(unwrap) }
  : g.type === "MultiPolygon" ? { ...g, coordinates: g.coordinates.map((polygon) => polygon.map(unwrap)) }
  : g;
registerMap("world", {
  type: "FeatureCollection",
  features: geo.features
    .filter((f) => f.id !== "010") // Antarktis
    .map((f) => ({ ...f, geometry: flat(f.geometry), properties: { name: alpha2.get(String(f.id)) ?? "" } })),
} as Parameters<typeof registerMap>[1]);

const option = computed<EChartsOption>(() => {
  const c = theme.value;
  const byCode = new Map(props.countries.map((s) => [s.code, s]));
  const fill = (s: CountryStat) => (s.rating === "suspicious" ? c.danger : s.views ? c.map[props.steps.findLastIndex((min) => s.views >= min)]! : c.mapEmpty);
  return {
    tooltip: {
      ...chartTooltip(c), trigger: "item",
      formatter: (p) => {
        const code = (p as { name: string }).name;
        const s = byCode.get(code);
        // Namen und Begründungen stammen aus eigenen Listen, nicht aus fremden Texten
        return code ? `<b>${countryName(code)}</b><br>${s ? `${formatNumber(s.views)} Aufrufe<br>${RATING_LABEL[s.rating]}` : "keine Aufrufe"}` : "";
      },
    },
    series: [{
      type: "map", map: "world", roam: false, selectedMode: false,
      ...(props.area === "europe" ? { center: [13, 51], zoom: 5.5 } : { top: 0, bottom: 0, left: 0, right: 0 }),
      itemStyle: { areaColor: c.mapEmpty, borderColor: c.surface, borderWidth: 0.5 },
      emphasis: { label: { show: false }, itemStyle: { areaColor: undefined, borderColor: c.fg, borderWidth: 1.5 } },
      data: props.countries.map((s) => ({
        name: s.code, value: s.views, itemStyle: { areaColor: fill(s) },
        label: {
          show: s.rating === "suspicious", formatter: countryName(s.code), fontFamily: chartFont, fontWeight: 700, fontSize: 11,
          color: c.fg, backgroundColor: c.surface, borderColor: c.line, borderWidth: 1, padding: [2, 4],
        },
      })),
    }],
  };
});
</script>

<template>
  <ChartFrame :option="option" :height="380" label="Weltkarte der Aufrufe je Land; dieselben Werte stehen in der Ländertabelle" />
</template>
