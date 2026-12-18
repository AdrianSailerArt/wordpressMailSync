/** Demo-Modus (DEMO=1): Beispiel-Mails und ein simuliertes WordPress, kein Netzwerkzugriff. */

import { createHash } from "node:crypto";
import type { Store } from "./db.ts";
import type { ImageInfo } from "./images.ts";
import type { LlmEvents, LlmTrace } from "./llm-events.ts";
import { mailId, type PressMail } from "./mail.ts";
import type { Deps } from "./pipeline.ts";
import { cleanArticle, type Article } from "./rewrite.ts";
import { mediaTerms, rankMedia, type WpMedia } from "./wordpress.ts";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

const MAILS: PressMail[] = [
  {
    uid: 101, messageId: "<demo-101@example>", account: "redaktion@example.com", subject: "PRESSEINFO: Nordlicht Kollektiv – „Weite“ Tour 2027", sender: "Lena Krause <presse@sternklang-promo.de>", date: hoursAgo(2), images: [],
    body: "Das Berliner Indie-Quintett Nordlicht Kollektiv geht im Frühjahr 2027 mit seinem dritten Album „Weite“ auf Tour.\n\n12.03.2027 Hamburg – Uebel & Gefährlich\n14.03.2027 Köln – Gloria\n15.03.2027 München – Technikum\n18.03.2027 Wien – Flex\n\nTickets ab 32 € gibt es ab Freitag, 10 Uhr, unter https://tickets.example.com/nordlicht.\n\nFoto: Jana Weiss",
    to: "redaktion@example.com",
    attachments: [{ filename: "Nordlicht_Pressefoto.jpg", contentType: "image/jpeg", size: 2_480_000 }],
    html: `<table width="600" align="center" style="font-family:Georgia,serif"><tr><td style="background:#1e293b;color:#fff;padding:24px;font-size:22px">STERNKLANG PROMOTION</td></tr>
<tr><td style="padding:24px"><h2 style="margin-top:0">Nordlicht Kollektiv – „Weite“ Tour 2027</h2>
<p>Das Berliner Indie-Quintett <b>Nordlicht Kollektiv</b> geht im Frühjahr 2027 mit seinem dritten Album „Weite“ auf Tour.</p>
<table cellpadding="4"><tr><td>12.03.2027</td><td>Hamburg</td><td>Uebel &amp; Gefährlich</td></tr><tr><td>14.03.2027</td><td>Köln</td><td>Gloria</td></tr><tr><td>15.03.2027</td><td>München</td><td>Technikum</td></tr><tr><td>18.03.2027</td><td>Wien</td><td>Flex</td></tr></table>
<p>Tickets ab 32 € gibt es ab Freitag, 10 Uhr, unter <a href="https://tickets.example.com/nordlicht">tickets.example.com</a>.</p>
<p><a href="https://wetransfer.com/downloads/abc">Pressefotos herunterladen</a> · <a href="https://example.com/unsubscribe">Abmelden</a></p>
<p style="color:#64748b;font-size:12px">Foto: Jana Weiss</p><script>alert(1)</script></td></tr></table>`,
  },
  {
    // dieselbe Pressemitteilung, von der Agentur nochmal an das zweite Postfach geschickt
    uid: mailId(1, 57), messageId: "<demo-57@example>", account: "presse@example.com", subject: "Nordlicht Kollektiv – „Weite“ Tour 2027", sender: "Sternklang Promotion <newsletter@sternklang-promo.de>", date: hoursAgo(1), images: [],
    body: "Hallo Redaktion,\n\nDas Berliner Indie-Quintett Nordlicht Kollektiv geht im Frühjahr 2027 mit seinem dritten Album „Weite“ auf Tour.\n\n12.03.2027 Hamburg – Uebel & Gefährlich\n14.03.2027 Köln – Gloria\n15.03.2027 München – Technikum\n18.03.2027 Wien – Flex\n\nTickets ab 32 € gibt es ab Freitag, 10 Uhr, unter https://t.sternklang.example/c/88213.\n\nFoto: Jana Weiss\n\nViele Grüße, Lena",
  },
  {
    uid: 102, messageId: "<demo-102@example>", account: "redaktion@example.com", subject: "Neue Single: Mira Sol – „Glas“ (VÖ 14.11.)", sender: "Label Kontor <promo@labelkontor.example>", date: hoursAgo(20), images: [],
    body: "Mira Sol veröffentlicht am 14. November ihre neue Single „Glas“, die erste Auskopplung aus dem kommenden Album. Das Video feiert am selben Tag Premiere auf YouTube.",
  },
  {
    uid: 104, messageId: "<demo-104@example>", account: "redaktion@example.com", subject: "PRESSEINFO: „Nebelwacht“ erscheint am 3. Dezember für PC und Konsole", sender: "Pixelhain Studios <press@pixelhain.example>", date: hoursAgo(26), images: [],
    body: "Das Freiburger Indie-Studio Pixelhain veröffentlicht sein Erkundungsspiel „Nebelwacht“ am 3. Dezember für PC, PlayStation 5 und Xbox Series X|S. Eine spielbare Demo steht ab sofort auf Steam bereit.",
  },
  {
    uid: 103, messageId: "<demo-103@example>", account: "presse@example.com", subject: "Ihre Rechnung Nr. 2026-1188", sender: "Hosting GmbH <billing@hosting.example>", date: hoursAgo(30), images: [],
    body: "Sehr geehrter Kunde, anbei Ihre Rechnung für November.",
  },
];

