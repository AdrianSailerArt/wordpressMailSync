import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Config } from "../server/config.ts";
import { Store } from "../server/db.ts";
import { DONE_FLAG, SKIPPED_FLAG, type PressMail } from "../server/mail.ts";
import { Pipeline } from "../server/pipeline.ts";
import { ArticleSchema } from "../server/rewrite.ts";
import type { PostImage } from "../server/wordpress.ts";

const cfg = {
  wp: { categories: ["News"], featuredImage: true },
  limits: { perRun: 1 },
} as unknown as Config;

const mail = (uid: number, subject: string, body = "…"): PressMail =>
  ({ uid, messageId: `<${uid}@test>`, subject, sender: "x", date: "", body, images: [] });

const MAILS = [
  mail(1, "Ihre Rechnung", "Betrag fällig"),
  mail(2, "Newsletter Tour", "Nichts Konkretes"),
  mail(3, "Band X – Tour 2027"),
  mail(4, "Band Y – neues Album"),
];

let marks: [number, string][];
let deletes: number[];
/** UIDs, die im Postfach nicht mehr zu finden sind */
let missing: number[];
let created: string[];
let uploaded: { featured?: string; inline: string[] }[];
let positions: number[][];
let notified: string[];
let messages: { title: string; url: string }[];
let notifyFails: boolean;
let mailboxError: string | undefined;
let postedVideos: string[][];
let today: number;
let rewrites: number;

function pipeline() {
  marks = [];
  deletes = [];
  missing = [];
  created = [];
  uploaded = [];
  positions = [];
  notified = [];
  messages = [];
  notifyFails = false;
  mailboxError = undefined;
  postedVideos = [];
  rewrites = 0;
  return new Pipeline(cfg, {
    mailbox: {
      // wie DomainFactory: Server speichert keine Markierungen, nur die lokale Datenbank filtert
      candidates: async (done = new Set()) => MAILS.filter((m) => !done.has(m.messageId)),
      get: async (uid) => MAILS.find((m) => m.uid === uid) ?? null,
      mark: async (uid, flag) => void marks.push([uid, flag]),
      status: () => [{ nr: 1, name: "Redaktion", folder: "INBOX", error: mailboxError }],
      delete: async (uid) => !missing.includes(uid) && !!deletes.push(uid),
    },
    wordpress: {
      postsToday: async () => today,
      slugExists: async () => false,
      createPost: async (a, featured, inline = [], videos = []) => {
        created.push(a.slug);
        const name = (i: PostImage) => ("mediaId" in i ? `wp:${i.mediaId}` : i.filename);
        uploaded.push({ featured: featured && name(featured), inline: inline.map((i) => name(i.image)) });
        positions.push(inline.map((i) => i.after));
        postedVideos.push(videos.map((v) => v.video.id));
        return { id: 1, link: "https://wp/x" };
      },
    },
    // Mail 4 hat zwei Bilder, das größte steht vorn
    images: {
      collect: async (m) => ({
        images: m.uid === 4
          ? [{ id: "aaaaaaaaaaaa", filename: "gross.jpg" }, { id: "bbbbbbbbbbbb", filename: "klein.jpg" }]
            .map((i) => ({ ...i, origin: "verlinkt" as const, contentType: "image/jpeg", width: 1600, height: 900, bytes: 1 }))
          : [],
        downloadLinks: [],
        videos: m.uid === 4
          ? ["aaaaaaaaaaa", "bbbbbbbbbbb"].map((id) => ({ id, title: `Video ${id[0]}`, channel: "Band", url: `https://www.youtube.com/watch?v=${id}` }))
          : [],
      }),
      videoThumbnail: async (v) => ({ filename: `youtube-${v.id}.jpg`, contentType: "image/jpeg", data: Buffer.from("x") }),
      read: async (_m, id) => ({
        id, origin: "verlinkt", filename: id === "aaaaaaaaaaaa" ? "gross.jpg" : "klein.jpg",
        contentType: "image/jpeg", width: 1600, height: 900, bytes: 1, data: Buffer.from("x"),
      }),
    },
    notifier: {
      notify: async (n) => {
        notified.push(n.body);
        messages.push({ title: n.title, url: n.url });
        if (notifyFails) throw new Error("Push-Dienst nicht erreichbar");
      },
    },
    rewriter: {
      rewrite: async (m) => {
        rewrites++;
        return m.subject.includes("Newsletter")
          ? ArticleSchema.parse({ relevant: false, reason: "kein Inhalt" })
          : ArticleSchema.parse({
              relevant: true, reason: "", title: m.subject, slug: `post-${m.uid}`, category: "News",
              ...(m.subject.includes("Gaming") && { music: false, music_note: "Videospiel" }),
            });
      },
    },
    store: new Store(":memory:"),
  });
}

