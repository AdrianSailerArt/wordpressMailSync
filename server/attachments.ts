/**
 * Text aus PDF- und Word-Anhängen lesen – alles lokal. Anhänge sind fremde Dateien: Größe, Seiten, Zeit und
 * entpackte Menge sind begrenzt, ein defekter Anhang darf den Abruf des Postfachs nie stören.
 */

import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { extractText, getDocumentProxy } from "unpdf";

/** text: gelesener Inhalt · note: warum es keinen gibt; beides fehlt bei Dateien, die nicht gelesen werden (Bilder …) */
export type AttachmentText = { text?: string; note?: string };

const MAX_BYTES = 20_000_000;
const MAX_PAGES = 30;
const MAX_UNZIPPED = 10_000_000;
const TIMEOUT_MS = 15_000;
/** je Anhang – das lokale Modell hat nur begrenzt Platz */
const MAX_CHARS = 12_000;
const CACHE_SIZE = 200;

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
type Kind = "pdf" | "docx" | "doc";
/** Viele Mailprogramme schicken nur „application/octet-stream“ – dann entscheidet die Endung */
const kindOf = (filename: string, contentType: string): Kind | null => {
  const ext = filename.toLowerCase().match(/\.(pdf|docx|doc)$/)?.[1] as Kind | undefined;
  if (ext) return ext;
  return contentType === "application/pdf" ? "pdf" : contentType === DOCX ? "docx" : contentType === "application/msword" ? "doc" : null;
};

const tidy = (text: string) =>
  text.replace(/[\u0000-\u0008\u000b-\u001f\u00ad]/g, "").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// ---- PDF

const readPdf = async (data: Buffer): Promise<string> => {
  // PDF.js übernimmt den Speicher – deshalb eine Kopie
  const pdf = await getDocumentProxy(new Uint8Array(data));
  try {
    const pages = Array.from({ length: Math.min(pdf.numPages, MAX_PAGES) }, (_, i) => i + 1);
    return (await extractText(pdf, { pages })).text.join("\n\n");
  } finally {
    await pdf.loadingTask.destroy();
  }
};

// ---- Word (.docx ist ein ZIP mit XML)

/** Einzelne Datei aus einem ZIP; null, wenn es sie nicht gibt */
const unzip = (zip: Buffer, name: string): string | null => {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end < 0) throw new Error("kein ZIP");
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0 && zip.readUInt32LE(at) === 0x02014b50; n--) {
    const [nameLength, extra, comment] = [28, 30, 32].map((o) => zip.readUInt16LE(at + o)) as [number, number, number];
    if (zip.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const packed = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      return (zip.readUInt16LE(at + 10) === 0 ? packed : inflateRawSync(packed, { maxOutputLength: MAX_UNZIPPED })).toString("utf8");
    }
    at += 46 + nameLength + extra + comment;
  }
  return null;
};

const decodeXml = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

const readDocx = (data: Buffer): string => {
  const document = unzip(data, "word/document.xml");
  if (document === null) throw new Error("kein Word-Dokument");
  const links = new Map<string, string>();
  for (const [tag] of (unzip(data, "word/_rels/document.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const [id, target] = ["Id", "Target"].map((a) => tag.match(new RegExp(`\\s${a}="([^"]*)"`))?.[1]);
    if (id && target && /^https?:/i.test(target)) links.set(id, decodeXml(target));
  }
  // Fallback wiederholt Textfelder, pPr enthält nur Formatierung (auch Tabstopps)
  const xml = document.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "").replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, "");
  let out = "";
  let link = "";
  for (const m of xml.matchAll(/<w:hyperlink\b([^>]*)>|<\/w:hyperlink>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*>|<\/w:(p|tc|tr)>/g)) {
    if (m[1] !== undefined) link = links.get(m[1].match(/r:id="([^"]+)"/)?.[1] ?? "") ?? "";
    else if (m[2] !== undefined) out += decodeXml(m[2]);
    else if (m[3]) out += m[3] === "tab" ? "\t" : "\n";
    else if (m[4] === "tc") out = `${out.trimEnd()}\t`;
    else if (m[4]) out += "\n";
    else if (link) {
      // wie im Mailtext: „Text [URL]“
      out += ` [${link}]`;
      link = "";
    }
  }
  return out;
};

// ---- gemeinsam

const withTimeout = async <T>(task: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([task, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("Zeitlimit")), TIMEOUT_MS)))]);
  } finally {
    clearTimeout(timer);
  }
};

const read = async (kind: Kind, data: Buffer): Promise<AttachmentText> => {
  if (kind === "doc") return { note: "altes Word-Format (.doc), nicht lesbar" };
  if (data.length > MAX_BYTES) return { note: "zu groß zum Lesen" };
  try {
    const text = tidy(await withTimeout(kind === "pdf" ? readPdf(data) : Promise.resolve(readDocx(data))));
    if (!/\p{L}{2}/u.test(text)) return { note: kind === "pdf" ? "kein Text gefunden, vermutlich gescannt" : "kein Text gefunden" };
    return text.length > MAX_CHARS ? { text: text.slice(0, MAX_CHARS), note: "gekürzt" } : { text };
  } catch (err) {
    return { note: (err as Error)?.name === "PasswordException" ? "mit Passwort geschützt" : "nicht lesbar" };
  }
};

/** Das Postfach wird oft neu gelesen – jeden Anhang nur einmal auswerten */
const cache = new Map<string, Promise<AttachmentText>>();

export const readAttachment = (filename: string, contentType: string, data: Buffer): Promise<AttachmentText> => {
  const kind = kindOf(filename, contentType);
  if (!kind) return Promise.resolve({});
  const key = `${kind}:${createHash("sha1").update(data).digest("hex")}`;
  const hit = cache.get(key) ?? read(kind, data);
  cache.delete(key);
  cache.set(key, hit);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return hit;
};
