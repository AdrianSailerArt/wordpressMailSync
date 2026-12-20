/** Sperrfristen in Pressemitteilungen erkennen („Sperrfrist: 14.11.2026, 10 Uhr“, „Embargo until …“). */

import { findDates } from "../shared/dates.ts";
import type { Embargo } from "../shared/editorial.ts";
import { mailText, type PressMail } from "./mail.ts";

const KEYWORD = /sperr-?(?:frist|vermerk)|embargo/gi;
/** „keine Sperrfrist“, „Embargo: none“ – ausdrücklich freigegeben */
const FREE_BEFORE = /\b(?:keine[rn]?|ohne|no|without)\s+$/i;
const FREE_AFTER = /^\w*\s*[:–-]?\s*(?:keine?\b|none\b|entfällt|aufgehoben|abgelaufen|lifted)/i;
const TIME = /(?<![\d.:])(\d{1,2})(?:[:.](\d{2}))?\s*(uhr|h\b|a\.?m\b|p\.?m\b)|(?<![\d.:])(\d{1,2}):(\d{2})(?!\d)/i;

const pad = (n: number) => String(n).padStart(2, "0");
const addDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Ortszeit als „2026-11-14T10:00“ – so lässt sie sich direkt mit `until` vergleichen */
export const localTime = (timezone: string | undefined, date: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "short" }).format(date).replace(" ", "T");

/** Fehlt das Jahr, ist das nächste passende Datum ab dem Versand der Mail gemeint (ein Monat Spielraum) */
const yearFor = (key: string, sent: Date) => {
  const [day, month] = key.split(".").map(Number);
  const year = sent.getUTCFullYear();
  return Date.UTC(year, month! - 1, day!) < sent.getTime() - 31 * 86_400_000 ? year + 1 : year;
};

const timeIn = (text: string): string | null => {
  const m = text.match(TIME);
  if (!m) return null;
  let hour = Number(m[1] ?? m[4]);
  const suffix = (m[3] ?? "").toLowerCase();
  if (suffix.startsWith("p") && hour < 12) hour += 12;
  if (suffix.startsWith("a") && hour === 12) hour = 0;
  const minute = Number(m[2] ?? m[5] ?? 0);
  return hour > 24 || minute > 59 ? null : `${pad(Math.min(hour, 23))}:${hour === 24 ? "59" : pad(minute)}`;
};

const untilIn = (context: string, sent: Date): string | null => {
  const date = findDates(context)[0];
  if (!date) return null;
  const [day, month] = date.key.split(".");
  const iso = `${date.year ?? yearFor(date.key, sent)}-${month}-${day}`;
  // die Uhrzeit steht vor oder nach dem Datum; das Datum selbst darf nicht als Uhrzeit zählen
  const time = timeIn(context.replace(date.text, " | "));
  if (time) return `${iso}T${time}`;
  return /einschlie(?:ß|ss)lich|inklusive|inclusive/i.test(context) ? `${addDay(iso)}T00:00` : `${iso}T00:00`;
};

/** null: keine Sperrfrist genannt. Bei mehreren Angaben zählt die späteste. */
export const findEmbargo = (mail: Pick<PressMail, "subject" | "body" | "date" | "attachments">, timezone?: string, now = new Date()): Embargo | null => {
  const text = `${mail.subject}\n\n${mailText(mail)}`;
  const sent = Number.isNaN(Date.parse(mail.date)) ? now : new Date(mail.date);
  const found = [...text.matchAll(KEYWORD)].flatMap((m) => {
    const after = text.slice(m.index + m[0].length, m.index + 200).split(/\n\s*\n/)[0]!;
    const before = text.slice(Math.max(0, m.index - 80), m.index).split("\n").at(-1)!;
    if (FREE_BEFORE.test(before) || FREE_AFTER.test(after)) return [];
    return [{
      until: untilIn(after, sent) ?? untilIn(before, sent),
      text: `${before}${m[0]}${after}`.replace(/\s+/g, " ").trim().slice(0, 180),
    }];
  });
  if (!found.length) return null;
  const { until, text: quote } = found.sort((a, b) => (b.until ?? "").localeCompare(a.until ?? ""))[0]!;
  return { until, text: quote, active: until === null || localTime(timezone, now) < until };
};
