/** Datenformen für Sperrfrist und Beitrags-Aktualisierung – gemeinsam für Server und Dashboard. */

export type Embargo = {
  /** Ende in der Zeitzone der Redaktion, „2026-11-14T10:00“; null: kein Datum erkannt */
  until: string | null;
  /** Stelle aus der Mail, zum Nachlesen */
  text: string;
  /** gilt noch – ohne erkanntes Datum immer true, weil niemand weiß, ob sie vorbei ist */
  active: boolean;
};

/** „bis 14.11.2026, 10:00 Uhr“ bzw. „ohne erkennbares Datum“ */
export const embargoLabel = ({ until }: Pick<Embargo, "until">): string => {
  if (!until) return "ohne erkennbares Datum";
  const [date, time] = until.split("T");
  return `bis ${date!.split("-").reverse().join(".")}, ${time} Uhr`;
};

export type Replacement = { old: string; new: string };
export type UpdateProposal = { note_html: string; replacements: Replacement[]; reason: string };

/** Beitrag, wie er beim Erstellen der Aktualisierung in WordPress stand */
export type EditablePost = { id: number; title: string; link: string; content: string; /** Stand laut WordPress */ modified: string };
export type PostUpdate = UpdateProposal & { post: EditablePost };
/** fürs Dashboard: dazu das Ergebnis und was zu prüfen ist */
export type PostUpdateView = PostUpdate & {
  result: string;
  /** Textstellen, die nicht genau einmal vorkommen – sie werden nicht ersetzt */
  skipped: string[];
  /** Termine, die weder in der Mail noch im bisherigen Beitrag stehen */
  unknownDates: string[];
};