function fakeArticle(mail: PressMail): Article {
  if (mail.uid === 104) {
    return {
      ...cleanArticle({
        relevant: true, reason: "Demo", featured_image: "", inline_images: [], inline_positions: {}, wp_categories: [], seo_title: "", generated_by: "demo",
        title: "Nebelwacht: Freiburger Indie-Spiel erscheint am 3. Dezember", slug: "nebelwacht-release-3-dezember",
        focus_keyword: "Nebelwacht Release", meta_description: "Das Freiburger Studio Pixelhain bringt „Nebelwacht“ am 3. Dezember auf PC und Konsole – die Demo gibt es schon jetzt auf Steam.",
        excerpt: "Ein Erkundungsspiel aus Freiburg: „Nebelwacht“ erscheint am 3. Dezember.",
        content_html: "<p>Das Freiburger Indie-Studio <strong>Pixelhain</strong> veröffentlicht „Nebelwacht“ am <strong>3. Dezember</strong> für PC, PlayStation 5 und Xbox Series X|S.</p><h2>Demo schon jetzt spielbar</h2><p>Wer nicht warten will, kann eine Demo bereits auf Steam ausprobieren.</p>",
        category: "News", tags: ["Nebelwacht", "Pixelhain", "Gaming", "Freiburg"], image_credit: "", music: true, music_note: "",
      }, ["News", "Events"]),
      music: false,
      music_note: "Videospiel-Release ohne Musikbezug",
    };
  }
  const tour = mail.uid === 101;
  return cleanArticle({
    relevant: true,
    reason: "Demo",
    featured_image: "",
    inline_images: [],
    inline_positions: {},
    wp_categories: [],
    seo_title: "",
    generated_by: "demo",
    title: tour ? "Nordlicht Kollektiv: „Weite“ Tour 2027 – alle Termine" : "Mira Sol: Neue Single „Glas“ erscheint am 14.11.",
    slug: tour ? "nordlicht-kollektiv-weite-tour-2027" : "mira-sol-single-glas",
    focus_keyword: tour ? "Nordlicht Kollektiv Tour 2027" : "Mira Sol Glas",
    meta_description: tour
      ? "Nordlicht Kollektiv kommt 2027 mit „Weite“ auf Tour: alle Termine in Hamburg, Köln, München und Wien – jetzt Tickets sichern!"
      : "Mira Sol meldet sich mit „Glas“ zurück: Die neue Single samt Video erscheint am 14. November. Alle Infos zum kommenden Album.",
    excerpt: tour ? "Vier Städte, ein neues Album: Nordlicht Kollektiv gehen im März 2027 auf Tour." : "Mira Sol kündigt mit „Glas“ ihr neues Album an.",
    content_html: tour
      ? `<p>Die Berliner Indie-Band <strong>Nordlicht Kollektiv</strong> bringt ihr drittes Album „Weite“ im März 2027 auf die Bühne. Die <strong>Nordlicht Kollektiv Tour 2027</strong> führt durch vier Städte.</p>
<h2>Nordlicht Kollektiv Tour 2027: Alle Termine</h2>
<ul><li>12.03.2027 – Hamburg – Uebel &amp; Gefährlich</li><li>14.03.2027 – Köln – Gloria</li><li>15.03.2027 – München – Technikum</li><li>18.03.2027 – Wien – Flex</li></ul>
<h2>Tickets</h2><p>Tickets ab 32 € gibt es ab Freitag um 10 Uhr <a href="https://tickets.example.com/nordlicht">im Vorverkauf</a>.</p>`
      : `<p><strong>Mira Sol</strong> veröffentlicht am 14. November die Single „Glas“ – der erste Vorbote ihres neuen Albums.</p><h2>Video-Premiere am Releasetag</h2><p>Das Musikvideo zu „Glas“ erscheint am selben Tag auf YouTube.</p>`,
    category: "News",
    tags: tour ? ["Nordlicht Kollektiv", "Indie", "Tour 2027", "Hamburg", "Wien"] : ["Mira Sol", "Single", "Pop"],
    image_credit: tour ? "Jana Weiss" : "",
    music: true,
    music_note: "",
  }, ["News", "Events"]);
}

