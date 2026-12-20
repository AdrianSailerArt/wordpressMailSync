import { onBeforeUnmount, onMounted, shallowRef } from "vue";

const read = () => {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(`--${name}`).trim();
  return {
    surface: v("surface"), fg: v("fg"), muted: v("fg-muted"), line: v("line"), lineSoft: v("line-soft"),
    accent: v("accent"), info: v("info"), danger: v("danger"),
    mapEmpty: v("map-empty"), map: [v("map-1"), v("map-2"), v("map-3"), v("map-4")],
  };
};
export type ChartTheme = ReturnType<typeof read>;

/** Farben für Diagramme aus dem Color-Set (style.css); folgt dem Wechsel hell/dunkel. */
export const useChartTheme = () => {
  const theme = shallowRef(read());
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const update = () => (theme.value = read());
  onMounted(() => mq.addEventListener("change", update));
  onBeforeUnmount(() => mq.removeEventListener("change", update));
  return theme;
};

export const chartFont = "Geist, system-ui, sans-serif";
export const chartTooltip = (c: ChartTheme) => ({
  backgroundColor: c.surface, borderColor: c.line, borderRadius: 0, textStyle: { color: c.fg, fontFamily: chartFont, fontSize: 12 },
});
