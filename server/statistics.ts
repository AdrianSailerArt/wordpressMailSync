/**
 * Statistik: Aufrufe aus Jetpack, Suchdaten und Besucherverhalten aus Google Site Kit (Search Console, Analytics).
 * Alles läuft lesend über die REST-API von WordPress mit dem vorhandenen Anwendungspasswort.
 */

import isoNames from "i18n-iso-countries/langs/en.json";
import type { Config } from "./config.ts";
import {
  addDays, pathOf, plain, reportRows, searchOf, sumSearch,
  type AnalyticsData, type AnalyticsReport, type CountryViews, type JetpackData, type SearchData, type SearchRow,
} from "./statistics-data.ts";
import { findOpportunities, moversOf, pageTitles, sectionStats, sourceStats, aiPages, tagStats, topicStats, type WpCategory, type WpPostMeta, type WpTag } from "./statistics-insights.ts";
import type {
  BotRating, Comparison, CountryStat, DayStat, Insights, PostStat, Statistics, StatisticsRange, StatisticsSource,
  SuspiciousCity, TrafficSignals,
} from "./statistics-types.ts";
import { localDate } from "./wordpress.ts";

export type PublishedPost = { title: string; link: string; publishedAt: string };
/** GET auf wp-json, liefert das geparste JSON – im Demo-Modus und in Tests ersetzt */
export type WpGet = (path: string, timeoutMs?: number) => Promise<unknown>;

const CACHE_MS = 60 * 60_000;
const PARALLEL = 5;
const SESSION_METRICS = ["sessions", "engagedSessions", "averageSessionDuration"];
/** Suchbegriffe je Beitrag */
const QUERIES_PER_POST = 3;

// ---- Bot-Erkennung -------------------------------------------------------------------------

/** Unter so vielen Sitzungen ist jede Aussage Zufall */
const MIN_SESSIONS = 10;
const LOW_ENGAGEMENT = 0.1;
const SHORT_SECONDS = 3;
const MOSTLY_DIRECT = 0.8;
/** Orte, an denen vor allem Rechenzentren großer Cloud-Anbieter stehen */
const DATA_CENTERS = new Set(["Ashburn", "Boardman", "Council Bluffs", "The Dalles", "Moncks Corner", "Falkenstein", "Lulea", "Luleå"]);

const percent = (share: number) => (share > 0 && share < 0.01 ? "unter 1 %" : `${Math.round(share * 100)} %`);

/** Drei unabhängige Anzeichen aus Google Analytics; zwei machen eine Herkunft auffällig, alle drei verdächtig. */
export const rateTraffic = (s: TrafficSignals | null): { rating: BotRating; reasons: string[] } => {
  if (!s || s.sessions < MIN_SESSIONS) return { rating: "unknown", reasons: [] };
  const reasons = [
    s.engagement <= LOW_ENGAGEMENT && `${percent(s.engagement)} aktive Sitzungen`,
    s.duration < SHORT_SECONDS && `im Schnitt ${s.duration.toLocaleString("de-DE", { maximumFractionDigits: 1 })} s auf der Seite`,
    s.direct !== null && s.direct >= MOSTLY_DIRECT && `${percent(s.direct)} Direktzugriffe`,
  ].filter((r) => r !== false);
  // Städte haben kein Signal „Direktzugriff“ – dort genügen die beiden anderen
  const possible = s.direct === null ? 2 : 3;
  return { rating: reasons.length === possible ? "suspicious" : reasons.length === 2 ? "notable" : "normal", reasons };
};

/** Ab so vielen Aufrufen zählt der Abgleich von Jetpack mit Analytics */
const MIN_VIEWS = 200;
const VIEWS_PER_SESSION = 10;
/** Zählt Jetpack ein Vielfaches der Sitzungen aus Analytics, rufen Programme die Seiten ab, die Analytics gar nicht erst starten. */
const rateCountry = (views: number, signals: TrafficSignals | null, analytics: boolean): { rating: BotRating; reasons: string[] } => {
  const sessions = signals?.sessions ?? 0;
  if (analytics && views >= MIN_VIEWS && views > sessions * VIEWS_PER_SESSION) {
    return { rating: "suspicious", reasons: [`${views.toLocaleString("de-DE")} Aufrufe, aber nur ${sessions.toLocaleString("de-DE")} Sitzungen in Google Analytics`] };
  }
  return rateTraffic(signals);
};