/** Demo-„Modell“: gibt die vorbereitete Antwort stückweise aus, damit die Live-Ansicht etwas zeigt. */
async function streamDemo(events: LlmEvents | undefined, onTrace: (t: LlmTrace) => void, mail: PressMail, article: Article) {
  const model = "demo";
  const check = JSON.stringify({ artist: article.relevant ? article.title.split(":")[0] : "", music_news: article.relevant, reason: article.reason });
  const write = JSON.stringify(Object.fromEntries(Object.entries(article).filter(([k]) => !["featured_image", "inline_images", "inline_positions", "generated_by"].includes(k))), null, 2);
  for (const [stage, raw] of [["check", check], ["write", write]] as const) {
    if (stage === "write" && !article.relevant) break;
    events?.emit({ type: "start", uid: mail.uid, stage, model, system: "(Demo-Anweisung)", user: mail.body, at: new Date().toISOString() });
    const started = Date.now();
    for (let i = 0; i < raw.length; i += 12) {
      events?.emit({ type: "token", uid: mail.uid, stage, text: raw.slice(i, i + 12) });
      await Bun.sleep(15);
    }
    const ms = Date.now() - started;
    events?.emit({ type: "end", uid: mail.uid, stage, raw, stats: { ms, outputTokens: Math.round(raw.length / 4), tokensPerSec: Math.round(raw.length / 4 / (ms / 1000)) } });
  }
  events?.emit({ type: "result", uid: mail.uid, relevant: article.relevant, reason: article.reason, model }, onTrace);
}

export function demoDeps(store: Store, events?: LlmEvents): Deps {
  const mails = new Map(MAILS.map((m) => [m.uid, m]));
  let postsToday = 1;
  return {
    mailbox: {
      candidates: async (done = new Set()) => [...mails.values()].filter((m) => !done.has(m.messageId)),
      get: async (uid) => mails.get(uid) ?? null,
      // erledigte Mails filtert die lokale Datenbank; sie bleiben da, damit man sie danach löschen kann
      mark: async () => undefined,
      delete: async (uid) => mails.delete(uid),
      status: () => [{ name: "redaktion@example.com", folder: "INBOX" }, { name: "presse@example.com", folder: "INBOX" }],
    },
    wordpress: {
      postsToday: async () => postsToday,
      slugExists: async () => false,
      createPost: async (a) => ({ id: ++postsToday, link: `https://example.com/${a.slug}/` }),
      // simulierte Mediathek mit früheren Fotos
      searchMedia: async (search = "", page = 1) => {
        const words = search.toLowerCase().split(/\s+/).filter(Boolean);
        const hits = DEMO_MEDIA.filter((m) => words.every((w) => `${m.title} ${m.alt} ${m.caption}`.toLowerCase().includes(w)));
        return { items: hits.slice((page - 1) * 24, page * 24), total: hits.length, pages: Math.max(1, Math.ceil(hits.length / 24)) };
      },
      suggestMedia: async (a) => rankMedia(DEMO_MEDIA, mediaTerms(a), a.title).slice(0, 12),
      media: async (id) => DEMO_MEDIA.find((m) => m.id === id) ?? null,
    },
    rewriter: {
      rewrite: async (mail) => {
        const article = mail.uid === 103 ? { ...fakeArticle(mail), relevant: false, reason: "Rechnung, keine Pressemitteilung" } : fakeArticle(mail);
        await streamDemo(events, (t) => store.saveTrace(t), mail, article);
        return article;
      },
    },
    images: {
      collect: async (mail) => ({
        images: (DEMO_IMAGES[mail.uid] ?? []).map(({ data, ...info }) => info),
        downloadLinks: mail.uid === 101 ? [{ url: "https://example.com/pressefotos.zip", label: "Pressefotos (hi-res)" }] : [],
        // öffentliches Beispielvideo aus der YouTube-Dokumentation
        videos: mail.uid === 101 ? [{ id: "M7lc1UVf-VE", title: "Nordlicht Kollektiv – Weite (Official Video)", channel: "Nordlicht Kollektiv", url: "https://www.youtube.com/watch?v=M7lc1UVf-VE" }] : [],
      }),
      videoThumbnail: async () => null,
      read: async (mail, id) => {
        const uid = MAILS.find((m) => m.messageId === mail.messageId)?.uid ?? 0;
        return DEMO_IMAGES[uid]?.find((i) => i.id === id) ?? null;
      },
      // eigene Bilder nur im Speicher – die Demo schreibt nichts auf die Platte
      add: async (mail, file) => {
        const id = createHash("sha1").update(file.data).digest("hex").slice(0, 12);
        const list = (DEMO_IMAGES[mail.uid] ??= []);
        const found = list.find((i) => i.id === id);
        const image = found ?? { id, origin: "eigenes" as const, filename: file.filename, contentType: file.contentType, width: 1600, height: 900, bytes: file.data.length, data: file.data };
        if (!found) list.unshift(image);
        const { data: _, ...info } = image;
        return { images: { images: list.map(({ data, ...i }) => i), downloadLinks: [], videos: [] }, image: info };
      },
      remove: async (mail, id) => {
        const list = DEMO_IMAGES[mail.uid] ?? [];
        const image = list.find((i) => i.id === id);
        if (!image) throw new Error("Bild nicht gefunden");
        if (image.origin !== "eigenes") throw new Error("Nur selbst hochgeladene Bilder lassen sich entfernen");
        DEMO_IMAGES[mail.uid] = list.filter((i) => i.id !== id);
        return { images: DEMO_IMAGES[mail.uid]!.map(({ data, ...i }) => i), downloadLinks: [], videos: [] };
      },
    },
    store,
  };
}

