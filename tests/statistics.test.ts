import { describe, expect, test } from "bun:test";
import { demoPosts, demoWpGet } from "../server/demo.ts";
import { Store } from "../server/db.ts";
import { createPageSpeed } from "../server/page-speed.ts";
import { findOpportunities, moversOf, sectionStats } from "../server/statistics-insights.ts";
import { createStatisticsReporter, findWarnings } from "../server/statistics-report.ts";
import type { Statistics } from "../server/statistics-types.ts";
import { countryCode, rateTraffic, StatisticsService, type WpGet } from "../server/statistics.ts";

const now = () => new Date("2026-12-18T09:00:00Z");
const service = (get: WpGet = demoWpGet) =>
  new StatisticsService({ url: "https://example.com", user: "demo" }, { timezone: "Europe/Berlin" }, demoPosts, get, now);

describe("Bot-Erkennung", () => {
  test("drei Anzeichen = verdächtig, eines = unauffällig", () => {
    expect(rateTraffic({ sessions: 3126, engagement: 0.001, duration: 0.09, direct: 0.997 })).toMatchObject({ rating: "suspicious", reasons: { length: 3 } });
    expect(rateTraffic({ sessions: 297, engagement: 0.55, duration: 95, direct: 0.2 }).rating).toBe("normal");
    expect(rateTraffic({ sessions: 12, engagement: 0.33, duration: 12, direct: 0.83 }).rating).toBe("normal");
    expect(rateTraffic({ sessions: 100, engagement: 0.05, duration: 2, direct: 0.1 }).rating).toBe("notable");
  });
  test("bei wenigen Sitzungen keine Aussage", () => {
    expect(rateTraffic({ sessions: 9, engagement: 0, duration: 0, direct: 1 }).rating).toBe("unknown");
    expect(rateTraffic(null).rating).toBe("unknown");
  });
  test("Ländernamen von Google werden zu ISO-Codes", () => {
    expect(["China", "Germany", "Türkiye", "Hong Kong", "United Kingdom", "Myanmar (Burma)", "Czechia", "South Korea", "Russia", "Vietnam"].map(countryCode)).toEqual(["CN", "DE", "TR", "HK", "GB", "MM", "CZ", "KR", "RU", "VN"]);
    expect(countryCode("(not set)")).toBeNull();
  });
});