// ---- Hilfen --------------------------------------------------------------------------------

/**
 * Google Analytics nennt Länder auf Englisch, Karte und Flaggen brauchen den ISO-Code.
 * Grundlage ist die ISO-Liste; Intl ergänzt Schreibweisen wie „Myanmar (Burma)“, kennt aber allein
 * auch aufgelöste Staaten und weicht je nach System ab (macOS: „China mainland“).
 */
const countryCodes = (() => {
  const map = new Map<string, string>();
  const names = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
  const entries = Object.entries(isoNames.countries as Record<string, string | string[]>);
  for (const [code, known] of entries) for (const name of [known].flat()) map.set(name, code);
  for (const [code] of entries) {
    const name = names.of(code);
    if (name && !map.has(name)) map.set(name, code);
  }
  for (const [name, code] of [["Türkiye", "TR"], ["Turkey", "TR"], ["Hong Kong", "HK"], ["Macao", "MO"], ["Kosovo", "XK"]] as const) map.set(name, code);
  return map;
})();
export const countryCode = (englishName: string): string | null => countryCodes.get(englishName) ?? null;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

const LABELS: Record<StatisticsSource, string> = { jetpack: "Jetpack", search: "Google Search Console", analytics: "Google Analytics", wordpress: "WordPress" };

class HttpError extends Error {
  constructor(readonly status: number, text: string) {
    super(text);
  }
}

