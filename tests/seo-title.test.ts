import { describe, expect, test } from "bun:test";
import type { Config } from "../server/config.ts";
import { Store } from "../server/db.ts";
import { Pipeline, type Deps } from "../server/pipeline.ts";
import { seoTask } from "../server/seo-title.ts";
import { WordPress } from "../server/wordpress.ts";
import { unknownFacts, type SeoPost } from "../shared/seo.ts";

const post: SeoPost = { id: 7, title: "Band X auf Tour", link: "https://blog.de/news/band-x/", seo_title: "Alt", meta_description: "Alte Beschreibung", shown: "Alt - Blog", text: "Am 14. März 2027 in Köln." };
const answer = { titles: ["Band X Tour 2027: alle Termine"], meta_description: "Neu" };

test("Vorschläge: zu lange, doppelte und der bisherige Titel fallen weg; bleibt keiner, ist die Antwort ungültig", () => {
  const { parse, user } = seoTask(post, ["band x tour"]);
  expect(user).toContain("band x tour");
  expect(parse({ titles: ["**Band X**", "Band X", "x".repeat(71), "Alt - Blog"], meta_description: "y ".repeat(200) })).toMatchObject({ titles: ["Band X"] });
  expect(() => parse({ titles: ["x".repeat(71)], meta_description: "" })).toThrow();
});

test("erfundene Termine und Zahlen fallen auf, andere Schreibweisen nicht", () => {
  expect(unknownFacts("14.03.2027: Band X in Köln", post.text)).toEqual([]);
  expect(unknownFacts("15.03.2027: 20 Termine", post.text)).toEqual(["15.03.2027", "20"]);
  expect(unknownFacts("Tour 2028 ab 14.03.2028", post.text)).toEqual(["2028"]);
});

describe("Freigabe", () => {
  const setup = () => {
    let current = { ...post };
    const written: unknown[] = [];
    const store = new Store(":memory:");
    const deps = {
      store,
      rewriter: { compose: async (task: { parse: (raw: unknown) => unknown }) => task.parse(answer) },
      wordpress: {
        seoPost: async () => current,
        updateSeo: async (id: number, fields: unknown) => {
          written.push(fields);
          return { id, link: post.link };
        },
      },
    } as unknown as Deps;
    return { p: new Pipeline({ limits: {}, wp: {} } as unknown as Config, deps), written, store, change: (next: Partial<SeoPost>) => (current = { ...current, ...next }) };
  };
  const previous = { seo_title: "Alt", meta_description: "Alte Beschreibung" };

  test("der Vorschlag ändert nichts, erst die Freigabe; der alte Titel steht im Verlauf", async () => {
    const { p, written, store } = setup();
    expect(await p.seoProposal(post.link, ["band x"])).toMatchObject({ titles: answer.titles, post: { id: 7 } });
    expect(written).toEqual([]);
    await p.publishSeo({ link: post.link, seo_title: "Neu", meta_description: "Text", previous });
    expect(written).toEqual([{ seo_title: "Neu", meta_description: "Text" }]);
    expect(store.recentLog()[0]).toMatchObject({ kind: "updated", detail: "SEO-Titel: „Neu“ (vorher: „Alt - Blog“)" });
  });
  test("inzwischen geändert, unverändert, leer oder zu lang: nichts wird geschrieben", async () => {
    const { p, written, change } = setup();
    const edit = { link: post.link, seo_title: "Neu", meta_description: "", previous };
    await expect(p.publishSeo({ ...edit, ...previous })).rejects.toThrow("unverändert");
    await expect(p.publishSeo({ ...edit, seo_title: " " })).rejects.toThrow();
    await expect(p.publishSeo({ ...edit, seo_title: "x".repeat(71) })).rejects.toThrow("höchstens 70");
    change({ seo_title: "von Hand" });
    await expect(p.publishSeo(edit)).rejects.toThrow("inzwischen in WordPress geändert");
    expect(written).toEqual([]);
  });
});

test("WordPress: Beitrag über die Adresse, nur SEO-Felder schreiben, bei veralteter Yoast-Ausgabe zweimal", async () => {
  const bodies: unknown[] = [];
  let meta: Record<string, string> | undefined = { _yoast_wpseo_title: "", _yoast_wpseo_metadesc: "B" };
  const server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      const raw = (link: string, title: string) => ({ id: 7, link, title: { raw: "T" }, content: { raw: "<p>Text</p>" }, meta, yoast_head_json: { title } });
      if (req.method === "POST") {
        bodies.push(await req.json());
        return Response.json(raw("l", bodies.length === 1 ? "alt" : "Neu"));
      }
      return Response.json([raw("https://blog.de/reviews/band-x/", "falsch"), raw("https://blog.de/news/band-x/", "T &amp; Blog")]);
    },
  });
  try {
    const cfg = { url: `http://localhost:${server.port}`, user: "u", appPassword: "p", seoPlugin: "yoast" as string };
    const wp = new WordPress(cfg as unknown as Config["wp"], { timezone: "Europe/Berlin" });
    expect(await wp.seoPost("https://blog.de/news/band-x/")).toMatchObject({ id: 7, seo_title: "", meta_description: "B", shown: "T & Blog", text: "Text" });
    await wp.updateSeo(7, { seo_title: "Neu", meta_description: "D" });
    expect(bodies).toEqual(Array(2).fill({ meta: { _yoast_wpseo_title: "Neu", _yoast_wpseo_metadesc: "D" } }));
    await expect(wp.seoPost("https://blog.de/")).rejects.toThrow("Startseite");
    await expect(wp.seoPost("https://blog.de/events/band-x/")).rejects.toThrow("kein Beitrag");
    meta = {};
    await expect(wp.seoPost("https://blog.de/news/band-x/")).rejects.toThrow("pressbot-seo-meta.php");
    cfg.seoPlugin = "none";
    await expect(wp.seoPost("https://blog.de/news/band-x/")).rejects.toThrow("Yoast oder Rank Math");
  } finally {
    await server.stop(true);
  }
});
