import type { BotRating } from "./api";

/** Einschätzung einer Herkunft nach Ampel: Text und Farbe des Etiketts */
export const RATING_LABEL: Record<BotRating, string> = {
  suspicious: "Vermutlich Bots", notable: "Auffällig", normal: "Unauffällig", unknown: "Zu wenig Daten",
};
export const RATING_BADGE: Record<BotRating, string> = {
  suspicious: "badge-rose", notable: "badge-amber", normal: "badge-green", unknown: "",
};
