/** Daten der macOS-App: eigener Ordner außerhalb des Programms, beim ersten Start aus dem Projektordner kopiert. */

import { Database } from "bun:sqlite";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";

const DB = "pressbot.sqlite";
const QUELLEN = "quellen.json";

const portInUse = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port, timeout: 1500 });
    const finish = (used: boolean) => {
      socket.destroy();
      resolve(used);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });

export class ServerRunningError extends Error {}

/**
 * Kopiert Datenbank, Bilder, Push-Schlüssel und Kalenderquellen; das Original bleibt unverändert.
 * Die Datenbank kommt zuletzt an ihren Platz: bricht etwas ab, beginnt der nächste Start von vorn.
 */
export const importProject = async (projectDir: string, dataDir: string): Promise<void> => {
  const target = join(dataDir, DB);
  if (existsSync(target)) return;
  const source = join(projectDir, "data");
  const part = `${target}.part`;
  rmSync(part, { force: true });

  const db = new Database(join(source, DB));
  try {
    const row = db.query<{ value: string }, []>("SELECT value FROM settings WHERE key = 'setup'").get();
    const setup = JSON.parse(row?.value ?? "{}") as { server?: { port?: number }; imported?: boolean };
    // Läuft der alte Server weiter, gingen seine späteren Änderungen verloren
    const port = setup.server?.port ?? 3210;
    if (await portInUse(port)) throw new ServerRunningError(`Auf Port ${port} läuft noch ein Bühnenpost-Server`);
    if (existsSync(join(projectDir, ".env")) && !setup.imported) {
      throw new Error("Die .env im Projektordner wurde noch nicht übernommen – bitte dort einmal „bun run start“ ausführen und wieder beenden");
    }
    // vollständige Kopie samt noch nicht zurückgeschriebener Änderungen (WAL)
    db.query("VACUUM INTO ?").run(part);
  } finally {
    db.close();
  }
  chmodSync(part, 0o600);
  if (existsSync(join(source, "images"))) cpSync(join(source, "images"), join(dataDir, "images"), { recursive: true });
  if (existsSync(join(source, "vapid.json"))) copyFileSync(join(source, "vapid.json"), join(dataDir, "vapid.json"));
  if (existsSync(join(projectDir, "kalender", QUELLEN))) copyFileSync(join(projectDir, "kalender", QUELLEN), join(dataDir, QUELLEN));
  renameSync(part, target);
};

/** Ordner anlegen, auf Wunsch übernehmen, Kalenderquellen aus der Vorlage ergänzen; liefert die Startparameter. */
export const prepareData = async (opts: { dataDir: string; template: string; importFrom?: string }) => {
  mkdirSync(opts.dataDir, { recursive: true, mode: 0o700 });
  if (opts.importFrom) await importProject(opts.importFrom, opts.dataDir);
  const quellen = join(opts.dataDir, QUELLEN);
  if (!existsSync(quellen)) copyFileSync(opts.template, quellen);
  return { DB_PATH: join(opts.dataDir, DB), DATA_DIR: opts.dataDir, KALENDER_FILE: quellen };
};