/** Liest über die REST-API von WordPress; verändert nichts. */
export const wpReader = (wp: Config["wp"]): WpGet => async (path, timeoutMs = 60_000) => {
  const res = await fetch(`${wp.url}/wp-json/${path}`, {
    headers: {
      Authorization: "Basic " + Buffer.from(`${wp.user}:${wp.appPassword.replace(/\s+/g, "")}`).toString("base64"),
      "User-Agent": "buehnenpost/0.3",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  if (!res.ok || body === null) throw new HttpError(res.status, body?.message ?? `Antwort ${res.status}`);
  return body;
};

/** höchstens `size` Anfragen gleichzeitig – sonst blockiert die Statistik die Website */
const limited = (get: WpGet, size: number): WpGet => {
  let free = size;
  const waiting: (() => void)[] = [];
  return async (path, timeoutMs) => {
    if (free > 0) free--;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await get(path, timeoutMs);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
};

// ---- Zusammenführen --------------------------------------------------------------------------

const signalsByCountry = (data: Pick<AnalyticsData, "countries" | "channels">) => {
  const direct = new Map<string, number>();
  for (const row of data.channels.rows ?? []) {
    if (row.dimensionValues[1]?.value === "Direct") direct.set(row.dimensionValues[0]!.value, Number(row.metricValues[0]!.value));
  }
  const out = new Map<string, TrafficSignals>();
  for (const row of data.countries.rows ?? []) {
    const name = row.dimensionValues[0]!.value;
    const code = countryCode(name);
    if (!code) continue;
    const [sessions, engaged, duration] = row.metricValues.map((m) => Number(m.value)) as [number, number, number];
    out.set(code, { sessions, engagement: sessions ? engaged / sessions : 0, duration, direct: sessions ? (direct.get(name) ?? 0) / sessions : 0 });
  }
  return out;
};

/** aktive Sitzungen ohne Länder, die in diesem Zeitraum nach Bots aussehen */
const activeVisits = (data: Pick<AnalyticsData, "countries" | "channels">): number =>
  [...signalsByCountry(data).values()].reduce((n, s) => n + (rateTraffic(s).rating === "suspicious" ? 0 : Math.round(s.sessions * s.engagement)), 0);

const suspiciousCities = (data: AnalyticsData): SuspiciousCity[] =>
  (data.cities.rows ?? []).flatMap((row) => {
    const [country, city] = row.dimensionValues.map((d) => d.value) as [string, string];
    const code = countryCode(country);
    if (!code || !city || city === "(not set)") return [];
    const [sessions, engaged, duration] = row.metricValues.map((m) => Number(m.value)) as [number, number, number];
    const signals = { sessions, engagement: sessions ? engaged / sessions : 0, duration, direct: null };
    return rateTraffic(signals).rating === "suspicious" ? [{ code, city, signals, dataCenter: DATA_CENTERS.has(city) }] : [];
  }).sort((a, b) => b.signals.sessions - a.signals.sessions);

const REFERRER_NAMES: Record<string, string> = { Direct: "Direktzugriff", "Search Engines": "Suchmaschinen" };

/** Aufrufe und Dauer einer Seite ohne Länder mit vermutlichen Bots */
type PageReaders = Map<string, { views: number; duration: number | null }>;

const readersByPage = (report: AnalyticsReport, flagged: ReadonlySet<string>): PageReaders => {
  const sums = new Map<string, { views: number; sessions: number; seconds: number }>();
  for (const [[page, country], [views, sessions, duration]] of reportRows(report)) {
    const code = countryCode(country!);
    if (code && flagged.has(code)) continue;
    const path = pathOf(page!);
    const sum = sums.get(path) ?? { views: 0, sessions: 0, seconds: 0 };
    sum.views += views!;
    sum.sessions += sessions!;
    sum.seconds += duration! * sessions!;
    sums.set(path, sum);
  }
  return new Map([...sums].map(([path, s]) => [path, { views: s.views, duration: s.sessions ? s.seconds / s.sessions : null }]));
};

type Base = { stats: Statistics; jetpack: JetpackData | null; search: SearchData | null; analytics: AnalyticsData | null };

export class StatisticsService {
  private cache = new Map<string, { at: number; data: Promise<unknown> }>();
  private site?: { account: string; id: Promise<string> };
  private get: WpGet;

  constructor(
    private wp: Pick<Config["wp"], "url" | "user">,
    private limits: { timezone: string },
    /** über Bühnenpost veröffentlichte Beiträge, neueste zuerst */
    private published: () => PublishedPost[],
    get: WpGet,
    private now: () => Date = () => new Date(),
  ) {
    this.get = limited(get, PARALLEL);
  }

  /** Eine Stunde zwischengespeichert; unvollständige Ergebnisse gleich beim nächsten Aufruf neu holen. */
  private cached<T>(kind: string, range: number, refresh: boolean, errorsOf: (value: T) => Statistics["errors"], fetch: () => Promise<T>): Promise<T> {
    if (!this.wp.url) throw new Error("WordPress ist noch nicht eingerichtet – Einstellungen → Einrichtung");
    const key = `${kind}|${this.wp.url}|${this.wp.user}|${range}|${localDate(this.limits.timezone, this.now())}|${this.published()[0]?.link ?? ""}`;
    const hit = this.cache.get(key);
    const now = this.now().getTime();
    if (hit && !refresh && now - hit.at < CACHE_MS) return hit.data as Promise<T>;
    for (const [k, entry] of this.cache) if (now - entry.at >= CACHE_MS) this.cache.delete(k);
    const data = fetch();
    const entry = { at: now, data };
    this.cache.set(key, entry);
    const forget = () => {
      if (this.cache.get(key) === entry) this.cache.delete(key);
    };
    data.then((value) => Object.keys(errorsOf(value)).length && forget(), forget);
    return data;
  }

  private base(range: StatisticsRange, refresh = false): Promise<Base> {
    return this.cached("base", range, refresh, (b) => b.stats.errors, () => this.fetchBase(range));
  }

  /** Überblick: Aufrufe, Herkunft, Suche und Beiträge */
  async load(range: StatisticsRange, refresh = false): Promise<Statistics> {
    return (await this.base(range, refresh)).stats;
  }

  /** Auswertungen darüber hinaus: Vergleich, SEO-Chancen, Themen, Quellen. Nutzt die Daten des Überblicks mit. */
  insights(range: StatisticsRange, refresh = false): Promise<Insights> {
    return this.cached<Insights>("insights", range, refresh, (i) => i.errors, async () => this.fetchInsights(range, await this.base(range)));
  }

  /** Jetpack führt die Website unter einer eigenen Nummer, sie steht in den Adressen der Schnittstelle */
  private siteId(): Promise<string> {
    const account = `${this.wp.url}|${this.wp.user}`;
    if (this.site?.account === account) return this.site.id;
    const id = this.get("jetpack/v4/stats-app").then((index) => {
      const found = Object.keys((index as { routes?: Record<string, unknown> }).routes ?? {}).join(" ").match(/\/sites\/(\d+)/)?.[1];
      if (!found) throw new Error("Jetpack ist nicht mit WordPress.com verbunden");
      return found;
    });
    this.site = { account, id };
    id.catch(() => (this.site = undefined));
    return id;
  }

  private async jetpack(range: number, to: string): Promise<JetpackData> {
    const base = `jetpack/v4/stats-app/sites/${await this.siteId()}/stats`;
    const period = `period=day&num=${range}&date=${to}&max=0`;
    const [visits, countries, top, referrers] = await Promise.all([
      this.get(`${base}/visits?unit=day&quantity=${range}&date=${to}&stat_fields=views`),
      this.get(`${base}/country-views?${period}`),
      this.get(`${base}/top-posts?${period}&summarize=1`),
      this.get(`${base}/referrers?${period}&summarize=1`),
    ]);
    return { visits, countries, top, referrers } as JetpackData;
  }

  private async searchRows(from: string, to: string, dimensions: string, limit: number): Promise<SearchRow[]> {
    const rows = await this.get(`google-site-kit/v1/modules/search-console/data/searchanalytics?startDate=${from}&endDate=${to}&dimensions=${dimensions}&limit=${limit}`);
    return (Array.isArray(rows) ? rows : []) as SearchRow[];
  }

  private async search(from: string, to: string): Promise<SearchData> {
    const read = (dimensions: string, limit: number) => this.searchRows(from, to, dimensions, limit);
    const [days, queries, pages, pageQueries] = await Promise.all([read("date", 500), read("query", 10), read("page", 25_000), read("page,query", 25_000)]);
    return { days, queries, pages, pageQueries };
  }

  private report(from: string, to: string, dimensions: string[], metrics: string[], limit: number): Promise<AnalyticsReport> {
    const list = (key: string, names: string[]) => names.map((n, i) => `${key}[${i}][name]=${n}`).join("&");
    return this.get(`google-site-kit/v1/modules/analytics-4/data/report?startDate=${from}&endDate=${to}&${list("metrics", metrics)}&${list("dimensions", dimensions)}&orderby[0][metric][metricName]=sessions&orderby[0][desc]=true&limit=${limit}`) as Promise<AnalyticsReport>;
  }

  /** Sitzungen je Land und ihr Weg auf die Website – Grundlage der Bot-Erkennung */
  private async origin(from: string, to: string): Promise<Pick<AnalyticsData, "countries" | "channels">> {
    const [countries, channels] = await Promise.all([
      this.report(from, to, ["country"], SESSION_METRICS, 250),
      this.report(from, to, ["country", "sessionDefaultChannelGroup"], ["sessions"], 1000),
    ]);
    return { countries, channels };
  }

  private async analytics(from: string, to: string): Promise<AnalyticsData> {
    const read = (dimensions: string[], metrics: string[], limit: number) => this.report(from, to, dimensions, metrics, limit);
    const [origin, cities, pages] = await Promise.all([
      this.origin(from, to),
      read(["country", "city"], SESSION_METRICS, 200),
      read(["pagePath", "country"], ["screenPageViews", "sessions", "averageSessionDuration"], 10_000),
    ]);
    return { ...origin, cities, pages };
  }

  /** Fällt eine Quelle aus, steht der Grund in `errors` und der Rest läuft weiter */
  private async attempt<T>(errors: Statistics["errors"], source: StatisticsSource, task: Promise<T>): Promise<T | null> {
    try {
      return await task;
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 0;
      errors[source] = status === 404
        ? `${LABELS[source]} ist auf der Website nicht eingerichtet`
        : status === 401 || status === 403
          ? `Der WordPress-Benutzer darf ${LABELS[source]} nicht lesen (${message(err)})`
          : `${LABELS[source]}: ${message(err)}`;
      return null;
    }
  }

  private async fetchBase(range: StatisticsRange): Promise<Base> {
    // nur ganze Tage: der laufende Tag würde im Verlauf wie ein Einbruch aussehen
    const to = addDays(localDate(this.limits.timezone, this.now()), -1);
    const from = addDays(to, 1 - range);
    const errors: Statistics["errors"] = {};
    const [jetpack, search, analytics] = await Promise.all([
      this.attempt(errors, "jetpack", this.jetpack(range, to)),
      this.attempt(errors, "search", this.search(from, to)),
      this.attempt(errors, "analytics", this.analytics(from, to)),
    ]);

    const signals = analytics ? signalsByCountry(analytics) : new Map<string, TrafficSignals>();
    const countries = this.countries(jetpack, signals, analytics !== null);
    const flagged = new Set(countries.filter((c) => c.rating === "suspicious").map((c) => c.code));
    const days: DayStat[] = (jetpack?.visits.data ?? []).map(([date, views]) => ({
      date,
      views,
      suspicious: analytics
        ? Math.min(views, (jetpack?.countries.days?.[date]?.views ?? []).reduce((n, v) => n + (flagged.has(v.country_code) ? v.views : 0), 0))
        : null,
    }));
    const top = jetpack?.top.summary?.postviews ?? [];

    const stats: Statistics = {
      range, from, to, errors, days, countries,
      fetchedAt: this.now().toISOString(),
      totals: {
        views: days.reduce((n, d) => n + d.views, 0),
        suspicious: analytics ? days.reduce((n, d) => n + (d.suspicious ?? 0), 0) : null,
        search: search ? sumSearch(search.days) : null,
      },
      searchDays: (search?.days ?? []).map((r) => ({ date: r.keys[0]!, ...searchOf(r) })),
      cities: analytics ? suspiciousCities(analytics) : [],
      topPosts: top.slice(0, 10).map((p) => ({ title: p.id === 0 ? "Startseite" : plain(p.title), link: p.href, views: p.views })),
      referrers: (jetpack?.referrers.summary?.groups ?? []).slice(0, 8).map((g) => ({ name: REFERRER_NAMES[g.name] ?? g.name, views: g.total })),
      queries: (search?.queries ?? []).map((r) => ({ query: r.keys[0]!, ...searchOf(r) })),
      posts: this.posts(top, search, analytics ? readersByPage(analytics.pages, flagged) : null),
      // Jetpack liefert höchstens 500 Einträge: was fehlt, hat nicht mehr Aufrufe als der letzte
      viewsFloor: top.length >= 500 ? top.at(-1)!.views : 0,
    };
    return { stats, jetpack, search, analytics };
  }

  private async fetchInsights(range: StatisticsRange, base: Base): Promise<Insights> {
    const { stats, search } = base;
    const { from, to } = stats;
    const errors = { ...stats.errors };
    const shift = { previous: -range, lastYear: -364 };
    // Google liefert die jüngsten Tage verspätet: im Vergleich dieselben Tage weglassen, sonst sieht es wie ein Rückgang aus
    const searchTo = stats.searchDays.at(-1)?.date ?? to;
    const period = (days: number) => [addDays(from, days), addDays(searchTo, days)] as const;

    const searchDays = (days: number) => this.searchRows(...period(days), "date", 500);
    // was im Überblick schon fehlt, nicht noch einmal versuchen
    const [visits, older, sources, wordpress] = await Promise.all([
      base.analytics ? this.attempt(errors, "analytics", Promise.all(
        [shift.previous, shift.lastYear].map(async (days) => activeVisits(await this.origin(addDays(from, days), addDays(to, days)))),
      )) : null,
      search ? this.attempt(errors, "search", Promise.all([
        searchDays(shift.previous), searchDays(shift.lastYear),
        this.searchRows(...period(shift.previous), "page", 25_000), this.searchRows(from, to, "device", 10),
      ])) : null,
      base.analytics ? this.attempt(errors, "analytics", Promise.all([
        this.report(from, to, ["sessionSource"], ["sessions", "engagedSessions"], 250),
        this.report(from, to, ["sessionSource", "pagePath"], ["sessions"], 10_000),
      ])) : null,
      this.attempt(errors, "wordpress", this.postMeta(stats.posts.map((p) => p.link))),
    ]);

    const compare = (pick: (s: ReturnType<typeof sumSearch>) => number): Comparison | null => {
      if (!stats.totals.search || !older) return null;
      const value = (rows: SearchRow[]) => (rows.length ? pick(sumSearch(rows)) : null);
      return { current: pick(stats.totals.search), previous: value(older[0]), lastYear: value(older[1]) };
    };
    const titles = pageTitles(base.jetpack, stats.posts);
    const movers = moversOf(search?.pages ?? [], older?.[2] ?? [], titles);
    return {
      range, errors,
      comparison: {
        visits: visits && base.analytics ? { current: activeVisits(base.analytics), previous: visits[0]!, lastYear: visits[1]! } : null,
        clicks: compare((s) => s.clicks),
        impressions: compare((s) => s.impressions),
        position: compare((s) => s.position),
      },
      opportunities: findOpportunities(search?.pageQueries ?? [], range, titles),
      winners: older ? movers.winners : [],
      losers: older ? movers.losers : [],
      topics: topicStats(stats.posts),
      tags: wordpress ? tagStats(stats.posts, wordpress.posts, wordpress.tags) : [],
      sections: wordpress ? sectionStats(search?.pages ?? [], wordpress.categories) : [],
      sources: sources ? sourceStats(sources[0]) : [],
      aiPages: sources ? aiPages(sources[1], this.wp.url, titles) : [],
      devices: (older?.[3] ?? []).map((r) => ({ device: r.keys[0]!, ...searchOf(r) })),
    };
  }

  /** Kategorien der Website sowie Schlagwörter der Bühnenpost-Beiträge */
  private async postMeta(links: string[]): Promise<{ categories: WpCategory[]; posts: WpPostMeta[]; tags: WpTag[] }> {
    const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
    const slugs = links.map((l) => pathOf(l).split("/").at(-1)!).filter(Boolean);
    const [categories, posts] = await Promise.all([
      this.get("wp/v2/categories?per_page=100&_fields=id,name,link") as Promise<WpCategory[]>,
      Promise.all(chunks(slugs, 50).map((c) => this.get(`wp/v2/posts?per_page=100&_fields=link,tags&slug=${c.map(encodeURIComponent).join(",")}`) as Promise<WpPostMeta[]>)),
    ]);
    const ids = [...new Set(posts.flat().flatMap((p) => p.tags))];
    const tags = await Promise.all(chunks(ids, 100).map((c) => this.get(`wp/v2/tags?per_page=100&_fields=id,name&include=${c.join(",")}`) as Promise<WpTag[]>));
    return { categories, posts: posts.flat(), tags: tags.flat() };
  }

  private countries(jetpack: JetpackData | null, signals: Map<string, TrafficSignals>, analytics: boolean): CountryStat[] {
    const views = new Map<string, number>();
    for (const day of Object.values(jetpack?.countries.days ?? {})) {
      for (const v of day.views ?? []) views.set(v.country_code, (views.get(v.country_code) ?? 0) + v.views);
    }
    // ohne Jetpack bleiben wenigstens die Sitzungen aus Analytics sichtbar
    for (const code of signals.keys()) if (!views.has(code)) views.set(code, 0);
    return [...views]
      .map(([code, n]) => ({ code, views: n, signals: signals.get(code) ?? null, ...rateCountry(n, signals.get(code) ?? null, analytics) }))
      .sort((a, b) => b.views - a.views || (b.signals?.sessions ?? 0) - (a.signals?.sessions ?? 0));
  }

  private posts(top: { href: string; views: number }[], search: SearchData | null, readers: PageReaders | null): PostStat[] {
    const views = new Map(top.map((p) => [pathOf(p.href), p.views]));
    const pages = new Map<string, SearchRow[]>();
    for (const row of search?.pages ?? []) {
      const path = pathOf(row.keys[0]!);
      pages.set(path, [...(pages.get(path) ?? []), row]);
    }
    const queries = new Map<string, SearchRow[]>();
    for (const row of search?.pageQueries ?? []) {
      const path = pathOf(row.keys[0]!);
      const list = queries.get(path);
      if (list) list.push(row);
      else queries.set(path, [row]);
    }
    return this.published().map((post) => {
      const path = pathOf(post.link);
      const found = pages.get(path);
      return {
        ...post,
        views: views.get(path) ?? null,
        realViews: readers ? (readers.get(path)?.views ?? 0) : null,
        duration: readers?.get(path)?.duration ?? null,
        search: found ? sumSearch(found) : null,
        queries: (queries.get(path) ?? [])
          .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
          .slice(0, QUERIES_PER_POST)
          .map((r) => r.keys[1]!),
      };
    });
  }
}