/** Platzhalter-„Fotos“ als SVG – nur für den Demo-Modus. */
function placeholder(id: string, w: number, h: number, from: string, to: string, label: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="50%" fill="#fff" font-family="sans-serif" font-size="${Math.round(h / 9)}" text-anchor="middle" dominant-baseline="middle">${label}</text></svg>`;
  return { id, origin: "verlinkt" as const, filename: `${id}.svg`, contentType: "image/svg+xml", width: w, height: h, bytes: svg.length, data: Buffer.from(svg) };
}

const DEMO_IMAGES: Record<number, (ImageInfo & { data: Buffer })[]> = {
  101: [
    placeholder("a1b2c3d4e5f6", 2400, 1600, "#1e3a8a", "#7c3aed", "Bandfoto"),
    placeholder("b2c3d4e5f6a1", 1500, 1500, "#0f172a", "#0891b2", "Albumcover"),
    placeholder("c3d4e5f6a1b2", 1200, 1600, "#7f1d1d", "#ea580c", "Live"),
  ],
  102: [placeholder("d4e5f6a1b2c3", 1600, 1600, "#831843", "#f59e0b", "Single-Cover")],
};

export const DEMO_ENV: Record<string, string> = {
  IMAP_HOST: "demo", IMAP_USER: "demo", IMAP_PASSWORD: "demo",
  WP_URL: "https://example.com", WP_USER: "demo", WP_APP_PASSWORD: "demo",
  WP_CATEGORIES: "News,Events", SITE_NAME: "Demo-Musikblog",
  DB_PATH: ":memory:",
};

/** Simulierte Mediathek: Platzhalter als data-URL */
const demoMedia = (id: number, title: string, alt: string, from: string, to: string, date: string): WpMedia => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="50%" fill="#fff" font-family="sans-serif" font-size="34" text-anchor="middle" dominant-baseline="middle">${title}</text></svg>`;
  const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  return { id, url, thumb: url, title, alt, caption: "", filename: `${title.toLowerCase().replace(/\W+/g, "-")}.jpg`, width: 1800, height: 1200, date };
};

const DEMO_MEDIA: WpMedia[] = [
  demoMedia(501, "Nordlicht Kollektiv live", "Nordlicht Kollektiv auf der Bühne im Gloria", "#0f766e", "#1e293b", "2026-05-02"),
  demoMedia(502, "Nordlicht Kollektiv Bandfoto", "Die fünf Musiker von Nordlicht Kollektiv", "#334155", "#0ea5e9", "2025-11-20"),
  demoMedia(503, "Mira Sol Portrait", "Mira Sol im Studio", "#be185d", "#f59e0b", "2026-08-14"),
  demoMedia(504, "Festivalgelände Hamburg", "Publikum vor der Hauptbühne", "#4d7c0f", "#0f172a", "2026-07-01"),
  demoMedia(505, "Pixelhain Studio", "Das Team von Pixelhain in Freiburg", "#7c3aed", "#111827", "2026-03-09"),
];
