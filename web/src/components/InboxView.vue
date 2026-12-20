<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { api, formatDate, type Article, type MailboxStatus, type MailImages, type MailSummary, type OriginalMail, type PostUpdateView, type Replacement, type SocialTexts as Texts, type Status, type WpPost } from "../api";
import { embargoLabel } from "../../../shared/editorial";
import { live } from "../llm";
import ArticleEditor from "./ArticleEditor.vue";
import LiveOutput from "./LiveOutput.vue";
import EmbargoNotice from "./article/EmbargoNotice.vue";
import PostUpdateEditor from "./article/PostUpdateEditor.vue";
import SocialTexts from "./article/SocialTexts.vue";
import Icon from "./Icon.vue";
import MailView from "./MailView.vue";

const props = defineProps<{ status: Status | null; openUid?: number | null }>();
const emit = defineEmits<{ changed: []; opened: [] }>();

const mails = ref<MailSummary[]>([]);
const mailboxes = ref<MailboxStatus[]>([]);
/** Postfach-Kennung nur zeigen, wenn es mehrere gibt */
const multi = computed(() => mailboxes.value.length > 1);
const failed = computed(() => mailboxes.value.filter((m) => m.error));
const duplicateCount = computed(() => mails.value.reduce((n, m) => n + m.duplicates.length, 0));
const loading = ref(true);
const error = ref("");
const selected = ref<MailSummary | null>(null);
const article = ref<Article | null>(null);
const original = ref<OriginalMail | null>(null);
const images = ref<MailImages | null>(null);
/** Aktualisierung eines veröffentlichten Beitrags statt eines neuen */
const postUpdate = ref<PostUpdateView | null>(null);
const filter = ref<"all" | "drafts">("all");

/** Gewähltes Postfach ("" = alle); bleibt im Browser gespeichert */
const ACCOUNT_KEY = "inbox-account";
const account = ref(readAccount());
function readAccount() {
  try {
    return localStorage.getItem(ACCOUNT_KEY) ?? "";
  } catch {
    return "";
  }
}
watch(account, (v) => {
  try {
    localStorage.setItem(ACCOUNT_KEY, v);
  } catch {
    // ohne Speicher gilt die Auswahl nur bis zum Neuladen
  }
});
/** Zusammengefasste Mails zählen für jedes Postfach, in dem ein Exemplar liegt */
const inAccount = (m: MailSummary, name: string) => !name || m.account === name || m.duplicates.some((d) => d.account === name);
// gespeichertes Postfach gibt es nicht mehr (umbenannt/entfernt) → alle zeigen
watch(mailboxes, (list) => {
  if (account.value && !list.some((b) => b.name === account.value)) account.value = "";
});
const accountMails = computed(() => mails.value.filter((m) => inAccount(m, account.value)));
const accountCount = (name: string) => mails.value.filter((m) => inAccount(m, name)).length;

const visible = computed(() => (filter.value === "drafts" ? accountMails.value.filter((m) => m.hasDraft) : accountMails.value));
const draftCount = computed(() => accountMails.value.filter((m) => m.hasDraft).length);
const busy = ref<"" | "preview" | "publish" | "skip" | "save" | "delete" | "social" | "update">("");
const notice = ref("");
const detail = ref<HTMLElement | null>(null);
/** Gerade veröffentlichte Mail, zu der noch die Frage „auch löschen?“ offen ist */
const published = ref<{ uid: number; subject: string; link: string; copies: number; updated: boolean; social?: Texts } | null>(null);
const publishedBox = ref<HTMLElement | null>(null);
const deletingUid = ref<number | null>(null);
/** Läuft für die ausgewählte Mail gerade das Modell (per Klick oder vom Zeitplan)? */
const liveRun = computed(() => (selected.value ? live.runs[selected.value.uid] ?? null : null));

