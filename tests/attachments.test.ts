import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { readAttachment } from "../server/attachments.ts";
import { findEmbargo } from "../server/embargo.ts";
import { looksRelevant, mailText, parseMessage } from "../server/mail.ts";
import { originalMail } from "../server/mail-view.ts";
import { keepMailLinks } from "../server/rewrite.ts";

/** kleinstes PDF mit einer Textzeile je Eintrag */
const pdf = (...lines: string[]) => {
  const content = `BT /F1 12 Tf 14 TL 50 750 Td ${lines.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
};

const zip = (files: Record<string, string>) => {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(head, Buffer.from(name), data);
    central.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
};
const p = (inner: string) => `<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>${inner}</w:p>`;
const t = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const docx = (body: string) => zip({
  "word/document.xml": `<w:document><w:body>${body}</w:body></w:document>`,
  "word/_rels/document.xml.rels": '<Relationships><Relationship Id="r1" Type="x" Target="https://tix.example/a?b=1&amp;c=2"/></Relationships>',
});

describe("Anhänge lesen", () => {
  test("PDF mit Umlauten und Zeilen; die Endung genügt, der Inhaltstyp darf allgemein sein", async () => {
    expect(await readAttachment("Info.PDF", "application/octet-stream", pdf("Band X spielt in K\xf6ln", "14.03.2027 Gloria"))).toEqual({ text: "Band X spielt in Köln\n14.03.2027 Gloria" });
  });
  test("Word: Absätze, Tabelle, Links, Sonderzeichen; Gelöschtes und Doppeltes nicht", async () => {
    const body = p(t("Rock &amp; ") + t("Pop")) +
      `<w:tbl><w:tr><w:tc>${p(t("14.03."))}</w:tc><w:tc>${p(t("Köln"))}</w:tc></w:tr></w:tbl>` +
      p(`<w:hyperlink r:id="r1">${t("Tickets")}</w:hyperlink><w:del><w:r><w:delText>geheim</w:delText></w:r></w:del>`) +
      `<mc:AlternateContent><mc:Choice>${p(t("Kasten"))}</mc:Choice><mc:Fallback>${p(t("Kasten"))}</mc:Fallback></mc:AlternateContent>`;
    expect((await readAttachment("a.docx", "", docx(body))).text).toBe("Rock & Pop\n14.03. Köln\nTickets [https://tix.example/a?b=1&c=2]\nKasten");
  });
  test("unlesbare Dateien ergeben einen Hinweis statt eines Fehlers, andere Dateien nichts", async () => {
    expect((await readAttachment("scan.pdf", "", pdf())).note).toContain("gescannt");
    expect(await readAttachment("kaputt.pdf", "", Buffer.from("kein PDF"))).toEqual({ note: "nicht lesbar" });
    expect(await readAttachment("kaputt.docx", "", Buffer.from("kein ZIP"))).toEqual({ note: "nicht lesbar" });
    expect((await readAttachment("alt.doc", "", Buffer.from("x"))).note).toContain(".doc");
    expect(await readAttachment("foto.jpg", "image/jpeg", Buffer.from("x"))).toEqual({});
  });
  test("ZIP-Bombe wird nicht entpackt, langer Text gekürzt", async () => {
    expect(await readAttachment("bombe.docx", "", docx(t("a".repeat(11_000_000))))).toEqual({ note: "nicht lesbar" });
    const long = await readAttachment("lang.docx", "", docx(p(t("Wort ".repeat(5000)))));
    expect(long.note).toBe("gekürzt");
    expect(long.text!.length).toBe(12_000);
  });
});

test("Anhang fließt in Vorfilter, Modelltext, Sperrfrist und Link-Prüfung ein, nicht in die Mail-Ansicht", async () => {
  const file = pdf("Tour 2027 mit Band X", "Sperrfrist: 14.11.2030, 10 Uhr", "Tickets: https://tix.example/x");
  const mail = await parseMessage(1, Buffer.from([
    "Subject: Infos", "From: a@b.de", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="x"', "",
    "--x", "Content-Type: text/plain", "", "Siehe Datei.", "--x", 'Content-Type: application/pdf; name="Info.pdf"',
    'Content-Disposition: attachment; filename="Info.pdf"', "Content-Transfer-Encoding: base64", "", file.toString("base64"), "--x--", "",
  ].join("\r\n")));
  expect(mail.body).toBe("Siehe Datei.");
  expect(looksRelevant(mail)).toBe(true);
  expect(looksRelevant({ ...mail, attachments: [] })).toBe(false);
  expect(mailText(mail)).toContain("Siehe Datei.\n\n--- Anhang: Info.pdf ---\nTour 2027 mit Band X");
  expect(findEmbargo(mail, "Europe/Berlin", new Date("2026-12-01"))).toMatchObject({ until: "2030-11-14T10:00", active: true });
  expect(keepMailLinks('<p><a href="https://tix.example/x">Tickets</a></p>', mail)).toContain("href");
  expect(originalMail(mail)).toMatchObject({ body: "Siehe Datei.", fullText: expect.stringContaining("Band X") });
});
