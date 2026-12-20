import { formatNumber, type Comparison } from "./api";
import type { Trend } from "./components/StatTile.vue";

/** Darunter sagt eine Prozentzahl nichts aus – dann steht der frühere Wert da */
const MIN_FOR_PERCENT = 20;

const trend = (current: number, before: number, label: string): Trend => {
  const direction = current === before ? "same" : current > before ? "better" : "worse";
  if (before < MIN_FOR_PERCENT) return { text: `${formatNumber(before)}`, direction: "same", label };
  const percent = Math.round(((current - before) / before) * 100);
  return { text: `${percent > 0 ? "▲ +" : percent < 0 ? "▼ −" : "± "}${Math.abs(percent)} %`, direction, label };
};

/** Veränderung zum Zeitraum davor und zum Vorjahr */
export const trendsOf = (c: Comparison | null | undefined): Trend[] => {
  if (!c) return [];
  return [
    ...(c.previous === null ? [] : [trend(c.current, c.previous, "zum Zeitraum davor")]),
    ...(c.lastYear === null ? [] : [trend(c.current, c.lastYear, "zum Vorjahr")]),
  ];
};
