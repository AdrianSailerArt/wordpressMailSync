/** Ablauflogik: automatische Läufe sowie Vorschau/Veröffentlichen/Überspringen aus dem Dashboard. */

import type { Config } from "./config.ts";
import type { LogKind, Store } from "./db.ts";
import { createAlerts, type Alerts, type Notice } from "./alerts.ts";
import { embargoLabel, type EditablePost, type Embargo, type PostUpdateView } from "../shared/editorial.ts";
import type { SeoFields, SeoPost, SeoProposal } from "../shared/seo.ts";
import { findEmbargo } from "./embargo.ts";
import { fingerprint, groupDuplicates, isDuplicate } from "./duplicates.ts";
import type { ImageInfo, MailImages, VideoInfo } from "./images.ts";
import { originalMail, renderMailHtml, type OriginalMail } from "./mail-view.ts";
import { DONE_FLAG, SKIPPED_FLAG, looksRelevant, type ImageAttachment, type MailboxStatus, type PressMail } from "./mail.ts";
import type { LlmTask } from "./llm-task.ts";
import { updateTask, updateView, UpdateEditSchema } from "./post-update.ts";
import { seoTask, SeoEditSchema } from "./seo-title.ts";
import { socialTask } from "./social.ts";
import type { Ranker } from "./suggestion-ranking.ts";
import { CancelledError, cleanArticle, type Article } from "./rewrite.ts";
import { mediaIdOf, type InlineImage, type PostImage, type WpCategory, type WpMedia, type WpPost } from "./wordpress.ts";

/** Schnittstellen statt Klassen, damit die Tests Fakes einsetzen können. */
export type Deps = {
  mailbox: {
    candidates(done?: Set<string>): Promise<PressMail[]>;
    get(uid: number): Promise<PressMail | null>;
    mark(uid: number, flag: typeof DONE_FLAG | typeof SKIPPED_FLAG): Promise<void>;
    /** in den Papierkorb verschieben; false, wenn die Mail nicht mehr da ist */
    delete(uid: number, messageId: string): Promise<boolean>;
    status?(): MailboxStatus[];
  };
  wordpress: {
    postsToday(): Promise<number>;
    slugExists(slug: string): Promise<boolean>;
    /** Kategorien der Website fürs Dashboard (fehlt in der Demo) */
    categories?(): Promise<WpCategory[]>;
    createPost(
      article: Article, featured?: PostImage, inline?: InlineImage[], videos?: { video: VideoInfo; thumbnail: ImageAttachment | null }[],
    ): Promise<{ id: number; link: string }>;
    /** Mediathek durchsuchen / passende Bilder finden / einzelnes Bild (fehlt in der Demo) */
    searchMedia?(search?: string, page?: number): Promise<{ items: WpMedia[]; total: number; pages: number }>;
    suggestMedia?(article: Pick<Article, "title" | "tags" | "focus_keyword">): Promise<WpMedia[]>;
    media?(id: number): Promise<WpMedia | null>;
    /** veröffentlichte Beiträge finden, zum Verlinken oder Aktualisieren (fehlt in manchen Tests) */
    searchPosts?(search: string): Promise<WpPost[]>;
    suggestPosts?(article: Pick<Article, "title" | "tags" | "focus_keyword">): Promise<WpPost[]>;
    editablePost?(id: number): Promise<EditablePost>;
    updateContent?(id: number, content: string): Promise<{ id: number; link: string }>;
    /** SEO-Felder eines veröffentlichten Beitrags (fehlt in manchen Tests) */
    seoPost?(link: string): Promise<SeoPost>;
    updateSeo?(id: number, fields: SeoFields): Promise<{ id: number; link: string }>;
  };
  rewriter: { rewrite(mail: PressMail): Promise<Article>; compose?<T>(task: LlmTask<T>): Promise<T>; cancel?(): boolean };
  images: {
    collect(mail: PressMail): Promise<MailImages>;
    read(mail: Pick<PressMail, "messageId">, id: string): Promise<(ImageInfo & { data: Buffer }) | null>;
    videoThumbnail(video: VideoInfo): Promise<ImageAttachment | null>;
    /** eigenes Bild hochladen / wieder entfernen (fehlt in manchen Tests) */
    add?(mail: PressMail, file: ImageAttachment): Promise<{ images: MailImages; image: ImageInfo }>;
    remove?(mail: PressMail, id: string): Promise<MailImages>;
  };
  notifier?: { notify(n: Notice): Promise<void> };
  store: Store;
};

