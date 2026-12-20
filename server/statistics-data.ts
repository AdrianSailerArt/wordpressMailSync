/** Antworten von Jetpack, Search Console und Analytics sowie gemeinsame Rechenhilfen der Statistik. */

import { convert } from "html-to-text";
import type { SearchStat } from "./statistics-types.ts";

export type CountryViews = { days?: Record<string, { views?: { country_code: string; views: number }[] }> };
export type Visits = { data?: [string, number][] };
export type TopPosts = { summary?: { postviews?: { id: number; href: string; title: string; views: number }[] } };
export type Referrers = { summary?: { groups?: { name: string; total: number }[] } };
export type SearchRow = { clicks: number; impressions: number; position: number; keys: string[] };
export type AnalyticsReport = { rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] };

export type JetpackData = { visits: Visits; countries: CountryViews; top: TopPosts; referrers: Referrers };
export type SearchData = { days: SearchRow[]; queries: SearchRow[]; pages: SearchRow[]; pageQueries: SearchRow[] };
export type AnalyticsData = { countries: AnalyticsReport; channels: AnalyticsReport; cities: AnalyticsReport; pages: AnalyticsReport };

/** Adressen vergleichbar machen: nur der Pfad, ohne Schrägstrich am Ende. Nimmt auch reine Pfade. */
export const pathOf = (url: string): string => {
  try {
    return decodeURI(new URL(url, "https://x").pathname).replace(/\/+$/, "") || "/";
  } catch {
    return url;
  }
};
export const plain = (html: string) => convert(html, { wordwrap: false });
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const searchOf = ({ clicks, impressions, position }: SearchStat): SearchStat => ({ clicks, impressions, position });

/** Summe mehrerer Zeilen; die Position wird nach Einblendungen gewichtet */
export const sumSearch = (rows: SearchStat[]): SearchStat => {
  const impressions = rows.reduce((n, r) => n + r.impressions, 0);
  return {
    clicks: rows.reduce((n, r) => n + r.clicks, 0),
    impressions,
    position: impressions ? rows.reduce((n, r) => n + r.position * r.impressions, 0) / impressions : 0,
  };
};

/** Zeilen eines Analytics-Berichts als [Dimensionen, Zahlen] */
export const reportRows = (report: AnalyticsReport): [string[], number[]][] =>
  (report.rows ?? []).map((r) => [r.dimensionValues.map((d) => d.value), r.metricValues.map((m) => Number(m.value))]);
