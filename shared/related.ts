/** Block „Mehr zum Thema“ mit Links auf eigene Beiträge – gemeinsam für Veröffentlichen und Vorschau. */

export type InternalLink = { url: string; title: string };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const relatedHtml = (links: InternalLink[]): string =>
  links.length
    ? `\n<h2>Mehr zum Thema</h2>\n<ul>${links.map((l) => `<li><a href="${escape(l.url)}">${escape(l.title)}</a></li>`).join("")}</ul>`
    : "";

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** Nur Links auf die eigene Website */
export const ownLinks = (links: InternalLink[], site: string): InternalLink[] =>
  links.filter((l) => /^https?:/i.test(l.url) && host(l.url) !== "" && host(l.url) === host(site));
