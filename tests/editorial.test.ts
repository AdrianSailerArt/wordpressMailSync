import { describe, expect, test } from "bun:test";
import { findEmbargo } from "../server/embargo.ts";
import { applyUpdate, updateTask, updateView } from "../server/post-update.ts";
import { cleanSocial, socialTask } from "../server/social.ts";
import { createRanker } from "../server/suggestion-ranking.ts";
import type { PostStat } from "../server/statistics-types.ts";
import { rankPosts, WordPress } from "../server/wordpress.ts";
import { ArticleSchema } from "../server/rewrite.ts";
import { ownLinks, relatedHtml } from "../shared/related.ts";
import type { PressMail } from "../server/mail.ts";

const NOW = new Date("2026-11-13T12:00:00Z");
const embargo = (body: string, subject = "Presse", date = "2026-11-10T09:00:00Z") => findEmbargo({ subject, body, date }, "Europe/Berlin", NOW);

describe("Sperrfrist", () => {
  test("Datum und Uhrzeit, gültig bis zur Minute in der Zeitzone der Redaktion", () => {
    expect(embargo("Sperrfrist: 14.11.2026, 10 Uhr\n\nText")).toMatchObject({ until: "2026-11-14T10:00", active: true });
    // 13:00 Uhr in Berlin
    expect(embargo("Sperrfrist: 13.11.2026, 13:00 Uhr")!.active).toBe(false);
    expect(embargo("Sperrfrist: 13.11.2026, 13:01 Uhr")!.active).toBe(true);
  });
  test("englisch, im Betreff, Uhrzeit vor dem Datum, Datum vor dem Wort", () => {
    expect(embargo("", "EMBARGO until November 14, 2026 3pm: Band X")!.until).toBe("2026-11-14T15:00");
    expect(embargo("Embargo: 10:30 Uhr am 14. November 2026")!.until).toBe("2026-11-14T10:30");
    expect(embargo("Bis 14.11.2026 gilt eine Sperrfrist.")!.until).toBe("2026-11-14T00:00");
  });
  test("ohne Uhrzeit ab Tagesbeginn frei, „einschließlich“ erst am Tag danach", () => {
    expect(embargo("Sperrfrist 14.11.2026")!.until).toBe("2026-11-14T00:00");
    expect(embargo("Sperrfrist bis einschließlich 30.11.2026")!.until).toBe("2026-12-01T00:00");
  });
  test("fehlendes Jahr richtet sich nach dem Versand, auch über den Jahreswechsel", () => {
    expect(embargo("Sperrfrist: 14.11., 10 Uhr")!.until).toBe("2026-11-14T10:00");
    expect(embargo("Sperrfrist: 05.01., 10 Uhr", "x", "2026-12-28T09:00:00Z")!.until).toBe("2027-01-05T10:00");
  });
  test("ohne Datum warnen; ausdrücklich keine Sperrfrist und Mails ohne das Wort nicht", () => {
    expect(embargo("Bitte Sperrfrist beachten!")).toMatchObject({ until: null, active: true });
    expect(embargo("Es gilt keine Sperrfrist.")).toBeNull();
    expect(embargo("Sperrfrist: keine")).toBeNull();
    expect(embargo("Embargo: none")).toBeNull();
    expect(embargo("Tour 2027 ab 14.11.2026")).toBeNull();
  });
  test("ein Termin im nächsten Absatz gehört nicht zur Sperrfrist; die späteste zählt", () => {
    expect(embargo("Sperrfrist beachten\n\n20.12.2026 Hamburg")!.until).toBeNull();
    expect(embargo("Sperrfrist: 14.11.2026\n\nSperrfrist Video: 16.11.2026")!.until).toBe("2026-11-16T00:00");
  });
});

