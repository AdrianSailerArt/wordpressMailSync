/** IMAP: Kandidaten-Mails holen, parsen und als erledigt markieren. */

import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { convert } from "html-to-text";
import type { MailAccount } from "./accounts.ts";
import { readAttachment, type AttachmentText } from "./attachments.ts";
import type { ImapAccount } from "./config.ts";

export const DONE_FLAG = "$PressbotDone";
export const SKIPPED_FLAG = "$PressbotSkipped";

/** Grober Vorfilter, damit nicht jede Newsletter-Mail an Claude geht. */
const KEYWORDS =
  /tour|konzert|concert|live|festival|tickets?|album|single|\bep\b|release|veröffentlich|pressemitteilung|pressemeldung|press release|presseinfo|video|premiere|ankündig|announce|show|open\s?air|soundtrack|filmmusik|score|musik|music|song|komponist|composer|band/i;

const MAX_BODY_CHARS = 40_000;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export interface ImageAttachment {
  filename: string;
  contentType: string;
  data: Buffer;
  /** im HTML eingebettet (cid:) statt als echter Anhang */
  inline?: boolean;
  /** Content-ID, über die das HTML das Bild als cid: einbindet */
  cid?: string;
}

export type MailAttachment = { filename: string; contentType: string; size: number } & AttachmentText;

export type PressMail = {
  uid: number;
  /** Message-ID-Header – bleibt auch beim Verschieben gleich und dient als Schlüssel in der Datenbank */
  messageId: string;
  /** Name des Postfachs, aus dem die Mail stammt */
  account?: string;
  subject: string;
  sender: string;
  date: string;
  body: string;
  /** Empfänger (An) */
  to?: string;
  /** Original-HTML der Mail, für die Anzeige im Dashboard */
  html?: string;
  /** Alle Anhänge; bei PDF und Word mit gelesenem Text */
  attachments?: MailAttachment[];
  /** Bild-Anhänge und eingebettete Bilder (ungefiltert – Logos sortiert images.ts aus) */
  images: ImageAttachment[];
  /** Im HTML verlinkte Bilder (<img src>, Links auf .jpg/.png/.webp) */
  imageUrls?: string[];
  /** Links, hinter denen vermutlich Pressefotos liegen (WeTransfer, Dropbox, „Pressefotos“ …) */
  downloadLinks?: { url: string; label: string }[];
  /** YouTube-Video-IDs aus Links und eingebetteten Playern */
  videoIds?: string[];
  /** Links, die nach Video aussehen, aber hinter einem Klick-Zähler stecken (CleverReach, Mailchimp …) */
  videoLinks?: string[];
};

/** Text aller Anhänge zusammen höchstens so lang, damit der Mailtext nicht verdrängt wird */
const MAX_ATTACHMENT_CHARS = 16_000;

/** Text der gelesenen Anhänge, jeder mit seinem Namen als Überschrift; leer ohne */
const attachmentText = (mail: Pick<PressMail, "attachments">): string =>
  (mail.attachments ?? []).filter((a) => a.text).map((a) => `--- Anhang: ${a.filename.replace(/\s+/g, " ")} ---\n${a.text}`).join("\n\n").slice(0, MAX_ATTACHMENT_CHARS);

/** Mailtext samt Anhängen – Quelle für Modell, Prüfliste und Sperrfrist */
export const mailText = (mail: Pick<PressMail, "body" | "attachments">): string => {
  const attached = attachmentText(mail);
  return attached ? `${mail.body.slice(0, MAX_BODY_CHARS - attached.length)}\n\n${attached}`.trim() : mail.body;
};

/** YouTube-Video-ID aus allen üblichen Link-Formen; Kanäle, Playlists ohne Video usw. ergeben null. */
export function youtubeId(url: string): string | null {
  const m = url.match(/^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/i);
  return m ? m[1]! : null;
}

export const looksRelevant = (mail: Pick<PressMail, "subject" | "body" | "attachments">) =>
  [mail.subject, mail.body.slice(0, 3000), attachmentText(mail).slice(0, 3000)].some((t) => KEYWORDS.test(t));

export function htmlToText(html: string): string {
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: "img", format: "skip" },
      { selector: "a", options: { hideLinkHrefIfSameAsText: true } },
    ],
  })
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

const decodeEntities = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const DOWNLOAD_HINT = /wetransfer|we\.tl|dropbox|drive\.google|box\.com|pressefoto|press ?photo|pressebild|bildmaterial|artwork|hi-?res|download/i;