beforeEach(() => {
  today = 0;
});

test("Lauf veröffentlicht nie – er zeigt nur Entwürfe und markiert nichts", async () => {
  const result = await pipeline().run();
  expect(result.previews.map((a) => a.slug)).toEqual(["post-3"]);
  expect(result.skipped).toBe(2);
  expect(result.message).toContain("nur, was du freigibst");
  expect(created).toEqual([]);
  expect(marks).toEqual([]);
});

test("Vorschau wird zwischengespeichert, bearbeiteter Entwurf wird veröffentlicht", async () => {
  const p = pipeline();
  const draft = await p.preview(4);
  await p.preview(4);
  expect(rewrites).toBe(1);

  p.saveDraft(4, { ...draft, title: "Eigener Titel", slug: "eigener-titel" });
  await p.publish(4);
  expect(rewrites).toBe(1);
  expect(created).toEqual(["eigener-titel"]);
  expect(marks).toEqual([[4, DONE_FLAG]]);
});

test("Freigabe geht immer – es gibt kein Tageslimit, das bremst", async () => {
  today = 30;
  const p = pipeline();
  await p.publish(3);
  await p.publish(4);
  expect(created).toEqual(["post-3", "post-4"]);
});

test("ohne IMAP-Markierungen: freigegebene Mails kommen nicht wieder", async () => {
  const p = pipeline();
  await p.publish(3);
  await p.publish(4);
  expect(created).toEqual(["post-3", "post-4"]);
  expect((await p.run()).previews).toHaveLength(0);
  expect(await p.listMails()).toHaveLength(2);
  expect((await p.listMails()).map((m) => m.uid)).not.toContain(3);
});

test("Thumbnail: automatisch das größte Bild, sonst die Auswahl aus dem Entwurf", async () => {
  const p = pipeline();
  await p.publish(4);
  expect(uploaded[0]).toEqual({ featured: "gross.jpg", inline: [] });
});

test("Thumbnail und Bilder im Text gemäß Auswahl", async () => {
  const p = pipeline();
  const draft = await p.preview(4);
  p.saveDraft(4, { ...draft, featured_image: "bbbbbbbbbbbb", inline_images: ["aaaaaaaaaaaa"] });
  await p.publish(4);
  expect(uploaded[0]).toEqual({ featured: "klein.jpg", inline: ["gross.jpg"] });
});

test("Bilder aus der Mediathek werden verknüpft statt hochgeladen", async () => {
  const p = pipeline();
  const draft = await p.preview(4);
  p.saveDraft(4, { ...draft, featured_image: "wp:42", inline_images: ["wp:7", "aaaaaaaaaaaa"] });
  await p.publish(4);
  expect(uploaded[0]).toEqual({ featured: "wp:42", inline: ["wp:7", "gross.jpg"] });
});

test("Bilder im Text an verschiedenen Stellen", async () => {
  const p = pipeline();
  const draft = await p.preview(4);
  p.saveDraft(4, { ...draft, inline_images: ["aaaaaaaaaaaa", "wp:7"], inline_positions: { "wp:7": 3 } });
  await p.publish(4);
  expect(uploaded[0]!.inline).toEqual(["gross.jpg", "wp:7"]);
  // ohne Angabe nach dem ersten Absatz
  expect(positions[0]).toEqual([1, 3]);
});