async function load() {
  loading.value = true;
  try {
    ({ mails: mails.value, mailboxes: mailboxes.value } = await api.mails());
    error.value = "";
    // aus einer Benachrichtigung geöffnet → passende Mail direkt anzeigen
    const target = props.openUid && mails.value.find((m) => m.uid === props.openUid);
    if (target) {
      filter.value = "drafts";
      if (!inAccount(target, account.value)) account.value = "";
      emit("opened");
      select(target);
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
}

async function act<T>(kind: typeof busy.value, fn: () => Promise<T>): Promise<T | undefined> {
  busy.value = kind;
  error.value = "";
  notice.value = "";
  try {
    return await fn();
  } catch (e) {
    const msg = (e as Error).message;
    // Abbruch per Knopf ist kein Fehler
    if (msg === "Generierung abgebrochen") notice.value = "Generierung abgebrochen – die Mail bleibt unbearbeitet.";
    else error.value = msg;
  } finally {
    busy.value = "";
  }
}

async function select(mail: MailSummary) {
  selected.value = mail;
  article.value = null;
  postUpdate.value = null;
  original.value = null;
  images.value = null;
  notice.value = "";
  // Auf schmalen Bildschirmen steht der Inhalt unter der Liste – dorthin springen
  if (!window.matchMedia("(min-width: 1280px)").matches) {
    nextTick(() => detail.value?.scrollIntoView({ behavior: "smooth" }));
  }
  // Original parallel laden – wird für die Vergleichsansicht gebraucht
  api.original(mail.uid).then((o) => {
    if (selected.value?.uid === mail.uid) original.value = o;
  }).catch(() => undefined);
  // Bilder ebenfalls parallel – beim ersten Mal werden verlinkte Bilder heruntergeladen
  api.images(mail.uid).then((r) => {
    if (selected.value?.uid === mail.uid) images.value = r;
  }).catch(() => (images.value = { images: [], downloadLinks: [], videos: [] }));
  if (!mail.hasDraft) return;
  // begonnene Aktualisierung fortsetzen; der Entwurf dazu lädt trotzdem, falls sie verworfen wird
  api.postUpdate(mail.uid).then((u) => {
    if (selected.value?.uid === mail.uid) postUpdate.value = u;
  }).catch((e) => (error.value = (e as Error).message));
  await preview(false);
}

async function preview(refresh: boolean) {
  if (!selected.value) return;
  const uid = selected.value.uid;
  const result = await act("preview", () => api.preview(uid, refresh));
  if (result && selected.value?.uid === uid) {
    article.value = result;
    selected.value.hasDraft = true;
    selected.value.noMusic = result.relevant && result.music === false;
  }
}

async function save(edited: Article) {
  if (!selected.value) return;
  const uid = selected.value.uid;
  const result = await act("save", () => api.saveDraft(uid, edited));
  if (result) {
    article.value = result;
    notice.value = "Gespeichert";
  }
}

/** Läuft für die Mail noch eine Sperrfrist, vor der Freigabe ausdrücklich nachfragen */
const embargoConfirmed = () => {
  const embargo = selected.value?.embargo;
  return !embargo?.active || confirm(`Achtung: Sperrfrist ${embargoLabel(embargo)}.\n\nIn der Mail: „${embargo.text}“\n\nTrotzdem veröffentlichen?`);
};

/** Frage nach dem Löschen steht oben auf der Seite – dorthin springen und ansagen lassen */
const showPublished = async (mail: MailSummary, link: string, updated: boolean, social?: Texts) => {
  removeMail(mail.uid);
  published.value = { uid: mail.uid, subject: mail.subject, link, copies: mail.duplicates.length + 1, updated, social };
  await nextTick();
  publishedBox.value?.focus();
};

const writeSocial = async () => {
  const uid = selected.value?.uid;
  if (uid === undefined) return;
  const result = await act("social", () => api.writeSocial(uid));
  if (result && selected.value?.uid === uid) article.value = result;
};

// ---- veröffentlichten Beitrag aktualisieren
const startUpdate = async (post: WpPost) => {
  const uid = selected.value?.uid;
  if (uid === undefined) return;
  const result = await act("update", () => api.createPostUpdate(uid, post.id));
  if (result && selected.value?.uid === uid) postUpdate.value = result;
};
const saveUpdate = async (edit: { note_html: string; replacements: Replacement[] }) => {
  const uid = selected.value?.uid;
  if (uid === undefined) return;
  const result = await act("save", () => api.savePostUpdate(uid, edit));
  if (result && selected.value?.uid === uid) {
    postUpdate.value = result;
    notice.value = "Gespeichert";
  }
};
const discardUpdate = async () => {
  const uid = selected.value?.uid;
  if (uid === undefined || !confirm("Aktualisierung verwerfen? Der veröffentlichte Beitrag und dein Entwurf bleiben, wie sie sind.")) return;
  if (await act("update", () => api.discardPostUpdate(uid))) postUpdate.value = null;
};
const publishUpdate = async () => {
  const mail = selected.value;
  if (!mail || !embargoConfirmed()) return;
  const post = await act("publish", () => api.publishPostUpdate(mail.uid));
  if (post) await showPublished(mail, post.link, true);
};

const publish = async () => {
  const mail = selected.value;
  if (!mail || !embargoConfirmed()) return;
  // News ohne Musikbezug: erlaubt, aber nur nach ausdrücklicher Bestätigung
  if (article.value?.music === false && !confirm(
    `Achtung: Dieser Beitrag hat keinen Musikbezug${article.value.music_note ? ` (${article.value.music_note})` : ""}.\n\nTrotzdem veröffentlichen?`,
  )) return;
  const social = article.value?.social;
  const post = await act("publish", () => api.publish(mail.uid));
  if (post) await showPublished(mail, post.link, false, social);
};

/** Verschiebt die Mail samt Dubletten in den Papierkorb; true, wenn es geklappt hat */
const deleteMail = async (uid: number) => {
  deletingUid.value = uid;
  const result = await act("delete", () => api.deleteMail(uid));
  deletingUid.value = null;
  if (!result) return false;
  removeMail(uid);
  notice.value = "Mail in den Papierkorb verschoben.";
  return true;
};

const deleteFromList = async (mail: MailSummary) => {
  const copies = mail.duplicates.length + 1;
  const what = copies > 1 ? `Alle ${copies} Exemplare dieser Mail` : "Diese Mail";
  if (!confirm(
    `${what} in den Papierkorb verschieben?\n\n${mail.subject || "(kein Betreff)"}${mail.hasDraft ? "\n\nDer Entwurf dazu wird ebenfalls gelöscht." : ""}`,
  )) return;
  await deleteMail(mail.uid);
};

const deletePublished = async () => {
  if (published.value && (await deleteMail(published.value.uid))) published.value = null;
};

const skip = async () => {
  if (!selected.value) return;
  const uid = selected.value.uid;
  if (await act("skip", () => api.skip(uid))) removeMail(uid);
};

const removeMail = (uid: number) => {
  mails.value = mails.value.filter((m) => m.uid !== uid);
  if (selected.value?.uid === uid) {
    selected.value = null;
    article.value = null;
    postUpdate.value = null;
    original.value = null;
    images.value = null;
  }
  emit("changed");
};

// Hat der Zeitplan für die geöffnete Mail gerade einen Entwurf fertig geschrieben → anzeigen
watch(() => (selected.value ? live.finished[selected.value.uid] : 0), (n) => {
  if (n && selected.value && busy.value !== "preview") {
    selected.value.hasDraft = true;
    preview(false);
  }
});

onMounted(load);
</script>

<template>
  <div v-if="error" class="alert alert-error mb-4"><Icon name="alert" class="mt-0.5" /><span class="min-w-0 break-words">{{ error }}</span></div>
  <div v-if="notice" role="status" class="alert alert-ok mb-4"><Icon name="check" class="mt-0.5" /><span class="min-w-0 truncate">{{ notice }}</span></div>
  <section v-if="published" ref="publishedBox" tabindex="-1" aria-labelledby="published-question" class="alert alert-ok mb-4 scroll-mt-20 flex-wrap items-center">
    <Icon name="check" />
    <div class="min-w-0 flex-1 basis-64">
      <p class="break-words">{{ published.updated ? "Aktualisiert" : "Veröffentlicht" }}: <a :href="published.link" target="_blank" rel="noopener" class="underline underline-offset-2">{{ published.link }}</a></p>
      <p id="published-question" class="mt-1 font-medium">
        {{ published.copies > 1 ? `Alle ${published.copies} Exemplare der Mail` : "Mail" }} „{{ published.subject || "(kein Betreff)" }}“ jetzt löschen?
      </p>
    </div>
    <div class="flex gap-2">
      <button class="btn" :disabled="!!busy" @click="published = null">Behalten</button>
      <button class="btn btn-danger" :disabled="!!busy" title="In den Papierkorb des Postfachs verschieben" @click="deletePublished">
        <Icon name="trash" />{{ deletingUid === published.uid ? "Wird gelöscht …" : "Mail löschen" }}
      </button>
    </div>
    <details v-if="published.social" class="w-full" open>
      <summary class="cursor-pointer text-sm font-semibold">Social-Media-Texte</summary>
      <SocialTexts class="mt-3" :texts="published.social" :link="published.link" readonly />
    </details>
  </section>

  <div class="grid items-start gap-6 xl:grid-cols-[20rem_minmax(0,1fr)] 2xl:grid-cols-[24rem_minmax(0,1fr)]">
    <!-- Liste -->
    <section class="card min-w-0 overflow-hidden xl:sticky xl:top-6">
      <div class="card-header">
        <div class="segmented">
          <button
            v-for="[id, label, n] in ([['all', 'Alle', accountMails.length], ['drafts', 'Vorschläge', draftCount]] as const)"
            :key="id"
            :aria-pressed="filter === id"
            @click="filter = id"
          >
            {{ label }} <span class="ml-0.5 tabular-nums opacity-60">{{ n }}</span>
          </button>
        </div>
        <button class="btn btn-ghost btn-sm ml-auto" :disabled="loading" title="Postfach neu lesen" @click="load">
          <Icon name="refresh" :size="14" :class="loading && 'animate-spin'" />Neu laden
        </button>
      </div>

      <!-- Postfächer: nur eins anzeigen, um gezielt zu picken -->
      <nav v-if="multi" class="flex gap-1 overflow-x-auto border-b border-zinc-950/5 px-3 py-2 dark:border-white/10" aria-label="Postfach">
        <button
          v-for="b in [{ name: '', label: 'Alle Postfächer', error: '' }, ...mailboxes.map((m) => ({ name: m.name, label: m.name, error: m.error ?? '' }))]"
          :key="b.name"
          class="btn btn-ghost btn-sm shrink-0"
          :class="account === b.name && '!bg-zinc-950 !text-white dark:!bg-white dark:!text-zinc-950'"
          :aria-pressed="account === b.name"
          :title="b.error ? `nicht erreichbar: ${b.error}` : b.name ? `Nur Mails aus ${b.name}` : 'Mails aus allen Postfächern'"
          @click="account = b.name"
        >
          <span v-if="b.error" class="size-1.5 rounded-full bg-amber-500" />
          {{ b.label }}
          <span class="tabular-nums opacity-60">{{ accountCount(b.name) }}</span>
        </button>
      </nav>

      <div v-if="failed.length || (duplicateCount && !loading)" class="space-y-2 border-b border-zinc-950/5 px-4 py-3 dark:border-white/10">
        <p v-for="f in failed" :key="f.name" class="alert alert-warn !px-2.5 !py-1.5 text-xs">
          <Icon name="alert" :size="14" class="mt-0.5" /><span><span class="font-medium">{{ f.name }}</span> nicht erreichbar: {{ f.error }}</span>
        </p>
        <p v-if="duplicateCount && !loading" class="text-xs text-zinc-500">
          <Icon name="layers" :size="13" class="mr-1 inline -translate-y-px" />{{ duplicateCount }} doppelte Mail{{ duplicateCount === 1 ? "" : "s" }} zusammengefasst
        </p>
      </div>

      <div v-if="loading" class="space-y-4 p-4">
        <div v-for="n in 6" :key="n" class="space-y-2"><div class="skeleton h-3.5 w-4/5" /><div class="skeleton h-3 w-1/2" /></div>
      </div>
      <div v-else-if="!visible.length" class="px-4 py-12 text-center text-sm text-zinc-500">
        <Icon name="inbox" :size="28" class="mx-auto mb-2 text-zinc-300 dark:text-zinc-600" />
        {{ filter === "drafts" ? "Noch keine Vorschläge." : "Keine neuen Mails." }}
        <template v-if="account"><br /><button class="mt-2 text-xs underline underline-offset-2" @click="account = ''">Alle Postfächer zeigen</button></template>
      </div>
      <ul v-else class="max-h-[45vh] divide-y xl:max-h-[calc(100dvh-14rem)] divide-zinc-950/5 overflow-y-auto dark:divide-white/5">
        <li v-for="m in visible" :key="m.uid" class="relative">
          <button
            class="relative w-full py-3 pr-12 pl-4 text-left transition-colors"
            :class="selected?.uid === m.uid ? 'bg-zinc-950/[0.05] dark:bg-white/[0.06]' : 'hover:bg-zinc-950/[0.025] dark:hover:bg-white/[0.03]'"
            @click="select(m)"
          >
            <span v-if="selected?.uid === m.uid" class="absolute inset-y-0 left-0 w-1 bg-brand-600 dark:bg-brand-400" />
            <div class="flex items-start gap-2">
              <span class="line-clamp-2 min-w-0 flex-1 text-sm leading-snug" :class="m.prefilter ? 'font-medium text-zinc-900 dark:text-zinc-100' : 'text-zinc-400'">
                {{ m.subject || "(kein Betreff)" }}
              </span>
              <span v-if="m.hasDraft" class="badge badge-green mt-0.5 shrink-0" title="Entwurf vorhanden">Entwurf</span>
              <span v-if="m.noMusic" class="badge badge-amber mt-0.5 shrink-0" title="Keine Musik-News – Veröffentlichen geht, aber mit Warnung">kein Musikbezug</span>
            </div>
            <div class="mt-1 flex gap-2 text-xs text-zinc-500">
              <span class="truncate">{{ m.sender.replace(/<.*>/, "").trim() || m.sender }}</span>
              <span class="ml-auto shrink-0 tabular-nums">{{ formatDate(m.date) }}</span>
            </div>
            <div v-if="(multi && !account) || m.duplicates.length || m.embargo?.active" class="mt-1.5 flex flex-wrap gap-1">
              <span v-if="m.embargo?.active" class="badge badge-amber" :title="m.embargo.text">Sperrfrist {{ m.embargo.until ? embargoLabel(m.embargo) : "" }}</span>
              <span v-if="multi && !account" class="badge truncate" :title="`Postfach: ${m.account}`">{{ m.account }}</span>
              <span
                v-if="m.duplicates.length"
                class="badge badge-sky"
                :title="`Dieselbe Mail auch in: ${m.duplicates.map((d) => d.account).join(', ')} – zusammengefasst`"
              >{{ m.duplicates.length + 1 }}× erhalten</span>
            </div>
          </button>
          <button
            class="btn btn-danger btn-icon absolute! top-2 right-1.5 border-transparent bg-transparent dark:border-transparent dark:bg-transparent"
            :disabled="!!busy"
            :aria-label="`Mail löschen: ${m.subject || '(kein Betreff)'}`"
            title="Mail löschen"
            @click="deleteFromList(m)"
          >
            <Icon name="trash" :size="15" :class="deletingUid === m.uid && 'animate-pulse'" />
          </button>
        </li>
      </ul>
    </section>

    <!-- Detail -->
    <section ref="detail" class="min-w-0 scroll-mt-20">
      <div v-if="!selected" class="empty hidden min-h-80 xl:flex">
        <Icon name="mail" :size="32" class="text-zinc-300 dark:text-zinc-600" />
        <p class="font-medium text-zinc-700 dark:text-zinc-300">Mail auswählen</p>
        <p class="max-w-sm">Links eine Pressemitteilung anklicken – hier siehst du das Original, den generierten Beitrag und die Prüfliste.</p>
      </div>

      <div v-else class="card">
        <div class="flex flex-wrap items-start gap-4 border-b border-zinc-950/5 p-4 sm:p-5 dark:border-white/10">
          <div class="mr-auto min-w-0">
            <h2 class="text-base leading-snug font-semibold text-zinc-950 sm:text-lg dark:text-white">{{ selected.subject }}</h2>
            <p class="mt-1 text-xs text-zinc-500">
              {{ selected.sender }} · {{ formatDate(selected.date) }}<template v-if="multi"> · {{ selected.account }}</template>
            </p>
          </div>
          <div class="flex gap-2">
            <button class="btn btn-danger" :disabled="!!busy" title="Mail als erledigt markieren, ohne Beitrag" @click="skip">
              <Icon name="skip" />Überspringen
            </button>
            <button v-if="busy === 'preview'" class="btn btn-danger" title="Generierung stoppen" @click="api.cancelLlm()">
              <Icon name="stop" />Abbrechen
            </button>
            <button class="btn" :class="!article && 'btn-primary'" :disabled="!!busy" @click="preview(!!article)">
              <Icon :name="article ? 'refresh' : 'sparkles'" :class="busy === 'preview' && 'animate-pulse'" />
              {{ busy === "preview" ? "Wird geschrieben …" : article ? "Neu generieren" : "Beitrag generieren" }}
            </button>
          </div>
          <EmbargoNotice v-if="selected.embargo" :embargo="selected.embargo" />
          <div v-if="selected.duplicates.length" class="alert alert-info w-full text-xs">
            <Icon name="layers" :size="14" class="mt-0.5" />
            <div class="min-w-0">
              <p class="font-medium">Dieselbe Mail kam {{ selected.duplicates.length + 1 }}× an – hier zusammengefasst</p>
              <ul class="mt-1 space-y-0.5 opacity-80">
                <li v-for="d in selected.duplicates" :key="d.uid" class="truncate">
                  {{ d.account || "gleiches Postfach" }} · {{ d.sender.replace(/<.*>/, "").trim() || d.sender }} · {{ formatDate(d.date) }}<template v-if="d.subject !== selected.subject"> · „{{ d.subject }}“</template>
                </li>
              </ul>
              <p class="mt-1 opacity-70">Veröffentlichen, Überspringen oder Löschen erledigt alle Exemplare.</p>
            </div>
          </div>
        </div>

        <div class="p-4 sm:p-5">
          <LiveOutput v-if="liveRun" :run="liveRun" />
          <div v-else-if="busy === 'preview'" class="space-y-3">
            <div v-for="w in ['w-2/3', 'w-full', 'w-5/6', 'w-full', 'w-3/4']" :key="w" class="skeleton h-3" :class="w" />
          </div>

          <div v-else-if="busy === 'update' && !postUpdate" class="space-y-3" role="status">
            <div class="flex flex-wrap items-center gap-3">
              <p class="text-sm">Mail und Beitrag werden verglichen. Das kann mit einem lokalen Modell eine Minute dauern.</p>
              <button type="button" class="btn btn-sm btn-danger ml-auto" @click="api.cancelLlm()"><Icon name="stop" :size="13" />Abbrechen</button>
            </div>
            <div v-for="w in ['w-2/3', 'w-full', 'w-5/6']" :key="w" class="skeleton h-3" :class="w" />
          </div>

          <PostUpdateEditor v-else-if="postUpdate" :update="postUpdate" :busy="busy" @save="saveUpdate" @publish="publishUpdate" @discard="discardUpdate" />

          <ArticleEditor
            v-else-if="article"
            :article="article"
            :original="original"
            :images="images"
            :uid="selected.uid"
            :categories="status?.config.categories ?? []"
            :busy="busy"
            @save="save"
            @publish="publish"
            @social="writeSocial"
            @update-post="startUpdate"
            @images="(r) => (images = r)"
          />

          <MailView v-else :uid="selected.uid" :original="original" />
        </div>
      </div>
    </section>
  </div>
</template>
