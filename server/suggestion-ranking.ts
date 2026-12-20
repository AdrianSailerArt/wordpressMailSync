/**
 * Reihenfolge der automatischen Vorschläge nach Erfolg: Mails zu Themen und Schlagwörtern, die auf der Website
 * gut laufen, kommen zuerst. Kleine Fallzahlen zählen wenig, ältere Mails verlieren mit jedem Tag etwas.
 */

import { topicNamesOf, topicStats } from "./statistics-insights.ts";
import type { PostStat, TopicStat } from "./statistics-types.ts";
import type { PressMail } from "./mail.ts";

export type Ranking = { score: number; /** warum die Mail vorn liegt; leer, wenn nichts heraussticht */ reason: string };
export type Ranker = (mail: Pick<PressMail, "subject" | "date">, now?: Date) => Ranking;

/** darunter sagt die Statistik nichts über Themen aus */
const MIN_POSTS = 5;
/** So viele durchschnittliche Beiträge werden dazugerechnet – ein einzelner Ausreißer macht noch kein gutes Thema */
const PRIOR = 3;
const PER_DAY = 0.9;

const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** null: zu wenige Daten, dann bleibt es bei der Reihenfolge des Eingangs */
export const createRanker = (posts: PostStat[], tags: TopicStat[]): Ranker | null => {
  if (posts.length < MIN_POSTS) return null;
  // echte Besuche, wenn Google Analytics sie für alle Beiträge kennt, sonst Google-Klicks
  const useViews = posts.every((p) => p.realViews !== null);
  const average = posts.reduce((n, p) => n + (useViews ? p.realViews! : p.search?.clicks ?? 0), 0) / posts.length;
  if (!average) return null;
  const factors = (stats: TopicStat[]) => stats.flatMap((s) => {
    const value = useViews ? s.realViews : s.clicks;
    return value === null ? [] : [{ name: s.name, factor: (value * s.posts + average * PRIOR) / (s.posts + PRIOR) / average }];
  });
  const topics = new Map(factors(topicStats(posts)).map((t) => [t.name, t]));
  const keywords = factors(tags).map((t) => ({ ...t, key: words(t.name) })).filter((t) => t.key.trim().length >= 3);

  return (mail, now = new Date()) => {
    const subject = words(mail.subject);
    const best = (list: { name: string; factor: number }[]) => list.toSorted((a, b) => b.factor - a.factor)[0];
    const matched = [
      best(topicNamesOf(mail.subject).flatMap((name) => topics.get(name) ?? [])),
      best(keywords.filter((t) => subject.includes(t.key))),
    ].filter((m) => m !== undefined);
    const age = Math.max(0, (now.getTime() - Date.parse(mail.date)) / 86_400_000) || 0;
    const top = best(matched);
    return {
      score: matched.reduce((n, m) => n * m.factor, 1) * PER_DAY ** age,
      reason: top && top.factor >= 1.1 ? `„${top.name}“ läuft ${top.factor.toLocaleString("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}× so gut wie der Durchschnitt` : "",
    };
  };
};