test("„Kein Beitragsbild“ wird respektiert", async () => {
  const p = pipeline();
  const draft = await p.preview(4);
  p.saveDraft(4, { ...draft, featured_image: "none" });
  await p.publish(4);
  expect(uploaded[0]).toEqual({ featured: undefined, inline: [] });
});

test("Vorschlag: erzeugt Entwurf, benachrichtigt, veröffentlicht nichts", async () => {
  const p = pipeline();
  const result = await p.suggest();
  // Mail 1 fällt durch den Vorfilter, Mail 2 ist laut Modell nicht relevant → Mail 3 wird vorgeschlagen
  expect(result.suggested?.uid).toBe(3);
  expect(notified).toEqual(["Band X – Tour 2027"]);
  expect(created).toEqual([]);
  expect(marks).toEqual([[2, SKIPPED_FLAG]]);

  // zweiter Lauf schlägt die nächste Mail vor, nicht dieselbe noch einmal
  expect((await p.suggest()).suggested?.uid).toBe(4);
});

test("Videos: automatisch das erste, sonst Auswahl oder keins", async () => {
  let p = pipeline();
  await p.publish(4);
  expect(postedVideos).toEqual([["aaaaaaaaaaa"]]);

  p = pipeline();
  let draft = await p.preview(4);
  p.saveDraft(4, { ...draft, videos: ["bbbbbbbbbbb", "aaaaaaaaaaa"] });
  await p.publish(4);
  expect(postedVideos).toEqual([["bbbbbbbbbbb", "aaaaaaaaaaa"]]);

  p = pipeline();
  draft = await p.preview(4);
  p.saveDraft(4, { ...draft, videos: [] });
  await p.publish(4);
  expect(postedVideos).toEqual([[]]);
});


describe("News ohne Musikbezug", () => {
  const gamingMail = mail(5, "Gaming: Nebelwacht erscheint", "Release am 3. Dezember");
  beforeEach(() => void MAILS.push(gamingMail));
  afterEach(() => void MAILS.splice(MAILS.indexOf(gamingMail), 1));

  test("darf nach Freigabe veröffentlicht werden – der Verlauf vermerkt es", async () => {
    const p = pipeline();
    await p.publish(5);
    expect(created).toEqual(["post-5"]);
    expect(p["deps"].store.recentLog().some((l) => l.detail.includes("ohne Musikbezug"))).toBe(true);
  });

  test("Postfach kennzeichnet den Entwurf, Vorschläge schicken ihn nicht per Benachrichtigung", async () => {
    const p = pipeline();
    // dreimal vorschlagen: jede offene Mail kommt einmal dran
    for (let i = 0; i < 3; i++) await p.suggest();
    expect(notified).toEqual(["Band X – Tour 2027", "Band Y – neues Album"]);
    expect(notified).not.toContain("Gaming: Nebelwacht erscheint");
    // nicht übersprungen – bleibt mit Entwurf und Kennzeichen im Postfach
    expect(marks.some(([uid]) => uid === 5)).toBe(false);
    const list = await p.listMails();
    expect(list.find((m) => m.uid === 5)).toMatchObject({ hasDraft: true, noMusic: true });
    expect(list.find((m) => m.uid === 3)?.noMusic).toBe(false);
  });
});

