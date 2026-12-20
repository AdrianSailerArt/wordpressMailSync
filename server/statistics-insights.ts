/** Auswertungen der Statistik als reine Funktionen: SEO-Chancen, Gewinner und Verlierer, Themen, Quellen. */

import { pathOf, plain, reportRows, sumSearch, type AnalyticsReport, type JetpackData, type SearchRow } from "./statistics-data.ts";
import type { Mover, Opportunity, PostStat, SectionStat, SourceStat, TopicStat } from "./statistics-types.ts";

export type WpCategory = { id: number; name: string; link: string };
export type WpPostMeta = { link: string; tags: number[] };
export type WpTag = { id: number; name: string };

/** Titel zu einer Adresse */
export type TitleOf = (url: string) => string;

/** Bekannte Titel aus Bühnenpost und Jetpack, sonst lesbar aus der Adresse */
export const pageTitles = (jetpack: JetpackData | null, posts: Pick<PostStat, "title" | "link">[]): TitleOf => {
  const known = new Map<string, string>([["/", "Startseite"]]);
  for (const p of jetpack?.top.summary?.postviews ?? []) if (p.id !== 0) known.set(pathOf(p.href), plain(p.title));
  for (const p of posts) known.set(pathOf(p.link), p.title);
  return (url) => {
    const path = pathOf(url);
    const slug = path.split("/").at(-1)!.replaceAll("-", " ");
    return known.get(path) ?? slug.charAt(0).toUpperCase() + slug.slice(1);
  };
};

// ---- SEO-Chancen ---------------------------------------------------------------------------

/** Einblendungen in 90 Tagen, ab denen ein Begriff zählt; kürzere Zeiträume anteilig */
const MIN_IMPRESSIONS_90 = 50;
const MIN_IMPRESSIONS = 10;
const MAX_POSITION = 15;
/** bis hierhin steht der Treffer weit genug oben – dann liegt es am Titel oder an der Beschreibung */
const TOP_POSITION = 5;
const LOW_CTR = 0.03;

/** Viel gesehen, kaum geklickt, auf Position 1–15; je Begriff die Seite mit den meisten Einblendungen. */
export const findOpportunities = (rows: SearchRow[], range: number, titleOf: TitleOf): Opportunity[] => {
  const min = Math.max(MIN_IMPRESSIONS, Math.round((MIN_IMPRESSIONS_90 * range) / 90));
  const best = new Map<string, SearchRow>();
  for (const row of rows) {
    const query = row.keys[1]!;
    // Abfragen mit Suchbefehlen stammen von Werkzeugen, nicht von Lesern
    if (/\b(site|intitle|inurl):/.test(query)) continue;
    if ((best.get(query)?.impressions ?? 0) < row.impressions) best.set(query, row);
  }
  return [...best.values()]
    .filter((r) => r.impressions >= min && r.position <= MAX_POSITION && r.clicks / r.impressions < LOW_CTR)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 40)
    .map((r) => ({
      query: r.keys[1]!, link: r.keys[0]!, title: titleOf(r.keys[0]!), kind: r.position <= TOP_POSITION ? "snippet" : "content",
      clicks: r.clicks, impressions: r.impressions, position: r.position,
    }));
};

// ---- Gewinner und Verlierer ------------------------------------------------------------------

const clicksByPath = (rows: SearchRow[]) => {
  const out = new Map<string, { link: string; clicks: number }>();
  for (const r of rows) {
    const path = pathOf(r.keys[0]!);
    out.set(path, { link: out.get(path)?.link ?? r.keys[0]!, clicks: (out.get(path)?.clicks ?? 0) + r.clicks });
  }
  return out;
};

/** Ein einzelner Klick mehr oder weniger ist Zufall – gezählt wird ab zwei. */
export const moversOf = (current: SearchRow[], previous: SearchRow[], titleOf: TitleOf): { winners: Mover[]; losers: Mover[] } => {
  const now = clicksByPath(current);
  const before = clicksByPath(previous);
  const all = [...new Set([...now.keys(), ...before.keys()])]
    .map((path): Mover => {
      const link = (now.get(path) ?? before.get(path))!.link;
      return { title: titleOf(link), link, clicks: now.get(path)?.clicks ?? 0, previous: before.get(path)?.clicks ?? 0 };
    })
    .filter((m) => Math.abs(m.clicks - m.previous) >= 2)
    .sort((a, b) => b.clicks - b.previous - (a.clicks - a.previous));
  return { winners: all.filter((m) => m.clicks > m.previous).slice(0, 8), losers: all.filter((m) => m.clicks < m.previous).reverse().slice(0, 8) };
};

// ---- Themen ----------------------------------------------------------------------------------

const TOPICS: [string, RegExp][] = [
  ["Tour & Konzerte", /tour|konzert|\blive\b|termine|akustikshow/i],
  ["Festivals", /festival|fest\b|open[- ]?air|rock am ring/i],
  ["Alben", /album|deb[uü]t|\bep\b/i],
  ["Singles & Videos", /single|video|song/i],
];

