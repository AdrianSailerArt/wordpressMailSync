/** Ein einzelner Auftrag ans Sprachmodell außerhalb des Beitragsschreibens (Social-Texte, Aktualisierung, SEO-Titel). */
export type LlmTask<T> = {
  name: "social" | "update" | "seo";
  system: string;
  user: string;
  schema: object;
  parse: (raw: unknown) => T;
};