test("eigenes Beitragsbild: landet im Entwurf und wird beim Veröffentlichen hochgeladen", async () => {
  const p = pipeline();
  const added: { id: string; filename: string; data: Buffer }[] = [];
  const deps = p["deps"];
  const collect = deps.images.collect;
  const read = deps.images.read;
  deps.images.add = async (_m, file) => {
    const image = { id: "cccccccccccc", origin: "eigenes" as const, filename: file.filename, contentType: file.contentType, width: 800, height: 600, bytes: file.data.length };
    added.push({ id: image.id, filename: file.filename, data: file.data });
    return { images: { images: [image], downloadLinks: [], videos: [] }, image };
  };
  deps.images.read = async (m, id) => {
    const own = added.find((a) => a.id === id);
    return own ? { id, origin: "eigenes", filename: own.filename, contentType: "image/png", width: 800, height: 600, bytes: own.data.length, data: own.data } : read(m, id);
  };
  deps.images.collect = collect;

  await p.preview(4);
  const { article } = await p.addImage(4, { filename: "eigen.png", contentType: "image/png", data: Buffer.from("x") });
  expect(article?.featured_image).toBe("cccccccccccc");
  await p.publish(4);
  expect(uploaded.at(-1)?.featured).toBe("eigen.png");
});

describe("Mail löschen", () => {
  test("aus der Liste: in den Papierkorb, Entwurf weg, taucht nicht wieder auf", async () => {
    const p = pipeline();
    await p.preview(3);
    await p.deleteMail(3);
    expect(deletes).toEqual([3]);
    const list = await p.listMails();
    expect(list.some((m) => m.uid === 3)).toBe(false);
    expect(created).toEqual([]);
  });

  test("nach dem Veröffentlichen: geht auch, wenn die Mail schon verschoben ist", async () => {
    const p = pipeline();
    await p.publish(4);
    expect(deletes).toEqual([]);
    const index = MAILS.findIndex((m) => m.uid === 4);
    const [moved] = MAILS.splice(index, 1);
    try {
      await p.deleteMail(4);
      expect(deletes).toEqual([4]);
    } finally {
      MAILS.splice(index, 0, moved!);
    }
  });

  test("nicht gefunden: Fehler, die Mail bleibt in der Liste", async () => {
    const p = pipeline();
    missing = [3];
    await expect(p.deleteMail(3)).rejects.toThrow("nicht mehr gefunden");
    expect((await p.listMails()).some((m) => m.uid === 3)).toBe(true);
  });

  test("löscht alle Exemplare, die Hauptmail zuletzt", async () => {
    const body = "Die Band Z veröffentlicht im März ihr neues Album und geht danach auf große Tour durch Deutschland, Österreich und die Schweiz.";
    MAILS.push(mail(50, "Band Z – Album und Tour", body), mail(51, "Band Z – Album und Tour", body));
    try {
      const p = pipeline();
      const main = (await p.listMails()).find((m) => m.subject.startsWith("Band Z"))!;
      expect(main.duplicates).toHaveLength(1);
      await p.deleteMail(main.uid);
      expect(deletes).toEqual([main.duplicates[0]!.uid, main.uid]);
    } finally {
      MAILS.splice(-2);
    }
  });
});

describe("Mitteilungen", () => {
  test("Entwurf fertig: nur wenn wirklich neu geschrieben wurde", async () => {
    const p = pipeline();
    await p.preview(4);
    await p.preview(4);
    expect(messages).toEqual([{ title: "Entwurf fertig", url: "/?mail=4" }]);
    await p.preview(4, true);
    expect(messages).toHaveLength(2);
  });

  test("nicht relevante Mail: keine Mitteilung", async () => {
    const p = pipeline();
    await p.preview(2);
    expect(messages).toEqual([]);
  });

  test("veröffentlicht: verlinkt den Beitrag", async () => {
    const p = pipeline();
    await p.publish(3);
    expect(messages).toEqual([{ title: "Beitrag veröffentlicht", url: "https://wp/x" }]);
    expect(notified).toEqual(["Band X – Tour 2027"]);
  });

  test("gescheiterte Mitteilung hält das Veröffentlichen nicht auf", async () => {
    const p = pipeline();
    notifyFails = true;
    expect((await p.publish(3)).link).toBe("https://wp/x");
  });

  test("Postfach nicht erreichbar: einmal melden, nach der Behebung wieder", async () => {
    const p = pipeline();
    mailboxError = "Anmeldung abgelehnt";
    await p.listMails();
    await p.listMails();
    expect(messages).toEqual([{ title: "Postfach nicht erreichbar", url: "/#einstellungen" }]);
    mailboxError = undefined;
    await p.listMails();
    mailboxError = "Zeitüberschreitung";
    await p.listMails();
    expect(messages).toHaveLength(2);
  });
});

