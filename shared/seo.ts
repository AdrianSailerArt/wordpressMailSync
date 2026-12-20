/** SEO-Titel veröffentlichter Beiträge – gemeinsam für Server und Dashboard. */

import { findDates } from "./dates";

export type SeoFields = { seo_title: string; meta_description: string };
/** seo_title leer: das SEO-Plugin bildet den Titel selbst; `shown` ist, was es tatsächlich ausgibt */
export type SeoPost = SeoFields & { id: number; title: string; link: string; shown: string; /** Beitrag als Text, für die Prüfung */ text: string };
export type SeoProposal = { post: SeoPost; queries: string[]; titles: string[]; meta_description: string };
/** Freigabe: `previous` ist der Stand, auf dem der Vorschlag beruht */
export type SeoEdit = SeoFields & { link: string; previous: SeoFields };

export const SEO_TITLE_MAX = 70;
/** so viele Zeichen zeigt Google ungefähr an */
export const SEO_TITLE_GOOD = 60;
export const META_MAX = 160;

/** Termine und Zahlen, die im Beitrag nicht vorkommen – vermutlich erfunden */
export const unknownFacts = (text: string, source: string): string[] => {
  const known = new Set(findDates(source).map((d) => d.key));
  const dates = findDates(text);
  const rest = dates.reduce((s, d) => s.replace(d.text, d.year ? ` ${d.year} ` : " "), text);
  const numbers = new Set((source.match(/\d+/g) ?? []).map(Number));
  return [
    ...dates.filter((d) => !known.has(d.key)).map((d) => d.text),
    ...new Set((rest.match(/\d+/g) ?? []).filter((n) => !numbers.has(Number(n)))),
  ];
};