const average = (posts: PostStat[]): Pick<TopicStat, "posts" | "clicks" | "realViews"> => ({
  posts: posts.length,
  clicks: posts.reduce((n, p) => n + (p.search?.clicks ?? 0), 0) / posts.length,
  realViews: posts.some((p) => p.realViews === null) ? null : posts.reduce((n, p) => n + p.realViews!, 0) / posts.length,
});
const byClicks = (a: TopicStat, b: TopicStat) => b.clicks - a.clicks || (b.realViews ?? 0) - (a.realViews ?? 0);

/** Themen eines Titels oder Betreffs; passt keins, „Sonstiges“ */
export const topicNamesOf = (title: string): string[] => {
  const names = TOPICS.filter(([, words]) => words.test(title)).map(([name]) => name);
  return names.length ? names : ["Sonstiges"];
};

/** Themen nach Stichworten im Titel; ein Beitrag kann zu mehreren gehören. */
export const topicStats = (posts: PostStat[]): TopicStat[] => {
  const groups = TOPICS.map(([name, words]) => [name, posts.filter((p) => words.test(p.title))] as const);
  const rest = posts.filter((p) => !TOPICS.some(([, words]) => words.test(p.title)));
  return [...groups, ["Sonstiges", rest] as const].filter(([, list]) => list.length).map(([name, list]) => ({ name, ...average(list) })).sort(byClicks);
};

/** Schlagwörter, die mindestens zwei Beiträge haben */
export const tagStats = (posts: PostStat[], meta: WpPostMeta[], tags: WpTag[]): TopicStat[] => {
  const tagsOf = new Map(meta.map((m) => [pathOf(m.link), new Set(m.tags)]));
  return tags
    .map((t) => ({ name: plain(t.name), list: posts.filter((p) => tagsOf.get(pathOf(p.link))?.has(t.id)) }))
    .filter((t) => t.list.length >= 2)
    .map((t) => ({ name: t.name, ...average(t.list) }))
    .sort(byClicks)
    .slice(0, 12);
};

/** Google-Klicks der ganzen Website nach Bereich; Unterkategorien mit ihrer Oberkategorie („Musik › News“) */
export const sectionStats = (pages: SearchRow[], categories: WpCategory[]): SectionStat[] => {
  const names = new Map(categories.map((c) => [pathOf(c.link), plain(c.name)]));
  const label = (path: string) => {
    const parts = path.split("/").filter(Boolean);
    return parts.map((_, i) => names.get(`/${parts.slice(0, i + 1).join("/")}`)).filter(Boolean).join(" › ");
  };
  const groups = new Map<string, SearchRow[]>();
  for (const row of pages) {
    const path = pathOf(row.keys[0]!);
    const name = path === "/" ? "Startseite" : label(names.has(path) ? path : path.slice(0, path.lastIndexOf("/"))) || "Sonstige Seiten";
    const list = groups.get(name);
    if (list) list.push(row);
    else groups.set(name, [row]);
  }
  return [...groups]
    .map(([name, rows]) => {
      const { clicks, impressions } = sumSearch(rows);
      return { name, pages: new Set(rows.map((r) => pathOf(r.keys[0]!))).size, clicks, impressions };
    })
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
};

// ---- Quellen ---------------------------------------------------------------------------------

const SOURCES: [RegExp, string, boolean][] = [
  [/chatgpt|openai/i, "ChatGPT", true], [/perplexity/i, "Perplexity", true], [/gemini/i, "Gemini", true], [/copilot/i, "Copilot", true],
  [/claude\.ai/i, "Claude", true], [/deepseek/i, "DeepSeek", true], [/mistral/i, "Mistral", true],
  [/facebook/i, "Facebook", false], [/instagram/i, "Instagram", false], [/^google$/i, "Google", false], [/^bing$/i, "Bing", false],
  [/ecosia/i, "Ecosia", false], [/duckduckgo/i, "DuckDuckGo", false], [/^\(direct\)$/, "Direktzugriff", false],
];
const sourceOf = (raw: string) => {
  const [, name, ai] = SOURCES.find(([pattern]) => pattern.test(raw)) ?? [null, raw, false];
  return { name, ai };
};

/** Nach aktiven Sitzungen sortiert – so stehen Bots nicht oben */
export const sourceStats = (report: AnalyticsReport): SourceStat[] => {
  const out = new Map<string, SourceStat>();
  for (const [[raw], [sessions, engaged]] of reportRows(report)) {
    if (!raw || raw === "(not set)") continue;
    const { name, ai } = sourceOf(raw);
    const s = out.get(name) ?? { name, ai, sessions: 0, engaged: 0 };
    s.sessions += sessions!;
    s.engaged += engaged!;
    out.set(name, s);
  }
  return [...out.values()].sort((a, b) => b.engaged - a.engaged || b.sessions - a.sessions);
};

/** Seiten, auf die KI-Assistenten verweisen */
export const aiPages = (report: AnalyticsReport, site: string, titleOf: TitleOf) => {
  const out = new Map<string, number>();
  for (const [[raw, page], [sessions]] of reportRows(report)) {
    if (sourceOf(raw!).ai) out.set(pathOf(page!), (out.get(pathOf(page!)) ?? 0) + sessions!);
  }
  return [...out]
    .map(([path, sessions]) => ({ title: titleOf(path), link: `${site}${path === "/" ? "/" : `${path}/`}`, sessions }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 8);
};