describe("Statistik", () => {
  test("nur ganze Tage, Bots je Tag abgetrennt", async () => {
    const s = await service().load(7);
    expect([s.from, s.to, s.days.length]).toEqual(["2026-12-11", "2026-12-17", 7]);
    expect(s.countries.filter((c) => c.rating === "suspicious").map((c) => c.code)).toEqual(["CN", "US"]);
    const flagged = s.countries.filter((c) => c.rating === "suspicious").reduce((n, c) => n + c.views, 0);
    expect(s.totals.suspicious).toBe(flagged);
    expect(s.totals.views).toBeGreaterThan(flagged);
    expect(s.cities.map((c) => [c.city, c.dataCenter])).toEqual([["Shenzhen", false], ["Guangzhou", false], ["Ashburn", true]]);
  });
  test("Land mit vielen Aufrufen, aber kaum Sitzungen in Analytics gilt als Bot-Herkunft", async () => {
    const s = await service(async (path) => {
      if (path.includes("/country-views")) return { days: { "2026-12-17": { views: [{ country_code: "GB", views: 16_000 }, { country_code: "DE", views: 1400 }] } } };
      return demoWpGet(path);
    }).load(30);
    expect(s.countries.slice(0, 2).map((c) => [c.code, c.rating])).toEqual([["GB", "suspicious"], ["DE", "normal"]]);
  });
  test("ordnet Aufrufe und Google-Daten den Beiträgen zu", async () => {
    const s = await service().load(30);
    expect(s.posts[0]).toMatchObject({ views: 64, realViews: 32, duration: 90, search: { clicks: 21 }, queries: ["nordlicht kollektiv tour", "nordlicht kollektiv vorband"] });
    expect(s.posts[2]).toMatchObject({ views: null, search: null, queries: [] });
    expect(s.topPosts[0]!.title).toBe("Startseite");
  });
  test("fällt eine Quelle aus, bleiben die anderen – und das Ergebnis wird nicht gespeichert", async () => {
    let calls = 0;
    const s = service(async (path) => {
      calls++;
      if (path.includes("analytics-4")) throw new Error("kaputt");
      return demoWpGet(path);
    });
    const first = await s.load(30);
    expect(first.errors).toEqual({ analytics: "Google Analytics: kaputt" });
    expect(first.totals.suspicious).toBeNull();
    expect(first.totals.views).toBeGreaterThan(0);
    const before = calls;
    await s.load(30);
    expect(calls).toBeGreaterThan(before);
  });
  test("vollständige Ergebnisse kommen aus dem Zwischenspeicher, außer beim Aktualisieren", async () => {
    let calls = 0;
    const s = service((path) => (calls++, demoWpGet(path)));
    await s.load(30);
    const before = calls;
    await s.load(30);
    expect(calls).toBe(before);
    await s.load(30, true);
    expect(calls).toBeGreaterThan(before);
  });
  test("veröffentlichte Beiträge aus dem Verlauf, jede Adresse einmal", () => {
    const store = new Store(":memory:");
    store.log("published", "Alt", "", "https://example.com/a/");
    store.log("published", "Neu", "", "https://example.com/a/");
    store.log("published", "Ohne Adresse");
    store.log("skipped", "Übersprungen", "", "https://example.com/b/");
    expect(store.publishedPosts().map((p) => p.link)).toEqual(["https://example.com/a/"]);
  });
});

const row = (keys: string[], clicks: number, impressions: number, position: number) => ({ keys, clicks, impressions, position });
const title = (url: string) => url;

describe("Auswertungen", () => {
  test("SEO-Chancen: viel gesehen, kaum geklickt – Tipp je nach Position", () => {
    const found = findOpportunities([
      row(["https://e.de/a/", "oben ohne klicks"], 0, 900, 3.2),
      row(["https://e.de/b/", "oben ohne klicks"], 0, 40, 9),
      row(["https://e.de/c/", "seite zwei"], 1, 200, 11),
      row(["https://e.de/d/", "läuft gut"], 30, 300, 2),
      row(["https://e.de/e/", "zu weit hinten"], 0, 800, 30),
      row(["https://e.de/f/", "zu selten"], 0, 20, 6),
      row(["https://e.de/g/", "band site:.de"], 0, 500, 6),
    ], 90, title);
    expect(found.map((o) => [o.query, o.kind, o.link])).toEqual([["oben ohne klicks", "snippet", "https://e.de/a/"], ["seite zwei", "content", "https://e.de/c/"]]);
  });
  test("Gewinner und Verlierer, auch neue und verschwundene Seiten", () => {
    const m = moversOf([row(["https://e.de/neu/"], 5, 9, 1), row(["https://e.de/stabil/"], 4, 9, 1)], [row(["https://e.de/weg"], 7, 9, 1), row(["https://e.de/stabil"], 3, 9, 1)], title);
    expect(m.winners).toMatchObject([{ link: "https://e.de/neu/", clicks: 5, previous: 0 }]);
    expect(m.losers).toMatchObject([{ link: "https://e.de/weg", clicks: 0, previous: 7 }]);
  });
  test("Bereiche nach Kategorie, mit Oberkategorie", () => {
    const s = sectionStats([row(["https://e.de/musik/news/a/"], 3, 10, 1), row(["https://e.de/"], 1, 10, 1), row(["https://e.de/impressum/"], 0, 10, 1)], [
      { id: 1, name: "Musik", link: "https://e.de/musik/" }, { id: 2, name: "News", link: "https://e.de/musik/news/" },
    ]);
    expect(s.map((x) => x.name)).toEqual(["Musik › News", "Startseite", "Sonstige Seiten"]);
  });
  test("Vergleich, Themen, Quellen und KI-Seiten im Ganzen", async () => {
    const i = await service().insights(30);
    expect(i.errors).toEqual({});
    // ohne China (3) und USA (8), in jedem Zeitraum eigens gewertet
    expect(i.comparison.visits).toEqual({ current: 424, previous: 424, lastYear: 424 });
    expect(i.comparison.clicks!.previous).toBeGreaterThan(0);
    expect(i.sources.find((s) => s.name === "Facebook")).toEqual({ name: "Facebook", ai: false, sessions: 32, engaged: 12 });
    expect(i.aiPages).toEqual([{ title: "Nordlicht Kollektiv: Weite Tour 2027", link: "https://example.com/news/nordlicht-kollektiv-weite-tour-2027/", sessions: 9 }]);
    expect(i.tags.map((t) => [t.name, t.posts])).toEqual([["Indie", 2], ["2027", 3]]);
    expect(i.topics[0]!.name).toBe("Tour & Konzerte");
  });
  test("Ladezeit: letztes Ergebnis bleibt bei einem Fehlschlag erhalten", async () => {
    const store = new Store(":memory:");
    const page = { title: "Startseite", link: "https://example.com/", strategy: "mobile" as const };
    expect((await createPageSpeed({ url: "https://example.com" }, store, demoWpGet).measure([page])).results).toMatchObject([{ score: 62, lcp: 4.1 }]);
    const broken = createPageSpeed({ url: "https://example.com" }, store, async () => { throw new Error("Zeit abgelaufen"); });
    expect(await broken.measure([page])).toMatchObject({ results: [{ score: 62 }], errors: ["Startseite: Zeit abgelaufen"] });
    expect(createPageSpeed({ url: "https://andere.example" }, store, demoWpGet).last().results).toEqual([]);
  });
});

