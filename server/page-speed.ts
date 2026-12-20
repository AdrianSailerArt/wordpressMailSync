/** Ladezeit über PageSpeed Insights (Google Site Kit) – auf Knopfdruck, das letzte Ergebnis bleibt gespeichert. */

import type { Config } from "./config.ts";
import type { Store } from "./db.ts";
import type { WpGet } from "./statistics.ts";
import type { SpeedResult, SpeedState } from "./statistics-types.ts";

const SETTING = "page_speed";

type Lighthouse = {
  lighthouseResult?: {
    categories?: { performance?: { score?: number | null } };
    audits?: Record<string, { numericValue?: number } | undefined>;
  };
};
export type SpeedPage = { title: string; link: string; strategy: SpeedResult["strategy"] };

export const createPageSpeed = (wp: Pick<Config["wp"], "url">, store: Pick<Store, "getSetting" | "setSetting">, get: WpGet) => {
  let running: Promise<SpeedState> | null = null;

  const last = (): SpeedState => {
    const saved = JSON.parse(store.getSetting(SETTING) ?? "null") as (SpeedState & { site: string }) | null;
    return saved?.site === wp.url ? { results: saved.results, errors: saved.errors } : { results: [], errors: [] };
  };

  const test = async (page: SpeedPage): Promise<SpeedResult> => {
    const data = (await get(`google-site-kit/v1/modules/pagespeed-insights/data/pagespeed?strategy=${page.strategy}&url=${encodeURIComponent(page.link)}`, 120_000)) as Lighthouse;
    const score = data.lighthouseResult?.categories?.performance?.score;
    if (typeof score !== "number") throw new Error("keine Bewertung erhalten");
    const value = (audit: string) => data.lighthouseResult?.audits?.[audit]?.numericValue ?? 0;
    return { ...page, score: Math.round(score * 100), lcp: value("largest-contentful-paint") / 1000, cls: value("cumulative-layout-shift"), measuredAt: new Date().toISOString() };
  };

  /** Eine Messung zur Zeit; ein zweiter Klick wartet auf dieselbe */
  const measure = (pages: SpeedPage[]): Promise<SpeedState> =>
    (running ??= (async () => {
      const settled = await Promise.allSettled(pages.map(test));
      const state: SpeedState = {
        results: settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
        errors: settled.flatMap((r, i) => (r.status === "rejected" ? [`${pages[i]!.title}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`] : [])),
      };
      // ein völlig gescheiterter Versuch überschreibt das letzte Ergebnis nicht
      if (!state.results.length) return { results: last().results, errors: state.errors };
      store.setSetting(SETTING, JSON.stringify({ ...state, site: wp.url }));
      return state;
    })().finally(() => (running = null)));

  return { last, measure };
};
