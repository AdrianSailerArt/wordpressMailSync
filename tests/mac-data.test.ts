import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/db.ts";
import { prepareData, ServerRunningError } from "../server/mac-data.ts";

let root: string;
let project: string;
let dataDir: string;
let template: string;
let freePort: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mac-"));
  project = join(root, "projekt");
  dataDir = join(root, "app");
  template = join(root, "vorlage.json");
  writeFileSync(template, "vorlage");
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  freePort = probe.port!;
  probe.stop(true);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Projektordner mit offener Datenbank: die Änderungen stehen noch im WAL */
const makeProject = (setup: object) => {
  mkdirSync(join(project, "data", "images", "a"), { recursive: true });
  mkdirSync(join(project, "kalender"));
  writeFileSync(join(project, "data", "images", "a", "index.json"), "{}");
  writeFileSync(join(project, "data", "vapid.json"), "schluessel");
  writeFileSync(join(project, "kalender", "quellen.json"), "eigene");
  const store = new Store(join(project, "data", "pressbot.sqlite"));
  store.setSetting("setup", JSON.stringify(setup));
  return store;
};

test("ohne Übernahme: leerer Ordner mit den Kalenderquellen aus der Vorlage", async () => {
  const paths = await prepareData({ dataDir, template });
  expect(readFileSync(paths.KALENDER_FILE, "utf8")).toBe("vorlage");
  expect(existsSync(paths.DB_PATH)).toBe(false);
  expect(statSync(dataDir).mode & 0o777).toBe(0o700);
});

test("übernimmt alles, auch Änderungen aus dem WAL – und nur beim ersten Mal", async () => {
  const store = makeProject({ server: { port: freePort }, imported: true });
  store.setSetting("llm_provider", "mlx");
  const paths = await prepareData({ dataDir, template, importFrom: project });
  expect(new Store(paths.DB_PATH).getSetting("llm_provider")).toBe("mlx");
  expect(statSync(paths.DB_PATH).mode & 0o777).toBe(0o600);
  expect(readFileSync(paths.KALENDER_FILE, "utf8")).toBe("eigene");
  expect(readFileSync(join(dataDir, "vapid.json"), "utf8")).toBe("schluessel");
  expect(existsSync(join(dataDir, "images", "a", "index.json"))).toBe(true);

  store.setSetting("llm_provider", "claude");
  await prepareData({ dataDir, template, importFrom: project });
  expect(new Database(paths.DB_PATH).query("SELECT value FROM settings WHERE key = 'llm_provider'").get()).toEqual({ value: "mlx" });
});

test("läuft der alte Server noch, wird nichts übernommen", async () => {
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  try {
    makeProject({ server: { port: server.port }, imported: true });
    await expect(prepareData({ dataDir, template, importFrom: project })).rejects.toBeInstanceOf(ServerRunningError);
    expect(existsSync(join(dataDir, "pressbot.sqlite"))).toBe(false);
  } finally {
    server.stop(true);
  }
});

test("noch nicht übernommene .env: Fehler statt stillem Verlust", async () => {
  makeProject({ server: { port: freePort } });
  writeFileSync(join(project, ".env"), "WP_USER=x");
  await expect(prepareData({ dataDir, template, importFrom: project })).rejects.toThrow(".env");
});
