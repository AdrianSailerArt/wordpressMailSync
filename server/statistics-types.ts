/** Datenform des Bereichs „Statistik“ – gemeinsam für Server und Dashboard, deshalb ohne Importe. */

export const STATISTICS_RANGES = [7, 30, 90] as const;
export type StatisticsRange = (typeof STATISTICS_RANGES)[number];

/**
 * Einschätzung einer Herkunft: suspicious = vermutlich Bots, notable = teils auffällig,
 * normal = unauffällig, unknown = zu wenige Sitzungen oder keine Daten aus Google Analytics.
 */
export type BotRating = "suspicious" | "notable" | "normal" | "unknown";

export type TrafficSignals = {
  sessions: number;
  /** Anteil aktiver Sitzungen, 0–1 */
  engagement: number;
  /** durchschnittliche Dauer in Sekunden */
  duration: number;
  /** Anteil Direktzugriffe, 0–1; null: nicht abgefragt (Städte) */
  direct: number | null;
};

export type CountryStat = {
  /** ISO 3166-1 alpha-2 */
  code: string;
  views: number;
  rating: BotRating;
  /** Begründung in Worten */
  reasons: string[];
  signals: TrafficSignals | null;
};

export type SuspiciousCity = { code: string; city: string; signals: TrafficSignals; dataCenter: boolean };

export type SearchStat = { clicks: number; impressions: number; position: number };

export type DayStat = {
  date: string;
  views: number;
  /** davon aus Ländern mit vermutlich automatischen Zugriffen; null: keine Einschätzung möglich */
  suspicious: number | null;
};

export type PostStat = {
  title: string;
  link: string;
  publishedAt: string;
  /** null: nicht in der Liste von Jetpack, also höchstens `viewsFloor` */
  views: number | null;
  /** Aufrufe laut Google Analytics ohne Länder mit vermutlichen Bots; null: keine Daten aus Analytics */
  realViews: number | null;
  /** durchschnittliche Besuchsdauer in Sekunden, ohne Bots; null: keine echten Besuche */
  duration: number | null;
  search: SearchStat | null;
  queries: string[];
};

export type StatisticsSource = "jetpack" | "search" | "analytics" | "wordpress";

export type Statistics = {
  range: StatisticsRange;
  from: string;
  to: string;
  fetchedAt: string;
  /** Quellen, die nicht geantwortet haben, mit Grund */
  errors: Partial<Record<StatisticsSource, string>>;
  days: DayStat[];
  totals: { views: number; suspicious: number | null; search: SearchStat | null };
  searchDays: ({ date: string } & SearchStat)[];
  countries: CountryStat[];
  cities: SuspiciousCity[];
  topPosts: { title: string; link: string; views: number }[];
  referrers: { name: string; views: number }[];
  queries: ({ query: string } & SearchStat)[];
  posts: PostStat[];
  viewsFloor: number;
};

/** Wert im Zeitraum, im gleich langen Zeitraum davor und ein Jahr früher (gleiche Wochentage) */
export type Comparison = { current: number; previous: number | null; lastYear: number | null };

/** snippet: gute Position, aber kaum Klicks · content: knapp hinter den ersten Treffern */
export type OpportunityKind = "snippet" | "content";
export type Opportunity = { query: string; title: string; link: string; kind: OpportunityKind } & SearchStat;

export type Mover = { title: string; link: string; clicks: number; previous: number };

/** Durchschnitt je Beitrag */
export type TopicStat = { name: string; posts: number; clicks: number; realViews: number | null };
export type SectionStat = { name: string; pages: number; clicks: number; impressions: number };
export type SourceStat = { name: string; ai: boolean; sessions: number; engaged: number };

export type Insights = {
  range: StatisticsRange;
  errors: Statistics["errors"];
  /** visits: aktive Sitzungen laut Google Analytics ohne Bot-Länder des jeweiligen Zeitraums */
  comparison: { visits: Comparison | null; clicks: Comparison | null; impressions: Comparison | null; position: Comparison | null };
  opportunities: Opportunity[];
  winners: Mover[];
  losers: Mover[];
  topics: TopicStat[];
  tags: TopicStat[];
  sections: SectionStat[];
  sources: SourceStat[];
  aiPages: { title: string; link: string; sessions: number }[];
  devices: ({ device: string } & SearchStat)[];
};

export type SpeedResult = {
  title: string;
  link: string;
  strategy: "mobile" | "desktop";
  /** 0–100 */
  score: number;
  /** größtes Element sichtbar, in Sekunden */
  lcp: number;
  /** Verschiebung des Layouts beim Laden */
  cls: number;
  measuredAt: string;
};
export type SpeedState = { results: SpeedResult[]; errors: string[] };
