import { expect, test } from "bun:test";
import { moveToTrash } from "../server/mail.ts";

type Client = Parameters<typeof moveToTrash>[0];

const fake = (opts: { idAtUid?: string; found?: number[]; trash?: boolean; moves?: boolean }) => {
  const moved: string[] = [];
  const client = {
    fetchOne: async () => (opts.idAtUid ? { uid: 7, envelope: { messageId: opts.idAtUid } } : false),
    search: async () => opts.found ?? [],
    list: async () => [{ path: "INBOX" }, ...(opts.trash === false ? [] : [{ path: "Papierkorb", specialUse: "\\Trash" }])],
    messageMove: async (uid: string, to: string) => (opts.moves === false ? false : (moved.push(`${uid} → ${to}`), {})),
  } as unknown as Client;
  return { client, moved };
};

test("verschiebt die Mail in den Papierkorb", async () => {
  const { client, moved } = fake({ idAtUid: "<a@x>" });
  expect(await moveToTrash(client, 7, "<a@x>")).toBe(true);
  expect(moved).toEqual(["7 → Papierkorb"]);
});

test("andere Mail unter derselben UID wird nicht angefasst, gesucht wird per Message-ID", async () => {
  const { client, moved } = fake({ idAtUid: "<fremd@x>", found: [42] });
  expect(await moveToTrash(client, 7, "<a@x>")).toBe(true);
  expect(moved).toEqual(["42 → Papierkorb"]);
});

test("nicht vorhanden: false, nichts verschoben", async () => {
  const { client, moved } = fake({ idAtUid: "<fremd@x>" });
  expect(await moveToTrash(client, 7, "<a@x>")).toBe(false);
  expect(moved).toEqual([]);
});

test("ohne Papierkorb oder bei Serverfehler: Fehler statt endgültigem Löschen", async () => {
  await expect(moveToTrash(fake({ idAtUid: "<a@x>", trash: false }).client, 7, "<a@x>")).rejects.toThrow("kein Papierkorb");
  await expect(moveToTrash(fake({ idAtUid: "<a@x>", moves: false }).client, 7, "<a@x>")).rejects.toThrow("nicht in den Papierkorb");
});
