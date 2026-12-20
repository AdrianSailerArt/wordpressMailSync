/** Wochenbericht und Warnungen aus der Statistik als Mitteilung. */

import type { Alerts, Notice } from "./alerts.ts";
import type { Store } from "./db.ts";
import { addDays } from "./statistics-data.ts";
import type { Comparison, Insights, Statistics, StatisticsRange } from "./statistics-types.ts";

const URL = "/#statistics";
const REPORTED = "statistics_reported_week";
const CHECKED = "statistics_checked_day";
const WARNED = "statistics_warned";
const REPORT_HOUR = 8;
const CHECK_HOUR = 9;
/** dieselbe Warnung frühestens nach so vielen Tagen wieder */
const REPEAT_DAYS = 7;

const number = (n: number) => Math.round(n).toLocaleString("de-DE");
const change = ({ current, previous }: Comparison) =>
  previous ? ` (${current >= previous ? "+" : "−"}${Math.abs(Math.round(((current - previous) / previous) * 100))} %)` : "";

export const weeklyNotice = (stats: Statistics, insights: Insights): Notice => {
  const { visits, clicks } = insights.comparison;
  const best = [...stats.posts].sort((a, b) => (b.search?.clicks ?? 0) - (a.search?.clicks ?? 0))[0];
  const parts = [
    visits && `${number(visits.current)} aktive Besuche${change(visits)}`,
    clicks && `${number(clicks.current)} Google-Klicks${change(clicks)}`,
    best?.search?.clicks && `bester Beitrag: ${best.title} (${best.search.clicks} ${best.search.clicks === 1 ? "Klick" : "Klicks"})`,
  ].filter(Boolean);
  return { title: "Deine Woche in Zahlen", body: parts.join(" · ") || "Für diese Woche liegen keine Daten vor.", url: URL, tag: "wochenbericht" };
};

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** Bot-Welle: gestern doppelt so viele verdächtige Aufrufe wie im Schnitt der 14 Tage davor, mindestens 100 */
const botWave = (stats: Statistics): Notice | null => {
  const values = stats.days.map((d) => d.suspicious);
  if (values.length < 15 || values.some((v) => v === null)) return null;
  const last = values.at(-1)!;
  const usual = sum(values.slice(-15, -1) as number[]) / 14;
  if (last < 100 || last < usual * 2) return null;
  return { title: "Ungewöhnlich viele Bots", body: `Gestern ${number(last)} verdächtige Aufrufe, üblich sind etwa ${number(usual)} am Tag.`, url: URL, tag: "statistik-bots" };
};

/** Klick-Einbruch: sieben Tage mindestens 40 % unter den sieben davor, bei mindestens 20 Klicks vorher */
const clickDrop = (stats: Statistics): Notice | null => {
  // der jüngste Tag ist bei Google noch unvollständig
  const clicks = stats.searchDays.slice(0, -1).map((d) => d.clicks);
  if (clicks.length < 14) return null;
  const now = sum(clicks.slice(-7));
  const before = sum(clicks.slice(-14, -7));
  if (before < 20 || now > before * 0.6) return null;
  return { title: "Weniger Klicks von Google", body: `${number(now)} Klicks in sieben Tagen, in der Woche davor waren es ${number(before)}.`, url: URL, tag: "statistik-klicks" };
};
export const findWarnings = (stats: Statistics): Notice[] => [botWave(stats), clickDrop(stats)].filter((n) => n !== null);

/** Datum und Stunde in der eingestellten Zeitzone; `monday` ist der Montag der laufenden Woche */
const localTime = (now: Date, timeZone: string) => {
  const [date, time] = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(now).split(" ") as [string, string];
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return { date, hour: Number(time.slice(0, 2)), monday: addDays(date, -weekday), weekday };
};

type Source = {
  load: (range: StatisticsRange) => Promise<Statistics>;
  insights: (range: StatisticsRange) => Promise<Insights>;
};
type Deps = {
  source: Source;
  alerts: Pick<Alerts, "info">;
  store: Pick<Store, "getSetting" | "setSetting" | "log">;
  settings: () => { weekly: boolean; warnings: boolean };
  timezone: () => string;
  now?: () => Date;
};

/**
 * `tick` läuft stündlich und holt nach, was fällig ist – so geht nichts verloren, wenn der Mac morgens noch schlief.
 * Fehlen Daten, bleibt der Termin offen und der nächste Lauf versucht es wieder.
 */
export const createStatisticsReporter = ({ source, alerts, store, settings, timezone, now = () => new Date() }: Deps) => {
  const build = async () => {
    const [stats, insights] = await Promise.all([source.load(7), source.insights(7)]);
    return { notice: weeklyNotice(stats, insights), complete: !insights.errors.jetpack && !insights.errors.search && !insights.errors.analytics };
  };
  const send = (notice: Notice) => {
    store.log("run", "Wochenbericht", notice.body);
    alerts.info(notice);
  };

  const weekly = async () => {
    const t = localTime(now(), timezone());
    const reported = store.getSetting(REPORTED);
    // beim ersten Start nicht mitten in der Woche loslegen
    if (!reported) return store.setSetting(REPORTED, t.monday);
    if (reported >= t.monday || (t.weekday === 0 && t.hour < REPORT_HOUR)) return;
    const { notice, complete } = await build();
    if (!complete) return;
    store.setSetting(REPORTED, t.monday);
    send(notice);
  };

  const warnings = async () => {
    const t = localTime(now(), timezone());
    if (t.hour < CHECK_HOUR || store.getSetting(CHECKED) === t.date) return;
    const stats = await source.load(30);
    if (Object.keys(stats.errors).length) return;
    store.setSetting(CHECKED, t.date);
    const warned = JSON.parse(store.getSetting(WARNED) ?? "{}") as Record<string, string>;
    for (const notice of findWarnings(stats)) {
      if ((warned[notice.tag] ?? "") > addDays(t.date, -REPEAT_DAYS)) continue;
      warned[notice.tag] = t.date;
      store.log("run", notice.title, notice.body);
      alerts.info(notice);
    }
    store.setSetting(WARNED, JSON.stringify(warned));
  };

  return {
    tick: async () => {
      if (settings().weekly) await weekly();
      if (settings().warnings) await warnings();
    },
    /** auf Knopfdruck, unabhängig vom Termin */
    sendNow: async (): Promise<Notice> => {
      const { notice } = await build();
      send(notice);
      return notice;
    },
  };
};