describe("Wochenbericht und Warnungen", () => {
  const setup = (start: string) => {
    const store = new Store(":memory:");
    const sent: string[] = [];
    let time = new Date(start);
    const s = new StatisticsService({ url: "https://example.com", user: "demo" }, { timezone: "Europe/Berlin" }, demoPosts, demoWpGet, () => time);
    const reporter = createStatisticsReporter({
      source: s, store, alerts: { info: (n) => void sent.push(n.title) }, timezone: () => "Europe/Berlin", now: () => time,
      settings: () => ({ weekly: true, warnings: false }),
    });
    return { sent, reporter, at: async (iso: string) => { time = new Date(iso); await reporter.tick(); } };
  };
  test("einmal pro Woche ab Montag 8 Uhr, verpasste Läufe werden nachgeholt", async () => {
    const { sent, reporter, at } = setup("2026-12-18T09:00:00Z");
    await reporter.tick();
    expect(sent).toEqual([]);
    await at("2026-12-21T06:05:00Z"); // Montag 7:05 Uhr
    expect(sent).toEqual([]);
    await at("2026-12-22T12:05:00Z"); // Mac war montags aus
    await at("2026-12-22T13:05:00Z");
    expect(sent).toEqual(["Deine Woche in Zahlen"]);
  });
  test("warnt bei Bot-Welle und Klick-Einbruch, sonst nicht", () => {
    const day = (i: number) => `2026-11-${String(i + 1).padStart(2, "0")}`;
    const stats = (bots: number, clicks: number) => ({
      days: Array.from({ length: 20 }, (_, i) => ({ date: day(i), views: 500, suspicious: i === 19 ? bots : 120 })),
      searchDays: Array.from({ length: 20 }, (_, i) => ({ date: day(i), clicks: i >= 12 ? clicks : 8, impressions: 1, position: 1 })),
    }) as unknown as Statistics;
    expect(findWarnings(stats(130, 8))).toEqual([]);
    expect(findWarnings(stats(400, 2)).map((n) => n.tag)).toEqual(["statistik-bots", "statistik-klicks"]);
  });
});