describe("Interne Links", () => {
  const post = (id: number, title: string, date = "2026-01-01") => ({ id, title, link: `https://blog.de/${id}/`, date });
  test("Band im Titel vor gemeinsamem Schlagwort, allgemeines Schlagwort allein reicht nicht", () => {
    const ranked = rankPosts([
      { term: "Band X", tagged: false, posts: [post(1, "Band X live"), post(2, "Ganz anderes Thema")] },
      { term: "Band X", tagged: true, posts: [post(3, "Interview der Woche")] },
      { term: "Hamburg", tagged: true, posts: [post(4, "Neuer Club")] },
    ], "Band X: Tour 2027");
    expect(ranked.map((p) => p.id)).toEqual([1, 3]);
    expect(ranked[0]!.matched).toEqual(["Band X"]);
  });
  test("nur eigene Adressen, Titel maskiert, ohne Auswahl kein Block", () => {
    const links = [{ url: "https://www.blog.de/a/", title: "A <b>" }, { url: "https://evil.de/", title: "x" }, { url: "javascript:alert(1)", title: "x" }];
    expect(ownLinks(links, "https://blog.de")).toEqual([links[0]!]);
    expect(relatedHtml([links[0]!])).toContain('<a href="https://www.blog.de/a/">A &lt;b&gt;</a>');
    expect(relatedHtml([])).toBe("");
  });
});

const mail = { uid: 1, messageId: "<1>", subject: "Zusatztermin", sender: "x", date: "", images: [], body: "Neu: 20.03.2027 Berlin. Köln jetzt am 22.03.2027. Infos https://band.de/tour" } as PressMail;

describe("Beitrag aktualisieren", () => {
  const content = '<!-- wp:list -->\n<ul><li>14.03. – Köln – Rock &amp; Pop</li><li>15.03. – Köln</li></ul>\n<a href="https://x.de/14.03.">Link</a>';
  test("ersetzt genau eine sichtbare Stelle und lässt alles andere unverändert", () => {
    const { result, skipped } = applyUpdate(content, { note_html: "<p>Neu</p>", replacements: [{ old: "14.03. – Köln – Rock & Pop", new: "22.03. – Köln – Rock & <Pop>" }] }, "19.12.2026");
    expect(skipped).toEqual([]);
    expect(result).toBe(`<h2>Update vom 19.12.2026</h2>\n<p>Neu</p>\n\n${content.replace("14.03. – Köln – Rock &amp; Pop", "22.03. – Köln – Rock &amp; &lt;Pop&gt;")}`);
  });
  test("mehrdeutige, fehlende und nur in Tags stehende Stellen bleiben stehen und werden gemeldet", () => {
    const replacements = ["Köln", "Wien", "https://x.de/14.03.", "wp:list"].map((old) => ({ old, new: "X" }));
    expect(applyUpdate(content, { note_html: "", replacements }, "x")).toEqual({ result: content, skipped: replacements.map((r) => r.old) });
  });
  test("erfundene Termine fallen auf, bekannte nicht", () => {
    const post = { id: 1, title: "T", link: "l", content, modified: "" };
    const view = updateView({ post, reason: "", note_html: "<p>20.03.2027 und 01.04.2027</p>", replacements: [{ old: "x", new: "15.03." }] }, mail, "19.12.2026");
    expect(view.unknownDates).toEqual(["01.04.2027"]);
  });
  test("Antwort des Modells: gefährliches HTML und erfundene Links fallen weg, leere Ersetzungen auch", () => {
    const out = updateTask(mail, { title: "T", content }).parse({
      reason: "r", replacements: [{ old: "a", new: "" }, { old: "a", new: "b" }],
      note_html: '<p onclick="x()">Neu <script>alert(1)</script><a href="https://band.de/tour">Tour</a> <a href="https://erfunden.de/x">hier</a></p>',
    });
    expect(out.replacements).toEqual([{ old: "a", new: "b" }]);
    expect(out.note_html).toContain('href="https://band.de/tour"');
    expect(out.note_html).not.toMatch(/script|onclick|erfunden/);
  });
});

test("Social-Texte: Absätze bleiben, Adressen und Genderzeichen nicht", () => {
  expect(cleanSocial("Für alle Musiker:innen\n\n\n\nInfos: https://x.de/a\n#tour")).toBe("Für alle Musiker\n\nInfos:\n#tour");
  const task = socialTask(ArticleSchema.parse({ relevant: true, reason: "", title: "T", content_html: "<p>A</p><p>B</p>" }));
  expect(task.user).toContain("A\nB");
  expect(() => task.parse({ instagram: "", facebook: "x".repeat(30) })).toThrow();
});