/** Höchstens so viele Mails prüft ein Vorschlags-Lauf, bevor er aufgibt (lokale Modelle sind langsam). */
const MAX_SUGGEST_ATTEMPTS = 5;
/** Jeder dritte Vorschlag geht nach Eingang statt nach Erfolg, damit unbekannte Bands nicht untergehen */
const BY_ARRIVAL_EVERY = 3;
const SUGGEST_COUNT = "suggest_count";
/** So lange merkt sich das Tool erledigte Mails, um spätere Dubletten aus anderen Postfächern zu erkennen. */
const FINGERPRINT_DAYS = 30;

export type DuplicateInfo = {
  uid: number;
  account: string;
  sender: string;
  subject: string;
  date: string;
};

export type MailSummary = {
  uid: number;
  subject: string;
  sender: string;
  date: string;
  snippet: string;
  images: number;
  prefilter: boolean;
  hasDraft: boolean;
  /** Entwurf ohne Musikbezug (z. B. Gaming) – darf veröffentlicht werden, das Dashboard warnt */
  noMusic: boolean;
  account: string;
  /** dieselbe Mail aus anderen Postfächern (oder doppelt im selben) */
  duplicates: DuplicateInfo[];
  /** Sperrfrist aus der Mail, auch wenn sie schon vorbei ist */
  embargo: Embargo | null;
};

export type SuggestResult = {
  suggested: { uid: number; title: string } | null;
  skipped: number;
  message: string;
};

/** Testlauf: zeigt, welche Beiträge entstehen würden – veröffentlicht und markiert nichts. */
export type RunResult = {
  skipped: number;
  previews: Article[];
  message: string;
};

export class Pipeline {
  private queue: Promise<unknown> = Promise.resolve();
  /** UID → Message-ID, damit Bildanfragen nicht jedes Mal das Postfach abfragen müssen */
  private keys = new Map<number, string>();
  /** Hauptmail → ihre Dubletten aus dem letzten Abruf; werden beim Erledigen mit markiert */
  private dupes = new Map<number, PressMail[]>();
  /** Veröffentlichte Mail → alle Exemplare, für das Löschen danach (sie können schon verschoben sein) */
  private published = new Map<number, Pick<PressMail, "uid" | "messageId" | "subject">[]>();
  busy = false;
  /** Bewertung nach Statistik; null: zu wenige Daten */
  private ranker?: () => Promise<Ranker | null>;

  readonly alerts: Alerts;

  constructor(private cfg: Config, private deps: Deps) {
    this.alerts = createAlerts(
      async (n) => this.deps.notifier?.notify(n),
      (err) => this.log("error", "", `Benachrichtigung fehlgeschlagen: ${err}`),
    );
  }

  /** Die Statistik braucht selbst die Pipeline-Daten und wird deshalb nachträglich angeschlossen */
  useRanker(ranker: () => Promise<Ranker | null>) {
    this.ranker = ranker;
  }

  private embargo(mail: PressMail): Embargo | null {
    return findEmbargo(mail, this.cfg.limits.timezone);
  }

  /** Laufende Generierung abbrechen (Knopf im Dashboard); false, wenn gerade nichts geschrieben wird. */
  cancel(): boolean {
    return this.deps.rewriter.cancel?.() ?? false;
  }

  /** Alle Aktionen nacheinander ausführen – Zeitplan und Dashboard dürfen sich nicht überholen. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(async () => {
      this.busy = true;
      try {
        return await fn();
      } finally {
        this.busy = false;
      }
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Mail samt Dubletten als erledigt merken: IMAP-Markierung (falls möglich) und lokale Datenbank. */
  private async markMail(mail: PressMail, flag: typeof DONE_FLAG | typeof SKIPPED_FLAG) {
    const copies = [mail, ...(this.dupes.get(mail.uid) ?? [])];
    if (flag === DONE_FLAG) this.published.set(mail.uid, copies.map(({ uid, messageId, subject }) => ({ uid, messageId, subject })));
    for (const m of copies) {
      this.deps.store.markProcessed(m.messageId, flag === DONE_FLAG ? "done" : "skipped");
      this.deps.store.saveFingerprint(fingerprint(m), m.subject);
      this.deps.store.deleteDraft(m.uid);
      await this.deps.mailbox.mark(m.uid, flag);
    }
    this.dupes.delete(mail.uid);
  }

