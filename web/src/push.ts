/** Benachrichtigungen an- und abmelden: im Browser über Web Push, in der macOS-App über deren Mitteilungen. */

export type PushState = "unsupported" | "denied" | "off" | "on";

/** Brücke der macOS-App (macos/main.swift); im Browser gibt es sie nicht */
type NativeBridge = { postMessage(action: "state" | "enable" | "disable"): Promise<PushState> };
const native = (window as { webkit?: { messageHandlers?: { buehnenpost?: NativeBridge } } }).webkit?.messageHandlers?.buehnenpost;
export const isMacApp = !!native;

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

const registration = () => navigator.serviceWorker.register("/sw.js");

export const pushState = async (): Promise<PushState> => {
  if (native) return native.postMessage("state");
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const sub = await (await registration()).pushManager.getSubscription();
  return sub ? "on" : "off";
};

export const enablePush = async (): Promise<PushState> => {
  if (native) return native.postMessage("enable");
  if (!supported()) return "unsupported";
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const reg = await registration();
  const { publicKey } = (await (await fetch("/api/push/key")).json()) as { publicKey: string };
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(publicKey) }));
  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sub.toJSON()),
  });
  if (!res.ok) throw new Error("Anmeldung für Benachrichtigungen fehlgeschlagen");
  return "on";
};

export const disablePush = async (): Promise<PushState> => {
  if (native) return native.postMessage("disable");
  const sub = await (await registration()).pushManager.getSubscription();
  if (sub) {
    await fetch("/api/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    await sub.unsubscribe();
  }
  return "off";
};

/** Klick auf eine Benachrichtigung bei schon offenem Dashboard → zur Mail springen. */
export const onOpenRequest = (handler: (url: string) => void): void => {
  if (native) {
    window.addEventListener("buehnenpost:open", (e) => handler((e as CustomEvent<string>).detail));
    return;
  }
  if (!supported()) return;
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "open" && typeof e.data.url === "string") handler(e.data.url);
  });
};