describe("Vorschläge nach Erfolg", () => {
  const stat = (title: string, realViews: number | null, clicks = 0): PostStat =>
    ({ title, link: title, publishedAt: "", views: null, realViews, duration: null, search: { clicks, impressions: 0, position: 1 }, queries: [] });
  const posts = [...Array(4).fill(stat("Festival Line-up", 100)), ...Array(4).fill(stat("Neues Album", 10))] as PostStat[];
  const at = new Date("2026-12-19T12:00:00Z");
  const m = (subject: string, date = at.toISOString()) => ({ subject, date });

  test("gut laufendes Thema zuerst, mit Begründung", () => {
    const rank = createRanker(posts, [])!;
    expect(rank(m("Neues Festival"), at).score).toBeGreaterThan(rank(m("Neues Album von X"), at).score);
    expect(rank(m("Neues Festival"), at).reason).toContain("„Festivals“");
    expect(rank(m("Neues Album von X"), at).reason).toBe("");
  });
  test("Schlagwort nur als ganzes Wort, ältere Mails verlieren", () => {
    const rank = createRanker(posts, [{ name: "Ärzte", posts: 5, clicks: 0, realViews: 300 }])!;
    expect(rank(m("Die Ärzte melden sich"), at).score).toBeGreaterThan(rank(m("Zahnärzte melden sich"), at).score);
    expect(rank(m("Neues Festival", "2026-12-09T12:00:00Z"), at).score).toBeLessThan(rank(m("Neues Festival"), at).score);
  });
  test("ohne Analytics zählen Klicks; zu wenige oder leere Daten ergeben keine Bewertung", () => {
    const clicks = [...Array(3).fill(stat("Festival", null, 9)), ...Array(3).fill(stat("Album", null, 1))] as PostStat[];
    const rank = createRanker(clicks, [])!;
    expect(rank(m("Festival"), at).score).toBeGreaterThan(rank(m("Album"), at).score);
    expect(createRanker(posts.slice(0, 4), [])).toBeNull();
    expect(createRanker(Array(6).fill(stat("x", 0)) as PostStat[], [])).toBeNull();
  });
});

test("WordPress: Links im neuen Beitrag, unveränderter Inhalt beim Aktualisieren, verständlicher Rechte-Fehler", async () => {
  const calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      const url = new URL(req.url);
      calls.push({ method: req.method, path: url.pathname, body: req.method === "POST" ? ((await req.json()) as Record<string, unknown>) : null });
      if (url.pathname.endsWith("/categories")) return Response.json([{ id: 5, name: "News", slug: "news", parent: 0, count: 1 }]);
      if (url.pathname.endsWith("/posts/7")) return Response.json({ id: 7, link: "l", title: { raw: "T &#8211; x" }, content: { raw: "<!-- wp:x -->a" }, modified_gmt: "m" });
      if (url.pathname.endsWith("/posts/8")) return Response.json({ code: "rest_forbidden_context" }, { status: 403 });
      return Response.json({ id: 9, link: "neu" });
    },
  });
  try {
    const site = `http://localhost:${server.port}`;
    const wp = new WordPress({ url: site, user: "u", appPassword: "p", status: "draft", categories: ["News"], categorySlugs: { News: "news" }, seoPlugin: "none", featuredImage: false }, { timezone: "Europe/Berlin" });
    await wp.createPost(ArticleSchema.parse({
      relevant: true, reason: "", title: "T", category: "News", content_html: "<p>A</p>", social: { instagram: "geheim", facebook: "geheim" },
      internal_links: [{ url: `${site}/alt/`, title: "Alt" }, { url: "https://fremd.de/", title: "Fremd" }],
    }));
    const created = calls.find((c) => c.method === "POST")!.body!;
    expect(created.content).toContain("Mehr zum Thema");
    expect(JSON.stringify(created)).not.toMatch(/fremd|geheim/);

    expect(await wp.editablePost(7)).toEqual({ id: 7, link: "l", title: "T – x", content: "<!-- wp:x -->a", modified: "m" });
    await wp.updateContent(7, "neu");
    expect(calls.at(-1)).toMatchObject({ method: "POST", body: { content: "neu" } });
    expect(wp.editablePost(8)).rejects.toThrow("Redakteur");
  } finally {
    await server.stop(true);
  }
});