  private log(kind: LogKind, subject = "", detail = "", link = "") {
    this.deps.store.log(kind, subject, detail, link);
  }

  /** Nicht erreichbare Postfächer melden – je Postfach einmal, bis es wieder geht. */
  private reportMailboxes() {
    for (const { nr, name, error } of this.mailboxStatus()) {
      const tag = `postfach-${nr ?? name}`;
      if (error) this.alerts.problem({ title: "Postfach nicht erreichbar", body: `${name}: ${error}`, url: "/#einstellungen", tag });
      else this.alerts.resolved(tag);
    }
  }

  /** heute veröffentlichte Beiträge – nur zur Anzeige */
  postsToday(): Promise<number> {
    return this.deps.wordpress.postsToday();
  }

  mailboxStatus(): MailboxStatus[] {
    return this.deps.mailbox.status?.() ?? [];
  }

  /**
   * Offene Mails aller Postfächer, Dubletten zusammengefasst (nur die Hauptmail kommt zurück).
   * Mails, die einer bereits erledigten gleichen, werden gleich mit erledigt.
   */
  private async candidates(): Promise<PressMail[]> {
    const mails = await this.deps.mailbox.candidates(this.deps.store.processedIds()).finally(() => this.reportMailboxes());
    for (const m of mails) this.keys.set(m.uid, m.messageId);

    const handled = this.deps.store.fingerprints(FINGERPRINT_DAYS);
    const open: PressMail[] = [];
    for (const mail of mails) {
      const print = fingerprint(mail);
      const earlier = handled.find((h) => isDuplicate(print, h));
      if (!earlier) {
        open.push(mail);
        continue;
      }
      this.deps.store.markProcessed(mail.messageId, "skipped");
      this.deps.store.deleteDraft(mail.uid);
      await this.deps.mailbox.mark(mail.uid, SKIPPED_FLAG);
      this.log("skipped", mail.subject, `Dublette${mail.account ? ` aus ${mail.account}` : ""} – schon bearbeitet: „${earlier.subject}“`);
    }

    const drafts = this.deps.store.draftUids();
    const groups = groupDuplicates(open, (m) => drafts.has(m.uid));
    this.dupes = new Map(groups.filter((g) => g.duplicates.length).map((g) => [g.mail.uid, g.duplicates]));
    return groups.map((g) => g.mail);
  }

  async listMails(): Promise<MailSummary[]> {
    const drafts = this.deps.store.draftUids();
    return (await this.candidates()).map((m) => ({
      uid: m.uid,
      subject: m.subject,
      sender: m.sender,
      date: m.date,
      snippet: m.body.slice(0, 280),
      images: m.images.length + (m.imageUrls?.length ?? 0),
      prefilter: looksRelevant(m),
      hasDraft: drafts.has(m.uid),
      noMusic: drafts.has(m.uid) && this.deps.store.getDraft(m.uid)?.music === false,
      account: m.account ?? "",
      duplicates: (this.dupes.get(m.uid) ?? []).map((d) => ({ uid: d.uid, account: d.account ?? "", sender: d.sender, subject: d.subject, date: d.date })),
      embargo: this.embargo(m),
    }));
  }

  /** Entwurf aus dem Cache oder frisch von Claude. */
  private async draftFor(mail: PressMail, refresh = false): Promise<Article> {
    const cached = refresh ? null : this.deps.store.getDraft(mail.uid);
    // Regeln (Link-Filter, nicht gendern …) auch auf ältere Entwürfe anwenden
    if (cached) return cleanArticle(cached, this.cfg.wp.categories);
    const article = await this.deps.rewriter.rewrite(mail);
    this.deps.store.saveDraft(mail.uid, article);
    return article;
  }

  private async mustGet(uid: number): Promise<PressMail> {
    const mail = await this.deps.mailbox.get(uid);
    if (!mail) throw new Error(`Mail ${uid} nicht gefunden`);
    this.keys.set(uid, mail.messageId);
    return mail;
  }

  /** Bilder einer Mail fürs Dashboard (beim ersten Mal werden verlinkte Bilder geladen). */
  async images(uid: number): Promise<MailImages> {
    return this.deps.images.collect(await this.mustGet(uid));
  }

