/** Einstieg für den Server in der macOS-App (gebaut mit scripts/mac-app.sh, gestartet von macos/). */

import { sendToApp } from "./mac-bridge.ts";
import { prepareData, ServerRunningError } from "./mac-data.ts";

// Die App hält stdin offen. Endet sie – auch durch einen Absturz –, endet der Server mit.
process.stdin.on("end", () => process.exit(0));
process.stdin.resume();

const fail = (err: unknown): never => {
  const inUse = err instanceof ServerRunningError || (err as { code?: string }).code === "EADDRINUSE";
  const message = err instanceof Error ? err.message : String(err);
  console.error(err);
  sendToApp({ type: "failed", reason: inUse ? "port" : "other", message });
  process.exit(1);
};

/** Adresse, unter der die App selbst den Server erreicht */
const localHost = (host: string) => (["0.0.0.0", "::", "localhost", ""].includes(host) ? "127.0.0.1" : host.includes(":") ? `[${host}]` : host);

try {
  const dataDir = process.env.DATA_DIR;
  if (!dataDir) throw new Error("DATA_DIR fehlt – dieser Server wird von der macOS-App gestartet");
  Object.assign(process.env, await prepareData({ dataDir, template: "kalender/quellen.json", importFrom: process.env.BUEHNENPOST_IMPORT }));
  // erst jetzt laden: der Server liest die Pfade beim Start
  const { default: options } = await import("./index.ts");
  const server = Bun.serve(options);
  sendToApp({ type: "ready", url: `http://${localHost(options.hostname)}:${server.port}` });
} catch (err) {
  fail(err);
}