/** Bild- und Download-Links aus dem HTML einer Mail ziehen. */
const VIDEO_HINT = /youtube|video|musikvideo|clip|premiere|ansehen|watch now|play/i;
const NEVER_FOLLOW = /unsubscribe|abmelden|abbestellen|opt-?out|preferences|profil|forward|weiterleiten|webversion|view in browser|im browser/i;

export function extractImageLinks(html: string): Required<Pick<PressMail, "imageUrls" | "downloadLinks" | "videoIds" | "videoLinks">> {
  const videoLinks = new Set<string>();
  const urls = new Set<string>();
  const videos = new Set<string>();
  // Videos: verlinkt, eingebettet (iframe) oder als nackte URL im Text
  for (const [raw] of html.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    const id = youtubeId(decodeEntities(raw));
    if (id) videos.add(id);
  }
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const src = tag.match(/\ssrc=["']([^"']+)["']/i)?.[1];
    if (!src || !/^https?:/i.test(src)) continue;
    // Tracking-Pixel und Icons mit kleiner Größenangabe gar nicht erst laden
    const w = Number(tag.match(/\swidth=["']?(\d+)/i)?.[1] ?? 999);
    const h = Number(tag.match(/\sheight=["']?(\d+)/i)?.[1] ?? 999);
    if (w < 150 || h < 150) continue;
    urls.add(decodeEntities(src));
  }

  const downloadLinks: { url: string; label: string }[] = [];
  for (const [, href, inner] of html.matchAll(/<a\b[^>]*href=["'](https?:[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = decodeEntities(href!);
    const label = stripTags(inner!);
    const imgHint = /<img/i.test(inner!) && VIDEO_HINT.test(inner!);
    if (!youtubeId(url) && (VIDEO_HINT.test(label) || imgHint) && !NEVER_FOLLOW.test(url + " " + label)) videoLinks.add(url);
    if (/\.(jpe?g|png|webp)(\?|$)/i.test(url)) urls.add(url);
    else if (DOWNLOAD_HINT.test(url) || DOWNLOAD_HINT.test(stripTags(inner!))) {
      if (!downloadLinks.some((l) => l.url === url)) downloadLinks.push({ url, label: stripTags(inner!).slice(0, 80) || url });
    }
  }
  return { imageUrls: [...urls].slice(0, 25), downloadLinks: downloadLinks.slice(0, 10), videoIds: [...videos].slice(0, 6), videoLinks: [...videoLinks].slice(0, 8) };
}

export const parseMessage = async (uid: number, source: Buffer): Promise<PressMail> => {
  const parsed = await simpleParser(source);
  const body = parsed.html ? htmlToText(parsed.html) : (parsed.text ?? "");
  const images = parsed.attachments
    .filter((a) => IMAGE_TYPES.includes(a.contentType))
    .map((a) => ({ filename: a.filename ?? "bild.jpg", contentType: a.contentType, data: a.content, inline: !!a.related, cid: a.cid }));
  const attachments: MailAttachment[] = [];
  for (const a of parsed.attachments.filter((a) => !a.related)) {
    const filename = a.filename ?? "anhang";
    attachments.push({ filename, contentType: a.contentType, size: a.size, ...(await readAttachment(filename, a.contentType, a.content)) });
  }
  const to = [parsed.to].flat().filter((a) => !!a).map((a) => a!.text).join(", ");

  return {
    uid,
    messageId: parsed.messageId ?? `uid:${uid}`,
    subject: parsed.subject ?? "",
    sender: parsed.from?.text ?? "",
    date: parsed.date?.toISOString() ?? "",
    body: body.trim().slice(0, MAX_BODY_CHARS),
    to,
    html: parsed.html || undefined,
    attachments,
    images,
    ...(parsed.html ? extractImageLinks(parsed.html) : { videoIds: extractImageLinks(parsed.text ?? "").videoIds }),
  };
};

/**
 * Mail-IDs über alle Postfächer: Postfach-Nummer × 2³² + IMAP-UID. Fürs erste Postfach ist das
 * genau die UID – Entwürfe und Protokolle aus der Zeit mit einem Postfach bleiben gültig.
 */
const ACCOUNT_SPAN = 2 ** 32;
export const mailId = (account: number, uid: number) => account * ACCOUNT_SPAN + uid;
export const splitMailId = (id: number) => ({ account: Math.floor(id / ACCOUNT_SPAN), uid: id % ACCOUNT_SPAN });

export interface MailboxStatus {
  /** feste Nummer des Postfachs (fehlt in der Demo) */
  nr?: number;
  name: string;
  folder: string;
  error?: string;
}

/**
 * Alle Postfächer zusammen; fällt eins aus, laufen die anderen weiter.
 * Die Mail-ID enthält die feste Nummer des Postfachs, nicht seine Position in der Liste.
 */
export class Mailboxes {
  private boxes = new Map<number, Mailbox>();
  private errors = new Map<number, string>();

  /** maxAgeDays als Funktion: Änderungen in den Einstellungen gelten ab dem nächsten Abruf */
  private maxAgeDays: () => number;

  constructor(accounts: MailAccount[], maxAgeDays: number | (() => number)) {
    this.maxAgeDays = typeof maxAgeDays === "number" ? () => maxAgeDays : maxAgeDays;
    this.setAccounts(accounts);
  }

  /** nach Änderungen im Dashboard – gilt ab dem nächsten Abruf */
  setAccounts(accounts: MailAccount[]) {
    this.boxes = new Map(accounts.map((a) => [a.nr, new Mailbox(a, this.maxAgeDays)]));
    for (const nr of this.errors.keys()) if (!this.boxes.has(nr)) this.errors.delete(nr);
  }

  status(): MailboxStatus[] {
    return [...this.boxes].map(([nr, b]) => ({ nr, name: b.cfg.name, folder: b.cfg.folder, error: this.errors.get(nr) }));
  }

  private box(id: number) {
    const { account, uid } = splitMailId(id);
    const box = this.boxes.get(account);
    if (!box) throw new Error("Das Postfach dieser Mail ist nicht mehr eingerichtet");
    return { box, account, uid };
  }

  private tag(mail: PressMail, account: number): PressMail {
    return { ...mail, uid: mailId(account, mail.uid), account: this.boxes.get(account)!.cfg.name };
  }

  async candidates(done: Set<string> = new Set()): Promise<PressMail[]> {
    if (!this.boxes.size) throw new Error("Noch kein Postfach eingerichtet – unter Einstellungen → Postfächer hinzufügen");
    const entries = [...this.boxes];
    const results = await Promise.allSettled(entries.map(([, b]) => b.candidates(done)));
    const mails: PressMail[] = [];
    results.forEach((r, i) => {
      const nr = entries[i]![0];
      if (r.status === "fulfilled") {
        this.errors.delete(nr);
        mails.push(...r.value.map((m) => this.tag(m, nr)));
      } else {
        this.errors.set(nr, r.reason instanceof Error ? r.reason.message : String(r.reason));
      }
    });
    // nur wenn gar nichts geht, ist das ein Fehler – sonst zeigt das Dashboard das kaputte Postfach an
    if (results.every((r) => r.status === "rejected")) throw (results[0] as PromiseRejectedResult).reason;
    return mails.sort((a, b) => b.date.localeCompare(a.date));
  }

  async get(id: number): Promise<PressMail | null> {
    const { box, account, uid } = this.box(id);
    const mail = await box.get(uid);
    return mail && this.tag(mail, account);
  }

  mark(id: number, flag: typeof DONE_FLAG | typeof SKIPPED_FLAG): Promise<void> {
    const { box, uid } = this.box(id);
    return box.mark(uid, flag);
  }

  delete(id: number, messageId: string): Promise<boolean> {
    const { box, uid } = this.box(id);
    return box.delete(uid, messageId);
  }
}

type TrashClient = Pick<ImapFlow, "list" | "fetchOne" | "search" | "messageMove">;

/**
 * Verschiebt eine Mail aus dem geöffneten Ordner in den Papierkorb; false, wenn sie dort nicht liegt.
 * Löscht nie endgültig: ohne Papierkorb gibt es einen Fehler.
 */
export const moveToTrash = async (client: TrashClient, uid: number, messageId: string): Promise<boolean> => {
  // UID nur vertrauen, wenn dahinter wirklich diese Mail steckt – sonst über die Message-ID suchen
  const msg = await client.fetchOne(String(uid), { envelope: true, uid: true }, { uid: true });
  let target = msg && (msg.envelope?.messageId ?? `uid:${uid}`) === messageId ? uid : undefined;
  if (target === undefined && !messageId.startsWith("uid:")) {
    target = ((await client.search({ header: { "message-id": messageId } }, { uid: true })) || []).at(-1);
  }
  if (target === undefined) return false;

  const trash = (await client.list()).find((f) => f.specialUse === "\\Trash")?.path;
  if (!trash) throw new Error("Im Postfach wurde kein Papierkorb gefunden – die Mail wurde nicht gelöscht");
  if (!(await client.messageMove(String(target), trash, { uid: true }))) {
    throw new Error("Die Mail ließ sich nicht in den Papierkorb verschieben");
  }
  return true;
};

export class Mailbox {
  private maxAgeDays: () => number;

  constructor(readonly cfg: ImapAccount, maxAgeDays: number | (() => number)) {
    this.maxAgeDays = typeof maxAgeDays === "number" ? () => maxAgeDays : maxAgeDays;
  }

  /** Öffnet eine Verbindung, sperrt den Ordner und schließt beides wieder. */
  private async withFolder<T>(fn: (client: ImapFlow) => Promise<T>, folder = this.cfg.folder): Promise<T> {
    const client = new ImapFlow({
      host: this.cfg.host,
      port: this.cfg.port,
      secure: this.cfg.port !== 143,
      auth: { user: this.cfg.user, pass: this.cfg.password },
      logger: false,
    });
    await client.connect();
    const lock = await client.getMailboxLock(folder);
    try {
      return await fn(client);
    } finally {
      lock.release();
      await client.logout();
    }
  }

  /**
   * Alle noch nicht bearbeiteten Mails der letzten Tage, neueste zuerst.
   * `done` enthält die Message-IDs, die laut lokaler Datenbank schon erledigt sind –
   * nötig, weil nicht jeder Server eigene IMAP-Markierungen speichert.
   */
  candidates(done: Set<string> = new Set()): Promise<PressMail[]> {
    return this.withFolder(async (client) => {
      const since = new Date(Date.now() - this.maxAgeDays() * 86_400_000);
      const uids =
        (await client.search(
          { since, not: { or: [{ keyword: DONE_FLAG }, { keyword: SKIPPED_FLAG }] } },
          { uid: true },
        )) || [];
      if (uids.length === 0) return [];

      // Erst nur die Kopfdaten holen, damit erledigte Mails nicht komplett geladen werden
      const open: number[] = [];
      for await (const msg of client.fetch(uids.join(","), { envelope: true, uid: true }, { uid: true })) {
        if (!done.has(msg.envelope?.messageId ?? `uid:${msg.uid}`)) open.push(msg.uid);
      }
      if (open.length === 0) return [];

      const mails: PressMail[] = [];
      // fetch() liest per BODY.PEEK – der Gelesen-Status bleibt unverändert
      for await (const msg of client.fetch(open.join(","), { source: true, uid: true }, { uid: true })) {
        if (msg.source) mails.push(await parseMessage(msg.uid, msg.source));
      }
      return mails.sort((a, b) => b.date.localeCompare(a.date));
    });
  }

  get(uid: number): Promise<PressMail | null> {
    return this.withFolder(async (client) => {
      const msg = await client.fetchOne(String(uid), { source: true, uid: true }, { uid: true });
      return msg && msg.source ? parseMessage(uid, msg.source) : null;
    });
  }

  /** Markierung setzen, soweit der Server das erlaubt; die verlässliche Merkliste ist die lokale Datenbank. */
  mark(uid: number, flag: typeof DONE_FLAG | typeof SKIPPED_FLAG): Promise<void> {
    return this.withFolder(async (client) => {
      await client.messageFlagsAdd(String(uid), [flag], { uid: true }).catch(() => false);
      if (flag === DONE_FLAG && this.cfg.processedFolder) {
        await client.messageMove(String(uid), this.cfg.processedFolder, { uid: true });
      }
    });
  }

  /** In den Papierkorb; nach dem Veröffentlichen kann die Mail schon im Erledigt-Ordner liegen (mit neuer UID). */
  async delete(uid: number, messageId: string): Promise<boolean> {
    if (await this.withFolder((client) => moveToTrash(client, uid, messageId))) return true;
    const { folder, processedFolder } = this.cfg;
    if (!processedFolder || processedFolder === folder) return false;
    return this.withFolder((client) => moveToTrash(client, uid, messageId), processedFolder);
  }
}