describe("Beitrag aktualisieren und Reihenfolge der Vorschläge", () => {
  /** Pipeline mit einem veröffentlichten Beitrag, einer Modellantwort und der Statistik als Attrappe */
  const setup = () => {
    const p = pipeline();
    const deps = (p as unknown as { deps: import("../server/pipeline.ts").Deps }).deps;
    const post = { id: 7, title: "Band X", link: "https://wp/band-x", content: "<p>14.03. Köln</p>", modified: "a" };
    const written: string[] = [];
    deps.wordpress.editablePost = async () => ({ ...post });
    deps.wordpress.updateContent = async (id, content) => {
      written.push(content);
      return { id, link: post.link };
    };
    deps.rewriter.compose = async (task) => task.parse(task.name === "update"
      ? { reason: "verlegt", note_html: "<p>Köln ist verlegt.</p>", replacements: [{ old: "14.03. Köln", new: "22.03. Köln" }] }
      : { instagram: "Text für Instagram mit Inhalt", facebook: "Text für Facebook mit Inhalt" });
    return { p, post, written, store: deps.store };
  };

  test("erst die Freigabe ändert den Beitrag, danach ist die Mail erledigt", async () => {
    const { p, written, store } = setup();
    const view = await p.createPostUpdate(3, 7);
    expect(view.result).toContain("<p>22.03. Köln</p>");
    expect(written).toEqual([]);
    expect(marks).toEqual([]);
    await p.savePostUpdate(3, { note_html: "", replacements: view.replacements });
    await p.publishPostUpdate(3);
    expect(written).toEqual(["<p>22.03. Köln</p>"]);
    expect(created).toEqual([]);
    expect(marks).toEqual([[3, DONE_FLAG]]);
    expect(store.getPostUpdate(3)).toBeNull();
    expect(store.recentLog()[0]).toMatchObject({ kind: "updated", link: "https://wp/band-x" });
  });

  test("in WordPress geänderter Beitrag und wirkungslose Aktualisierung werden nicht überschrieben", async () => {
    const { p, post, written } = setup();
    await p.createPostUpdate(3, 7);
    post.content = "<p>von Hand geändert</p>";
    expect(p.publishPostUpdate(3)).rejects.toThrow("inzwischen in WordPress geändert");
    await p.savePostUpdate(3, { note_html: "", replacements: [] });
    expect(p.publishPostUpdate(3)).rejects.toThrow("ändert nichts");
    expect(written).toEqual([]);
    expect(marks).toEqual([]);
  });

  test("Social-Texte stehen im Entwurf", async () => {
    const { p, store } = setup();
    expect(p.social(3)).rejects.toThrow("noch keinen Entwurf");
    await p.preview(3);
    await p.social(3);
    expect(store.getDraft(3)?.social?.facebook).toContain("Facebook");
  });

  test("Vorschlag nach Erfolg, jeder dritte nach Eingang; ohne Statistik nach Eingang", async () => {
    const ranked = async (count: string, ranker: Parameters<Pipeline["useRanker"]>[0]) => {
      const { p, store } = setup();
      store.setSetting("suggest_count", count);
      cfg.limits.rankSuggestions = true;
      p.useRanker(ranker);
      return (await p.suggest()).suggested?.uid;
    };
    const albums = async () => (m: { subject: string }) => ({ score: m.subject.includes("Album") ? 2 : 1, reason: "" });
    try {
      expect(await ranked("0", albums)).toBe(4);
      expect(await ranked("2", albums)).toBe(3);
      expect(await ranked("0", async () => null)).toBe(3);
      expect(await ranked("0", async () => { throw new Error("offline"); })).toBe(3);
    } finally {
      cfg.limits.rankSuggestions = false;
    }
  });
});