  /**
   * Eigenes Bild hinzufügen. featured: gleich als Beitragsbild in den Entwurf übernehmen (falls es einen gibt).
   * Gibt die neue Bildliste und den Entwurf zurück.
   */
  async addImage(uid: number, file: ImageAttachment, featured = true): Promise<{ images: MailImages; image: ImageInfo; article: Article | null }> {
    const mail = await this.mustGet(uid);
    if (!this.deps.images.add) throw new Error("Bilder hochladen ist hier nicht möglich");
    const { images, image } = await this.deps.images.add(mail, file);
    let article = this.deps.store.getDraft(uid);
    if (article && featured) {
      article = { ...article, featured_image: image.id };
      this.deps.store.saveDraft(uid, article);
    }
    return { images, image, article };
  }

  /** Eigenes Bild entfernen – war es Beitrags- oder Textbild, fällt es aus dem Entwurf */
  async removeImage(uid: number, id: string): Promise<{ images: MailImages; article: Article | null }> {
    const mail = await this.mustGet(uid);
    if (!this.deps.images.remove) throw new Error("Bilder entfernen ist hier nicht möglich");
    const images = await this.deps.images.remove(mail, id);
    let article = this.deps.store.getDraft(uid);
    if (article && (article.featured_image === id || article.inline_images.includes(id))) {
      const { [id]: _, ...positions } = article.inline_positions ?? {};
      article = { ...article, featured_image: article.featured_image === id ? "" : article.featured_image, inline_images: article.inline_images.filter((i) => i !== id), inline_positions: positions };
      this.deps.store.saveDraft(uid, article);
    }
    return { images, article };
  }

  async image(uid: number, id: string): Promise<(ImageInfo & { data: Buffer }) | null> {
    const messageId = this.keys.get(uid) ?? (await this.mustGet(uid)).messageId;
    return this.deps.images.read({ messageId }, id);
  }

  /** Videos laut Entwurf (Standard: erstes Video der Mail) samt Vorschaubild für die cookiefreie Einbindung. */
  private async pickVideos(mail: PressMail, article: Article) {
    const { videos } = await this.deps.images.collect(mail);
    const ids = article.videos ?? videos.slice(0, 1).map((v) => v.id);
    const chosen = ids.map((id) => videos.find((v) => v.id === id)).filter((v): v is VideoInfo => !!v);
    return Promise.all(chosen.map(async (video) => ({ video, thumbnail: await this.deps.images.videoThumbnail(video) })));
  }

  /**
   * Passende Bilder aus der WordPress-Mediathek für den Entwurf (nach Tags/Keyword) – plus die schon
   * gewählten, damit das Dashboard sie zeigen kann, auch wenn sie nicht mehr zu den Treffern gehören.
   */
  async mediaSuggestions(uid: number): Promise<{ items: WpMedia[]; selected: WpMedia[]; available: boolean }> {
    const wp = this.deps.wordpress;
    if (!wp.suggestMedia) return { items: [], selected: [], available: false };
    const article = this.deps.store.getDraft(uid);
    if (!article) return { items: [], selected: [], available: true };
    const items = await wp.suggestMedia(article);
    const chosen = [article.featured_image, ...article.inline_images]
      .map(mediaIdOf).filter((id): id is number => id !== null && !items.some((m) => m.id === id));
    const selected = wp.media ? (await Promise.all([...new Set(chosen)].map((id) => wp.media!(id)))).filter((m): m is WpMedia => !!m) : [];
    return { items, selected, available: true };
  }

  /** Freie Suche in der Mediathek */
  async searchMedia(search: string, page = 1): Promise<{ items: WpMedia[]; total: number; pages: number }> {
    if (!this.deps.wordpress.searchMedia) throw new Error("Mediathek ist hier nicht verfügbar");
    return this.deps.wordpress.searchMedia(search, page);
  }

  /** Passende veröffentlichte Beiträge zum Entwurf – zum Verlinken oder Aktualisieren */
  async relatedPosts(uid: number): Promise<{ items: WpPost[]; available: boolean }> {
    const article = this.deps.store.getDraft(uid);
    if (!this.deps.wordpress.suggestPosts) return { items: [], available: false };
    return { items: article ? await this.deps.wordpress.suggestPosts(article) : [], available: true };
  }

  async searchPosts(search: string): Promise<WpPost[]> {
    if (!this.deps.wordpress.searchPosts) throw new Error("Beiträge suchen ist hier nicht möglich");
    return this.deps.wordpress.searchPosts(search);
  }

