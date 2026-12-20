/** Leitung zur macOS-App (macos/): eine JSON-Zeile je Nachricht auf stdout. Ohne App passiert nichts. */

/** Zufallswert je Start: kennzeichnet echte Nachrichten und ist das Dashboard-Passwort der App */
export const appToken = process.env.BUEHNENPOST_TOKEN ?? "";

export type AppMessage =
  | { type: "ready"; url: string }
  | { type: "failed"; reason: "port" | "other"; message: string }
  | { type: "notify"; title: string; body: string; url: string; tag: string };

export const sendToApp = (msg: AppMessage): void => {
  if (appToken) process.stdout.write(`\n@${appToken} ${JSON.stringify(msg)}\n`);
};