  private compose<T>(task: LlmTask<T>): Promise<T> {
    if (!this.deps.rewriter.compose) throw new Error("Das Sprachmodell ist hier nicht verfügbar");
    return this.deps.rewriter.compose(task);
  }

  /** Social-Media-Texte zum gespeicherten Entwurf schreiben und dort ablegen */
  social(uid: number): Promise<Article> {
    return this.exclusive(async () => {
      const draft = this.deps.store.getDraft(uid);
      if (!draft?.relevant) throw new Error("Zu dieser Mail gibt es noch keinen Entwurf");
      const social = await this.compose(socialTask(draft));
      // während des Schreibens kann der Entwurf gespeichert worden sein – nur die Texte ergänzen
      const article = { ...(this.deps.store.getDraft(uid) ?? draft), social };
      this.deps.store.saveDraft(uid, article);
      return article;
    });
  }

  // ---- veröffentlichten Beitrag aktualisieren statt neu schreiben

  private today() {
    return new Intl.DateTimeFormat("de-DE", { timeZone: this.cfg.limits.timezone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
  }

  /** Begonnene Aktualisierung zu einer Mail, samt Vorschau des Ergebnisses */
  async postUpdate(uid: number): Promise<PostUpdateView | null> {
    const update = this.deps.store.getPostUpdate(uid);
    return update && updateView(update, await this.mustGet(uid), this.today());
  }

  /** Vom Modell vorschlagen lassen, was sich am Beitrag ändert – verändert noch nichts in WordPress */
  createPostUpdate(uid: number, postId: number): Promise<PostUpdateView> {
    return this.exclusive(async () => {
      if (!this.deps.wordpress.editablePost) throw new Error("Beiträge aktualisieren ist hier nicht möglich");
      const mail = await this.mustGet(uid);
      const post = await this.deps.wordpress.editablePost(postId);
      const update = { post, ...(await this.compose(updateTask(mail, post))) };
      this.deps.store.savePostUpdate(uid, update);
      return updateView(update, mail, this.today());
    });
  }

  async savePostUpdate(uid: number, input: unknown): Promise<PostUpdateView> {
    const mail = await this.mustGet(uid);
    const stored = this.deps.store.getPostUpdate(uid);
    if (!stored) throw new Error("Zu dieser Mail gibt es keine Aktualisierung");
    const update = { ...stored, ...UpdateEditSchema.parse(input) };
    this.deps.store.savePostUpdate(uid, update);
    return updateView(update, mail, this.today());
  }

  discardPostUpdate(uid: number) {
    this.deps.store.deletePostUpdate(uid);
  }

  /** Freigabe der Aktualisierung durch den Benutzer – wie publish() der einzige Weg nach WordPress */
  publishPostUpdate(uid: number): Promise<{ id: number; link: string }> {
    return this.exclusive(async () => {
      const wp = this.deps.wordpress;
      const mail = await this.mustGet(uid);
      const stored = this.deps.store.getPostUpdate(uid);
      if (!stored || !wp.editablePost || !wp.updateContent) throw new Error("Zu dieser Mail gibt es keine Aktualisierung");
      const { result } = updateView(stored, mail, this.today());
      if (result === stored.post.content) throw new Error("Die Aktualisierung ändert nichts am Beitrag");
      const current = await wp.editablePost(stored.post.id);
      if (current.content !== stored.post.content) {
        throw new Error("Der Beitrag wurde inzwischen in WordPress geändert. Bitte die Aktualisierung neu erstellen, damit nichts überschrieben wird.");
      }
      const post = await wp.updateContent(stored.post.id, result);
      await this.markMail(mail, DONE_FLAG);
      this.log("updated", stored.post.title, `${mail.subject}${this.embargoNote(mail)}`, post.link);
      this.alerts.info({ title: "Beitrag aktualisiert", body: stored.post.title, url: post.link, tag: `beitrag-${post.id}` });
      return post;
    });
  }

  // ---- SEO-Titel veröffentlichter Beiträge

  /** Vorschläge für Titel und Beschreibung bei Google – ändert noch nichts in WordPress */
  seoProposal(link: string, queries: string[]): Promise<SeoProposal> {
    return this.exclusive(async () => {
      if (!this.deps.wordpress.seoPost) throw new Error("SEO-Titel ändern ist hier nicht möglich");
      const post = await this.deps.wordpress.seoPost(link);
      return { post, queries, ...(await this.compose(seoTask(post, queries))) };
    });
  }

  /** Freigabe des neuen SEO-Titels durch den Benutzer */
  publishSeo(input: unknown): Promise<{ id: number; link: string }> {
    return this.exclusive(async () => {
      const wp = this.deps.wordpress;
      if (!wp.seoPost || !wp.updateSeo) throw new Error("SEO-Titel ändern ist hier nicht möglich");
      const parsed = SeoEditSchema.safeParse(input);
      if (!parsed.success) throw new Error(parsed.error.issues[0]!.message);
      const { link, previous, ...fields } = parsed.data;
      const post = await wp.seoPost(link);
      const differs = (a: SeoFields, b: SeoFields) => a.seo_title !== b.seo_title || a.meta_description !== b.meta_description;
      if (differs(post, previous)) throw new Error("Titel oder Beschreibung wurden inzwischen in WordPress geändert. Bitte neue Vorschläge holen.");
      if (!differs(post, fields)) throw new Error("Titel und Beschreibung sind unverändert");
      const saved = await wp.updateSeo(post.id, fields);
      // der alte Titel steht im Verlauf, damit er sich zurückholen lässt
      this.log("updated", post.title, `SEO-Titel: „${fields.seo_title}“ (vorher: „${post.shown}“)`, saved.link);
      return saved;
    });
  }

  /** Vermerk für den Verlauf, wenn trotz laufender Sperrfrist freigegeben wurde */
  private embargoNote(mail: PressMail) {
    const embargo = this.embargo(mail);
    return embargo?.active ? ` · trotz Sperrfrist ${embargoLabel(embargo)}` : "";
  }

  /** Beitragsbild und Bilder im Text gemäß Auswahl im Entwurf (Standard: größtes Bild als Thumbnail). */
  private async pickImages(mail: PressMail, article: Article): Promise<{ featured?: PostImage; inline: InlineImage[] }> {
    const { images } = await this.deps.images.collect(mail);
    // automatisch = größtes Bild aus der Mail; eigene Uploads nur, wenn ausdrücklich gewählt
    const auto = this.cfg.wp.featuredImage ? images.find((i) => i.origin !== "eigenes")?.id : undefined;
    const featuredId = article.featured_image === "none" ? undefined : article.featured_image || auto;
    const load = async (id: string): Promise<PostImage | undefined> => {
      // aus der Mediathek: nur verknüpfen, nicht noch einmal hochladen
      const mediaId = mediaIdOf(id);
      if (mediaId !== null) return { mediaId };
      const img = await this.deps.images.read(mail, id);
      return img ? { filename: img.filename, contentType: img.contentType, data: img.data } : undefined;
    };
    const featured = featuredId ? await load(featuredId) : undefined;
    // jedes Bild an seiner Stelle; ohne Angabe nach dem ersten Absatz (wie früher)
    const positions = article.inline_positions ?? {};
    const inline = (await Promise.all(article.inline_images.map(async (id) => {
      const image = await load(id);
      return image ? { image, after: positions[id] ?? 1 } : undefined;
    }))).filter((i): i is InlineImage => !!i);
    return { featured, inline };
  }

  /** Vollständige Original-Mail für die Vergleichsansicht im Dashboard. */
  async original(uid: number): Promise<OriginalMail> {
    return originalMail(await this.mustGet(uid));
  }

  /** Mail-HTML für die formatierte Ansicht (null bei reinen Text-Mails). */
  async originalHtml(uid: number, remoteImages = false): Promise<string | null> {
    const mail = await this.mustGet(uid);
    return mail.html ? renderMailHtml(mail, remoteImages) : null;
  }

  preview(uid: number, refresh = false): Promise<Article> {
    return this.exclusive(async () => {
      const mail = await this.mustGet(uid);
      const fresh = refresh || !this.deps.store.getDraft(uid);
      const article = await this.draftFor(mail, refresh);
      // Schreiben dauert bis zu einer Minute – wer solange woanders ist, erfährt so, dass der Entwurf fertig ist
      if (fresh && article.relevant) {
        this.alerts.info({ title: "Entwurf fertig", body: article.title, url: `/?mail=${uid}`, tag: `vorschlag-${uid}` });
      }
      return article;
    });
  }

  /** Kategorien aus WordPress samt Zuordnung der Modell-Kategorien (WP_CATEGORIES) zu ihren Slugs */
  async categories(): Promise<{ categories: WpCategory[]; defaults: Record<string, string> }> {
    const categories = (await this.deps.wordpress.categories?.()) ?? [];
    return { categories, defaults: this.cfg.wp.categorySlugs };
  }

  saveDraft(uid: number, article: Article): Article {
    const cleaned = cleanArticle({ ...article, relevant: true }, this.cfg.wp.categories);
    this.deps.store.saveDraft(uid, cleaned);
    return cleaned;
  }

  skip(uid: number): Promise<void> {
    return this.exclusive(async () => {
      const mail = await this.mustGet(uid);
      await this.markMail(mail, SKIPPED_FLAG);
      this.log("skipped", mail.subject, "manuell übersprungen");
    });
  }

  /** Mail samt Dubletten in den Papierkorb verschieben – aus der Liste oder nach dem Veröffentlichen. */
  deleteMail(uid: number): Promise<void> {
    return this.exclusive(async () => {
      const published = this.published.get(uid);
      const open = published ? [] : [await this.mustGet(uid), ...(this.dupes.get(uid) ?? [])];
      const copies = published ?? open;
      // Hauptmail zuletzt: scheitert ein Exemplar, bleibt sie in der Liste und das Löschen lässt sich wiederholen
      let deleted = 0;
      for (const m of copies.toReversed()) if (await this.deps.mailbox.delete(m.uid, m.messageId)) deleted++;
      if (!deleted) throw new Error("Die Mail wurde im Postfach nicht mehr gefunden");

      // wie beim Überspringen merken, damit später eintreffende Dubletten nicht wieder auftauchen
      for (const m of open) {
        this.deps.store.markProcessed(m.messageId, "skipped");
        this.deps.store.saveFingerprint(fingerprint(m), m.subject);
        this.deps.store.deleteDraft(m.uid);
      }
      this.dupes.delete(uid);
      this.published.delete(uid);
      this.log("deleted", copies[0]!.subject, `in den Papierkorb verschoben${deleted > 1 ? ` (${deleted} Exemplare)` : ""}`);
    });
  }

  private async publishMail(mail: PressMail, draft: Article): Promise<{ id: number; link: string }> {
    // Regeln (z. B. „nicht gendern“) auch auf ältere oder von Hand bearbeitete Entwürfe anwenden
    const article = cleanArticle(draft, this.cfg.wp.categories);
    const { featured, inline } = await this.pickImages(mail, article);
    const post = await this.deps.wordpress.createPost(article, featured, inline, await this.pickVideos(mail, article));
    await this.markMail(mail, DONE_FLAG);
    this.log("published", article.title, `${mail.subject}${article.music === false ? " · ohne Musikbezug" : ""}${this.embargoNote(mail)}`, post.link);
    const title = { draft: "Als Entwurf in WordPress gespeichert", pending: "Zur Prüfung an WordPress geschickt" }[this.cfg.wp.status as string];
    this.alerts.info({ title: title ?? "Beitrag veröffentlicht", body: article.title, url: post.link, tag: `beitrag-${post.id}` });
    return post;
  }

  /**
   * Der einzige Weg nach WordPress: Freigabe eines Entwurfs durch den Benutzer im Dashboard.
   * Bühnenpost veröffentlicht nie von selbst – kein Zeitplan, kein Lauf ruft das auf.
   */
  publish(uid: number): Promise<{ id: number; link: string }> {
    return this.exclusive(async () => {
      const mail = await this.mustGet(uid);
      const article = await this.draftFor(mail);
      if (!article.relevant) throw new Error(`Claude hält die Mail nicht für relevant: ${article.reason}`);
      if (await this.deps.wordpress.slugExists(article.slug)) throw new Error(`Slug „${article.slug}“ existiert bereits`);
      // ohne Musikbezug ist erlaubt – das Dashboard hat vorher gewarnt; im Verlauf vermerkt
      return this.publishMail(mail, article);
    });
  }

  /** Offene Mails in der Reihenfolge, in der sie vorgeschlagen werden; `reason` nur bei Auswahl nach Erfolg */
  private async inSuggestOrder(mails: PressMail[]): Promise<{ mail: PressMail; reason: string }[]> {
    const byArrival = mails.map((mail) => ({ mail, reason: "" }));
    const count = Number(this.deps.store.getSetting(SUGGEST_COUNT) ?? 0);
    if (mails.length < 2 || !this.ranker || !this.cfg.limits.rankSuggestions || count % BY_ARRIVAL_EVERY === BY_ARRIVAL_EVERY - 1) return byArrival;
    // die Statistik ist nur eine Hilfe: antwortet sie nicht, geht es nach Eingang weiter
    const rank = await this.ranker().catch((err) => {
      console.error(`[Vorschlag] Statistik nicht verfügbar, Reihenfolge nach Eingang: ${err}`);
      return null;
    });
    if (!rank) return byArrival;
    return mails.map((mail) => ({ mail, ...rank(mail) })).sort((a, b) => b.score - a.score).map(({ mail, reason }) => ({ mail, reason }));
  }

  /**
   * Automatischer Vorschlag: nächste Musik-Mail ohne Entwurf umschreiben, Bilder vorladen und
   * per Push benachrichtigen. Veröffentlicht nichts.
   */
  suggest(): Promise<SuggestResult> {
    return this.exclusive(async () => {
      const result: SuggestResult = { suggested: null, skipped: 0, message: "" };
      const drafts = this.deps.store.draftUids();
      const open = (await this.candidates()).filter((m) => !drafts.has(m.uid) && looksRelevant(m));

      for (const { mail, reason } of (await this.inSuggestOrder(open)).slice(0, MAX_SUGGEST_ATTEMPTS)) {
        const article = await this.draftFor(mail);
        if (!article.relevant) {
          result.skipped++;
          await this.markMail(mail, SKIPPED_FLAG);
          this.log("skipped", mail.subject, `nicht relevant: ${article.reason}`);
          continue;
        }
        // News ohne Musikbezug: Entwurf bleibt im Postfach (mit Warnung), aber kein Vorschlag per Benachrichtigung
        if (article.music === false) {
          result.skipped++;
          continue;
        }
        const { images } = await this.deps.images.collect(mail);
        result.suggested = { uid: mail.uid, title: article.title };
        this.log("suggested", article.title, `${mail.subject} · ${images.length} Bild${images.length === 1 ? "" : "er"}${reason ? ` · ${reason}` : ""}`);
        this.deps.store.setSetting(SUGGEST_COUNT, String(Number(this.deps.store.getSetting(SUGGEST_COUNT) ?? 0) + 1));
        const embargo = this.embargo(mail);
        this.alerts.info({ title: "Neuer Vorschlag", body: embargo?.active ? `${article.title} – Sperrfrist ${embargoLabel(embargo)}` : article.title, url: `/?mail=${mail.uid}`, tag: `vorschlag-${mail.uid}` });
        break;
      }

      result.message = result.suggested
        ? `Vorschlag erstellt: ${result.suggested.title}`
        : open.length ? `Kein passender Vorschlag unter ${Math.min(open.length, MAX_SUGGEST_ATTEMPTS)} Mails` : "Keine offenen Musik-Mails";
      return result;
    });
  }

  /**
   * Testlauf: für höchstens `perRun` offene Mails Entwürfe schreiben und zeigen. Veröffentlicht nichts und
   * markiert nichts – freigegeben wird jeder Beitrag einzeln über publish().
   */
  run(): Promise<RunResult> {
    return this.exclusive(async () => {
      const result: RunResult = { skipped: 0, previews: [], message: "" };
      try {
        for (const mail of await this.candidates()) {
          if (result.previews.length >= this.cfg.limits.perRun) break;
          if (!looksRelevant(mail)) {
            result.skipped++;
            continue;
          }
          const article = await this.draftFor(mail);
          if (!article.relevant || (await this.deps.wordpress.slugExists(article.slug))) {
            result.skipped++;
            continue;
          }
          result.previews.push(article);
        }
        result.message = `${result.previews.length} Entwurf/Entwürfe als Vorschau erzeugt, ${result.skipped} übersprungen – veröffentlicht wird nur, was du freigibst`;
        return result;
      } catch (err) {
        // abgebrochen ist kein Fehler – die Mail bleibt unbearbeitet und kommt beim nächsten Lauf wieder
        if (err instanceof CancelledError) result.message = "Lauf abgebrochen";
        else this.log("error", "", String(err));
        throw err;
      }
    });
  }
}
