# Bühnenpost 🎸

**Pressemitteilungen & Konzertkalender für WordPress** – zwei Werkzeuge in einem Dashboard:

- **Postfach → Beiträge:** Musik-Pressemitteilungen aus dem Postfach werden zu eigenständigen, SEO-optimierten Beiträgen.
- **Konzertkalender:** Termine von Clubs, Veranstaltern und Ticketmaster im Raum Freiburg – Karlsruhe – Schweiz,
  abgeglichen und ohne Dubletten in WordPress, als Liste und Seitenleisten-Widget.

## Pressemitteilungen

Liest dein IMAP-Postfach nach Pressemitteilungen zu Musik (Tourdaten, Konzerte, Festivals,
Releases), lässt sie von einem **lokalen Sprachmodell** als eigenständigen, SEO-optimierten
Beitrag umschreiben und veröffentlicht sie über die WordPress-REST-API – **maximal 3
Beiträge pro Tag**. Läuft komplett auf deinem Mac, ohne API-Key und ohne laufende Kosten.

Mit **Vue-Dashboard** (Tailwind CSS, hell/dunkel): Postfach ansehen, Beiträge vorab generieren,
die **Original-Mail so sehen wie im Mailprogramm** (abgeschottet, ohne Skripte) samt **Prüfliste**
(Termine und Links aus der Mail gegen den Beitrag – fehlende, erfundene oder mit falschem Jahr fallen auf),
generierten Text **wortweise mit der Original-Mail vergleichen**, Titel/Meta/Text bearbeiten,
**Thumbnail und Bilder auswählen**, gezielt veröffentlichen, überspringen oder
**Mails löschen** (in den Papierkorb, auf Nachfrage auch direkt nach dem Veröffentlichen), Verlauf aller Aktionen.

**10× am Tag** wird automatisch ein Vorschlag erzeugt – du bekommst eine
**Benachrichtigung** und entscheidest im Dashboard, ob er online geht.

**Stack:** [Bun](https://bun.sh) + TypeScript · Hono · bun:sqlite · Vue 3 + Vite + Tailwind CSS ·
[Ollama](https://ollama.com) (gemma4) – optional Claude-API

## So funktioniert's

```
IMAP-Postfach ──► Vorfilter ──► Ollama: relevant? + Umschreiben ──► Dashboard: prüfen + FREIGEBEN ──► WordPress
      ▲                                                                                                  │
      └──────────────── Mail wird per IMAP-Keyword als erledigt/übersprungen markiert ◄──────────────────┘
```

**Bühnenpost veröffentlicht nie von selbst.** Jeder Beitrag geht erst nach WordPress, wenn du seinen
Entwurf im Dashboard freigibst („Veröffentlichen“). Zeitplan, Testlauf und `bun run once` bereiten nur
Entwürfe vor.

1. **Mails holen** – alle unbearbeiteten Mails der letzten Tage (Einstellungen → Mails), neueste
   zuerst. Der Gelesen-Status bleibt unverändert. **PDF- und Word-Anhänge** (.docx) werden auf dem Mac
   gelesen; ihr Text fließt in Vorfilter, Entwurf, Sperrfrist und Prüfliste ein und steht im Dashboard
   unter der Mail. Grenzen: die ersten 30 Seiten, 12 000 Zeichen je Anhang, 16 000 zusammen. Gescannte,
   geschützte und alte .doc-Dateien lassen sich nicht lesen, das Dashboard weist darauf hin.
2. **Vorfilter** – Mails ohne Musik-Stichworte werden ohne KI-Aufruf übersprungen.
3. **Sprachmodell, Stufe 1** – kurze Prüfung (≈ 10 s): Ist es überhaupt eine News? Rechnungen, Werbung
   und Newsletter ohne Neuigkeit fliegen raus. Und: Ist es eine **Musik-News**? Dafür reicht jede Neuigkeit
   über Musik – Album oder Tourdaten braucht es nicht, auch Soundtracks zählen. News **ohne Musikbezug**
   (z. B. Gaming) werden trotzdem geschrieben, aber gekennzeichnet: Etikett „kein Musikbezug“ im Postfach,
   Warnung im Entwurf und eine Rückfrage beim Veröffentlichen. Automatische Vorschläge per
   Benachrichtigung gibt es nur für Musik-News.
4. **Sprachmodell, Stufe 2** – schreibt den Beitrag nach dem
   [Stil-Regelwerk](stil/regelwerk.md): Titel im Hausformat, SEO-Titel, Meta-Description,
   Fokus-Keyword, Zwischenüberschriften, Tourdaten, Kategorie und Tags (≈ 30–60 s).
5. **Bilder** – Anhänge, eingebettete und verlinkte Bilder der Mail werden gesammelt; Logos,
   Icons, Banner und Tracking-Pixel fliegen nach Größe raus. Das größte Bild wird Thumbnail,
   im Dashboard lässt sich das ändern und weitere Bilder in den Text einfügen – jedes an seiner
   eigenen Stelle („ganz oben“ oder „nach Absatz n“), die Vorschau zeigt sie dort.
   **Aus der WordPress-Mediathek** schlägt das Dashboard passende vorhandene Fotos vor (Suche nach
   Tags und Fokus-Keyword, Treffer in Titel, Alt-Text, Bildunterschrift oder Dateiname); dazu gibt
   es eine freie Suche. Gewählte Mediathek-Bilder werden nur verknüpft, nicht erneut hochgeladen.
   **YouTube-Videos** werden erkannt – auch hinter Klick-Zählern von Newsletter-Diensten – und
   **cookiefrei** eingebunden: eigenes Vorschaubild in der Mediathek, verlinkt auf YouTube. Beim
   Seitenaufruf wird nichts von Google geladen. Standard: das erste Video der Mail.
6. **Link-Filter** – Download-, Presseordner- und Hörproben-Links (WeTransfer, Dropbox, private
   SoundCloud-Links, ZIP/MP3/PDF …) sowie YouTube-URLs werden aus dem Text entfernt.
7. **Freigabe** – du prüfst und bearbeitest den Entwurf im Dashboard und klickst „Veröffentlichen“.
8. **WordPress** – erst dann: Beitrag mit Kategorie, Tags, Auszug, Yoast-Feldern, Beitragsbild und
   optional Bildern im Text.
9. **Merken** – erledigte Mails stehen in der lokalen Datenbank (zusätzlich IMAP-Keyword, wo
   der Server das erlaubt) – nichts wird doppelt verarbeitet.

### Mehrere Postfächer und Dubletten

Postfächer richtest du im Dashboard unter *Einstellungen → Postfächer* ein: Mail-Adresse und Passwort
eintragen, der IMAP-Server wird erkannt (bekannte Anbieter, DNS), „Verbindung testen“ prüft die Anmeldung
und lädt die Ordner zur Auswahl. Gespeichert wird in der lokalen Datenbank, Passwörter gehen nie ans
Dashboard zurück. Fällt ein Postfach aus, laufen die anderen weiter; das
Dashboard zeigt den Fehler.

Dieselbe Pressemitteilung in mehreren Postfächern wird **zusammengefasst** („2× erhalten“) –
auch wenn die Agentur sie einzeln verschickt hat (eigene Message-ID, persönliche Anrede, eigene
Klick-Zähler). Verglichen wird der Text ohne Links; bei abweichendem Betreff müssen zusätzlich
mindestens zwei Stichworte im Betreff übereinstimmen (meist Band und Album), damit Newsletter mit
gleicher Vorlage nicht zusammengeworfen werden. Veröffentlichen, Überspringen oder Löschen
erledigt alle Exemplare. Kommt ein Exemplar erst später an, wird es automatisch als Dublette übersprungen
(steht im Verlauf).

### Sperrfristen

Steht in der Mail „Sperrfrist“ oder „Embargo“, zeigen Liste und Entwurf eine Warnung mit Datum und Uhrzeit, auch die Benachrichtigung
nennt sie. Vor der Freigabe fragt Bühnenpost noch einmal nach. Ohne Uhrzeit gilt die Frist bis zum Beginn des Tages, ohne erkennbares
Datum wird immer gewarnt. Angaben wie „keine Sperrfrist“ zählen nicht. Zeitzonen in der Mail werden nicht umgerechnet.

### Passende Beiträge: verlinken oder aktualisieren

Zum gespeicherten Entwurf schlägt das Dashboard veröffentlichte Beiträge derselben Band oder zum selben Thema vor; suchen geht auch.

- **Verlinken** hängt gewählte Beiträge als „Mehr zum Thema“ ans Ende des neuen Beitrags.
- **Aktualisieren** ergänzt den vorhandenen Beitrag, etwa bei Zusatzterminen oder Verlegungen. Das Sprachmodell schlägt einen Absatz
  „Update vom …“ und einzelne Textstellen zum Ersetzen vor. Alles ist bearbeitbar, der Vergleich zeigt vorher und nachher. Ersetzt wird
  nur, was genau einmal im sichtbaren Text steht; der Rest bleibt unverändert. Termine, die weder in der Mail noch im Beitrag stehen,
  werden gemeldet. Wurde der Beitrag inzwischen in WordPress geändert, bricht die Freigabe ab, statt etwas zu überschreiben.

Für Beiträge anderer Autoren braucht der WordPress-Benutzer die Rolle **Redakteur**; als Autor kann er nur eigene aktualisieren.

### Social-Media-Texte

„Texte schreiben“ im Entwurf erzeugt kurze Texte für Instagram und Facebook zum Bearbeiten und Kopieren. Gepostet wird nichts. Nach dem
Veröffentlichen stehen sie noch einmal da, der Facebook-Text mit dem Link zum Beitrag.

### Statistik

Der Bereich *Statistik* zeigt für 7, 30 oder 90 Tage (nur ganze Tage):

- **Überblick:** Aufrufe pro Tag (Jetpack), aktive Besuche und Google-Klicks im Vergleich zum Zeitraum davor und zum Vorjahr,
  Meistgelesenes und Verweise.
- **Beiträge:** Aufrufe ohne Bot-Länder, Besuchsdauer, Google-Klicks, Position und Suchbegriffe je Bühnenpost-Beitrag; dazu welche
  Themen, Schlagwörter und Bereiche gut laufen.
- **Suche:** SEO-Chancen (viel gesehen, kaum geklickt, Position 1–15), Gewinner und Verlierer, Suchbegriffe, Geräte. Unpassende
  Begriffe lassen sich ausblenden.
- **Titel verbessern** (bei den SEO-Chancen): Das Modell schlägt bis zu drei SEO-Titel und eine Beschreibung vor. Du wählst,
  bearbeitest und gibst frei; erst dann ändert Bühnenpost diese beiden Felder in WordPress. Überschrift, Text und Adresse
  bleiben. Termine und Zahlen, die nicht im Beitrag stehen, werden gemeldet. Der bisherige Titel steht im Verlauf.
  Braucht Yoast oder Rank Math, `pressbot-seo-meta.php` (siehe „WordPress vorbereiten“) und für Beiträge anderer Autoren die Rolle **Redakteur**.
- **Herkunft:** Weltkarte und Ländertabelle mit Bot-Erkennung, Besucherquellen samt KI-Assistenten (ChatGPT, Perplexity …) und die
  Ladezeit auf Knopfdruck (PageSpeed Insights).

Als „vermutlich Bots“ gilt ein Land ab 10 Sitzungen, wenn in Google Analytics alle drei Anzeichen zutreffen: höchstens 10 % aktive
Sitzungen, im Schnitt unter 3 Sekunden, mindestens 80 % Direktzugriffe. Ebenso ein Land ab 200 Aufrufen, für das Jetpack mehr als
zehnmal so viele Aufrufe zählt wie Analytics Sitzungen. Das ist ein Hinweis, kein Beweis.

**Mitteilungen** (*Einstellungen → Statistik*): ein Wochenbericht montags ab 8 Uhr und Warnungen täglich ab 9 Uhr, wenn die Bots sich
verdoppeln oder die Google-Klicks um mindestens 40 % einbrechen. War der Mac aus, wird nachgeholt.

Gelesen wird über die WordPress-REST-API mit dem vorhandenen Anwendungspasswort. Voraussetzung sind **Jetpack** (Statistik) und
**Google Site Kit** (Search Console, Analytics) auf der Website und ein Benutzer, der diese Daten sehen darf. Fehlt eine Quelle, zeigt der
Bereich die übrigen. Ergebnisse werden eine Stunde zwischengespeichert, „Aktualisieren“ holt sie neu.

### Zeitpläne

| Was | Standard |
|---|---|
| Vorschlag (Entwurf) erzeugen + Benachrichtigung | 10× täglich (8, 9, 11, 12, 14, 15, 17, 18, 20, 21 Uhr) |

Veröffentlicht wird von keinem Zeitplan – nur durch deine Freigabe. Zeiten und Zeitzone stellst du
unter *Einstellungen → Vorschläge und Zeitpläne* ein; Änderungen gelten sofort.

**Der Mac muss dafür an und wach sein**; verpasste Läufe werden nicht nachgeholt. Im
Dashboard geht es jederzeit von Hand („Vorschlag“, „Testlauf“).

**Vorschläge nach Erfolg:** Mails zu Themen und Schlagwörtern, die laut Statistik der letzten 90 Tage gut laufen, kommen zuerst; ältere
Mails verlieren täglich etwas an Gewicht. Jeder dritte Vorschlag geht nach Eingang, damit auch unbekannte Bands drankommen. Unter fünf
Beiträgen oder ohne Statistik bleibt es beim Eingang. Abschaltbar unter *Einstellungen → Vorschläge und Zeitpläne*.

### Benachrichtigungen

Im Dashboard oben auf die **Glocke** klicken und Benachrichtigungen erlauben – es kommt sofort
eine Test-Nachricht. Danach meldet sich Bühnenpost,

- wenn ein **neuer Vorschlag** da ist oder ein von Hand gestarteter **Entwurf fertig** geschrieben ist
  (ein Klick öffnet ihn),
- wenn ein Beitrag **veröffentlicht** wurde (ein Klick öffnet den Beitrag),
- wenn der **Konzertkalender** fertig abgerufen oder übertragen ist,
- wenn etwas **nicht klappt**: Postfach nicht erreichbar, automatischer Vorschlag oder Konzertkalender
  fehlgeschlagen. Dasselbe Problem meldet sich nur einmal, bis es behoben ist (oder Bühnenpost neu startet).

Im Browser kommen sie auch bei geschlossenem Dashboard-Tab an (Chrome muss laufen), in der macOS-App als
Mitteilungen von macOS. Sind beide auf demselben Mac eingeschaltet, kommt jede doppelt.

## Einrichtung

### 1. Voraussetzungen

- [Bun](https://bun.sh) und die [Ollama-App](https://ollama.com) (muss laufen)
- Modell laden: `ollama pull gemma4`

### 2. WordPress vorbereiten

- Eigenen Benutzer anlegen, z. B. `pressbot` mit der Rolle **Autor** (der Richtwert zählt
  die Beiträge dieses Benutzers).
- Als dieser Benutzer: *Profil → Anwendungspasswörter* → neues Passwort erzeugen.
- Für SEO-Felder: [`wordpress/pressbot-seo-meta.php`](wordpress/pressbot-seo-meta.php) nach
  `wp-content/mu-plugins/` kopieren – die Einrichtung erkennt Yoast bzw. Rank Math selbst.
- Kategorien wählst du in der Einrichtung per Klick; sie werden über den Slug zugeordnet, weil Namen wie
  „News“ oft mehrfach vorkommen.
- Liefert die REST-API trotz Anwendungspasswort „rest_login_required“, reicht der Server die
  Anmeldung nicht weiter (z. B. bei DomainFactory). Dann am Anfang der `.htaccess` ergänzen:
  ```apache
  SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1
  <IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
  </IfModule>
  ```

### 3. Starten

```bash
bun install
bun run start             # Dashboard bauen + Server mit Zeitplan → http://127.0.0.1:3210
```

Beim ersten Öffnen führt die **Einrichtung** durch Website, WordPress (mit Verbindungstest, Kategorien zum
Anklicken und erkanntem SEO-Plugin), Postfächer, Sprachmodell und Konzertkalender. API-Keys für Claude,
ChatGPT und Ticketmaster sind optional. Alles Weitere – Zeitpläne, Limits, Zeitzone, Server-Adressen der
Modelle, Konzertkalender, Dashboard-Passwort, Adresse und Port – steht unter *Einstellungen*.

**Eine `.env` braucht es nicht.** Alles liegt in der lokalen Datenbank (`data/pressbot.sqlite`). Gibt es
noch eine `.env` aus älteren Versionen, wird sie beim ersten Start einmal komplett übernommen (Postfächer,
Zugänge, Keys, Zeitpläne, Modellwahl); danach zeigt das Dashboard einen Hinweis, dass sie gelöscht werden
kann. Nur zwei Startparameter bleiben, weil sie vor der Datenbank feststehen müssen: `DB_PATH` und
`DATA_DIR` (Standard `data/`). `HOST`/`PORT` beim Start gehen vor den Einstellungen – praktisch für einen
zweiten Server daneben.

Ohne Zugangsdaten ausprobieren (Beispiel-Mails, simuliertes WordPress): `DEMO=1 bun run start`

Für die ersten echten Läufe empfiehlt sich *Neue Beiträge: als Entwurf* (Einstellungen → WordPress), um die
Texte zu prüfen.

### 4. Als macOS-App (optional)

```bash
bun run mac:app             # baut build/Bühnenpost.app
bun run mac:app --install   # baut und kopiert nach /Applications
```

Die App bringt Server und Dashboard mit; zum Bauen braucht es Bun und Xcode (oder die Command Line Tools),
zum Benutzen nur Ollama bzw. einen anderen Modell-Anbieter. Sie ersetzt den Server im Terminal und den
Autostart von unten – **beide vorher beenden**, sonst meldet die App „läuft schon“.

- **Daten** liegen in `~/Library/Application Support/Buehnenpost`. Beim ersten Start bietet die App an, sie aus
  dem Projektordner zu kopieren; das Original bleibt unverändert, beide Stände laufen danach getrennt weiter.
- **Fenster schließen** beendet nichts: Die App läuft in der Menüleiste (Umschlag) weiter, damit die Zeitpläne
  laufen. Dort lässt sich auch „Beim Anmelden starten“ einschalten. Beenden: ⌘Q oder über die Menüleiste.
- **Nach Code-Änderungen** neu bauen und installieren; die Daten bleiben.
- Die App ist nur lokal signiert. Für andere Macs bräuchte es ein Apple-Entwicklerkonto (Signatur, Notarisierung).

### 5. Server automatisch beim Anmelden starten (ohne App, optional)

```bash
sh scripts/autostart-macos.sh            # einrichten
sh scripts/autostart-macos.sh --remove   # wieder entfernen
```

## Konzertkalender

Eine Liste kommender Konzerte im Raum Freiburg – Karlsruhe – Schweiz auf der WordPress-Seite.
Der Abholer liest Veranstalter-Seiten, Vaddi Concerts und die Ticketmaster-API und schickt die
Termine an das Plugin [`wordpress/konzertkalender`](wordpress/konzertkalender/konzertkalender.php).
Jeder Termin hat Location, Künstler, Datum/Beginn und einen Freitext (Preis, Einlass, Support …).

```
Club-Seiten ──► Sprachmodell liest Termine ──┐
Vaddi Concerts ──► fester Parser ────────────┼──► Dubletten zusammenführen ──► WordPress-Plugin ──► [konzertkalender]
Ticketmaster Discovery API ──────────────────┘
```

**Einrichten**

1. `bun run kalender:plugin` erzeugt `wordpress/konzertkalender.zip` → in WordPress unter
   *Plugins → Installieren → Plugin hochladen* hochladen und aktivieren.
2. Auf einer Seite einen **Shortcode-Block** mit `[konzertkalender tage="90" filter="ja"]` einfügen.
   `filter="ja"` zeigt über der Liste eine **Textsuche** (Band, Künstler, Location, Infos – durchsucht das ganze
   Jahr), eine Auswahl nach **Monat** und nach **Ort**. Die Liste startet im **aktuellen Monat**; darüber blättert
   „‹ Oktober · November 2026 · Dezember ›“ monatsweise, „alle Monate“ zeigt alles. Jeder Termin ist eine kompakte
   Zeile (Uhrzeit · Künstler · Ort, Infos einzeilig, Link „Tickets ↗“). Weitere Möglichkeiten: `land="DE,CH"`,
   `ort="Freiburg,Basel"`, `location="Jazzhaus"`, `limit="200"`.
   Unter der Liste steht ein **Haftungshinweis** („Alle Angaben ohne Gewähr … maßgeblich sind immer die Angaben des
   Veranstalters“), jeder Termin verlinkt zum Veranstalter. Eigener Text: `hinweis="…"`, ohne: `hinweis="aus"`.
   Jeder Termin hat ein Kalender-Symbol: Es speichert ihn als **ICS-Datei** im eigenen Kalender (Ende geschätzt: drei Stunden nach
   Beginn). Unter der Liste stehen **strukturierte Daten** (schema.org) für bis zu 100 angezeigte Termine. Ob Google sie in der
   Eventsuche zeigt, entscheidet Google; bevorzugt werden eigene Seiten je Termin.
   **Seitenleiste:** unter *Design → Widgets* das Widget „Konzertkalender“ hinzufügen (Anzahl, Zeitraum, Orte,
   Länder und Link „Alle Konzerte“ einstellbar) – oder überall kompakt per Shortcode:
   `[konzertkalender kompakt="ja" anzahl="8" link="/konzerte/"]`.
   **Karte** (ohne API-Schlüssel): `[konzertkalender filter="ja" karte="ja"]` zeigt über der Liste eine Karte der
   Locations mit derselben Auswahl (Monat, Suche, Ort), `karte="nur"` nur die Karte. Ein Punkt je Location mit der
   Zahl der Konzerte, beim Anklicken (oder Tab + Enter) die Termine mit Link. Technik: Leaflet liegt im Plugin,
   die Kacheln kommen von OpenStreetMap. Weil dabei die IP-Adresse der Besucher an OpenStreetMap geht, steht
   zuerst ein Hinweis mit **„Karte laden“** da – erst danach wird etwas von außen geladen. „Karte künftig
   automatisch laden“ merkt sich das im Browser (localStorage, kein Cookie); unter der Karte lässt es sich mit
   „Automatisches Laden der Karte beenden“ zurücknehmen. Die Koordinaten sucht WordPress im Hintergrund bei
   Nominatim (OpenStreetMap, höchstens eine Anfrage pro Sekunde, nur Location und Ort, keine Besucherdaten);
   Ticketmaster liefert sie gleich mit. Unter *Konzerte → Karte*: Anbieter, Kachel-Adresse, Datenschutz-Links,
   Zustimmung an/aus und eine Liste aller Orte, in der sich falsche Positionen korrigieren lassen.
   In der eigenen **Datenschutzerklärung** OpenStreetMap als Kartenanbieter erwähnen. Ein Consent-Tool (Borlabs,
   Complianz, Real Cookie Banner …) kann die Karte per `kkKarte.zustimmen()` oder dem Ereignis
   `kk:karte-zustimmung` auf `document` freigeben.
3. Optional einen kostenlosen Ticketmaster-Schlüssel holen ([developer.ticketmaster.com](https://developer.ticketmaster.com),
   „Consumer Key“) und unter *Einstellungen → API-Keys* eintragen. Ohne Schlüssel wird Ticketmaster übersprungen.
4. Probelauf ohne Übertragen: `bun run kalender --dry-run` – einzelne Quellen: `bun run kalender --dry-run vaddi jazzhaus`.
5. Übertragen: `bun run kalender`. Täglich automatisch: *Einstellungen → Konzertkalender* (Standard 6:30 Uhr),
   solange der Server läuft. Im Dashboard-Server auch über `POST /api/kalender/run`.

**Quellen** stehen in [`kalender/quellen.json`](kalender/quellen.json). Locations pflegst du am einfachsten im
Dashboard unter *Konzertkalender → Quellen → + Location* (bearbeiten über den Stift): Adresse der Programm-Seite
einfügen, das Dashboard ruft sie ab und erkennt, wie sie gelesen wird – regioactive.de mit dem festen Parser,
alles andere mit dem Sprachmodell. Es zählt die Termine, warnt bei Seiten ohne Programm oder mit JavaScript,
schlägt verlinkte Programm-Unterseiten vor und füllt Name, Ort und Land aus. Unter *Orte* pflegst du die Orte
im Gebiet (für Vaddi). Von Hand geht es
genauso: neue Club-Seite mit `"typ": "seite"`, Adresse, Location, Ort und Land eintragen. Dort stehen auch das
Gebiet (Kreise für Ticketmaster), die Orte für Vaddi und Stichworte zum Ausschließen. Die Reihenfolge der
Quellen entscheidet bei Dubletten: Termine weiter oben bleiben, spätere Quellen ergänzen nur fehlende Angaben.

**Wie verlässlich ist das?**

- Das Sprachmodell darf nur Termine liefern, deren Datum und Künstler sich im Seitentext wiederfinden;
  Vergangenes fliegt raus. Trotzdem lohnt anfangs ein Blick – oder *Neue Termine: erst als Entwurf*
  (Einstellungen → Konzertkalender).
- Fehlerhafte Termine in WordPress korrigieren und *„Nicht automatisch überschreiben“* anhaken – dann lässt
  der Abruf sie in Ruhe. Ausblenden: Termin auf Entwurf setzen, das bleibt beim nächsten Abruf so.
- Liefert eine Quelle keine Termine oder einen Fehler, bleiben ihre bisherigen Termine stehen. Sonst ersetzt jeder
  Abruf die künftigen Termine der Quelle (Abgesagtes verschwindet). Termine, die länger als 7 Tage vorbei sind,
  löscht das Plugin täglich.
- Vaddi veranstaltet auch Comedy und Lesungen; die werden anhand der Beschreibung aussortiert (Musik- gegen
  Bühnenprogramm-Begriffe). Grenzfälle wie Musikkabarett können in beide Richtungen fallen.
- Seiten, die ihr Programm per JavaScript nachladen oder eine Bot-Sperre haben, liefern keinen Text – dafür
  bräuchte es einen eigenen Weg. Die Festhalle Durlach ist deshalb nicht in der Liste.
- **Eventim/Ticketcorner** blocken automatisierte Abrufe und verbieten sie in den AGB – deshalb nicht dabei.
  Offiziell geht es nur über deren Partnerprogramm (Produkt-Feed).
- Ticketmaster erlaubt das Zwischenspeichern nur „für angemessene Zeit“ – der tägliche Abgleich hält die Daten aktuell.

**REST-API des Plugins** (Anwendungspasswort wie oben, Benutzer mit „Beiträge bearbeiten“):
`POST /wp-json/konzertkalender/v1/sync` mit `{ "source": "…", "replace": true, "events": [ … ] }`,
öffentlich lesbar: `GET /wp-json/konzertkalender/v1/events?tage=30&land=CH`.

## Weitere Befehle

| Befehl | Zweck |
|---|---|
| `bun run serve` | nur Server starten, ohne das Dashboard neu zu bauen |
| `bun run once` | Testlauf ohne Dashboard: zeigt Entwürfe, veröffentlicht nichts |
| `bun run kalender` / `--dry-run` | Konzertkalender abrufen und übertragen |
| `bun run kalender:plugin` | WordPress-Plugin als Zip zum Hochladen |
| `bun run dev` | Entwicklung mit Hot-Reload (Dashboard auf :5173) |
| `bun test` · `bun run typecheck` | Tests und Typprüfung |

## Modell wechseln und zuschauen

- **Einstellungen → Sprachmodell**: oben den Anbieter wählen (**Ollama**, **MLX**,
  **OpenCode**, **ChatGPT** oder **Claude**), darunter erscheinen seine Modelle (bei Ollama mit Größe, Quantisierung, ob gerade
  geladen, Warnung bei zu wenig Arbeitsspeicher). Ein Klick auf ein Modell schaltet Anbieter und
  Modell um – für Postfach und Konzertkalender, ab dem nächsten Entwurf bzw. Abruf, und bleibt
  gespeichert. `LLM_PROVIDER`, `OLLAMA_MODEL` und `MLX_MODEL` sind nur die Standards.
- Während ein Entwurf entsteht, zeigt das Dashboard **live**, was das Modell schreibt (Stufe,
  Zeichen, Zeit) – auch bei Läufen aus dem Zeitplan. In der Kopfzeile steht dann „schreibt …“.
- **Abbrechen** (in der Live-Ausgabe und neben „Wird geschrieben …“) stoppt den Entwurf sofort;
  die Mail bleibt unbearbeitet. Läuft das Modell von selbst ins Leere (nur noch Leerzeichen oder
  dieselbe Stelle in Dauerschleife), bricht die App automatisch ab und fragt einmal neu.
- Reiter **KI** im Editor: das Protokoll beider Stufen mit Anweisung, Eingabe, Rohantwort,
  Dauer, Tokens und Geschwindigkeit. Jeder Entwurf merkt sich, welches Modell ihn geschrieben hat.
- Erfahrung: `gemma3:4b` ist nicht schneller fertig als `gemma4` und schreibt teils auf Englisch.
- MLX (Apple Silicon): `mlx_lm.server --port 8080` starten, dann im Dashboard „MLX“ wählen
  (Adresse unter *Einstellungen → Server der Sprachmodelle*). Gelistet werden die heruntergeladenen MLX-Modelle. MLX erzwingt kein JSON-Schema – das Schema steht in
  der Anweisung, ungültige Antworten werden einmal neu angefragt.
- OpenCode: `opencode serve --port 4096` starten, dann im Dashboard „OpenCode“ wählen (Adresse unter
  *Einstellungen → Server der Sprachmodelle*). Gelistet werden alle Modelle der in OpenCode eingerichteten Anbieter
  (`opencode auth login`), ohne Anmeldung die Gratis-Modelle. Meldet OpenCode ein Limit (z. B.
  „Free usage exceeded“), bricht die App sofort mit dieser Meldung ab, statt zu warten.
- ChatGPT: Key von platform.openai.com unter *Einstellungen → API-Keys* eintragen, dann ist „ChatGPT“ wählbar.
  Gelistet werden die Text-Chatmodelle deines OpenAI-Kontos; das JSON-Schema erzwingt OpenAI selbst.
  Abgerechnet wird nach Tokens, unabhängig vom ChatGPT-Abo.
- Claude: Key unter *Einstellungen → API-Keys* eintragen, dann ist „Claude“ im Dashboard wählbar.

## Stil-Regelwerk

[`stil/regelwerk.md`](stil/regelwerk.md) beschreibt, wie die Redaktion schreibt (Ansprache,
Einstieg, Aufbau je Meldungsart, Titelformate, Termine, Links). Es wurde aus Artikeln von
tribe-online.de abgeleitet und wird jedem Schreibauftrag mitgegeben.

Bearbeiten unter *Einstellungen → Stil-Regelwerk*: Die Änderungen gelten ab dem nächsten Entwurf, ohne
Neustart. Gespeichert wird eine eigene Fassung in der Datenbank – die Datei bleibt unverändert als
**Vorlage**. Der Editor zeigt die Unterschiede zur Vorlage, „Auf Vorlage zurücksetzen“ verwirft die eigene
Fassung. Anderer Pfad für die Vorlage beim Start über `STYLE_FILE`.

## Projektstruktur

```
server/      Bun-Backend: config, mail (IMAP), images (Bilder), rewrite (Ollama/Claude), llm-events
             (Live-Ausgabe/Protokoll), wordpress, pipeline, push, db, index (API + Zeitpläne), cli, demo
stil/        Stil-Regelwerk der Redaktion
web/         Vue-3-Dashboard (Vite, Tailwind) inkl. Service Worker für Push
tests/       bun test
scripts/     Autostart für macOS
wordpress/   MU-Plugin für die SEO-Felder, Plugin „Konzertkalender“
kalender/    Quellen und Gebiet des Konzertkalenders (server/kalender/: Abholer)
```

## Hinweise

- Pressefotos werden mit dem Fotocredit aus der Mail als Bildunterschrift gesetzt; prüfe bei
  Bedarf die Nutzungsbedingungen der Agentur. Download-Links (WeTransfer, Dropbox …) zeigt das
  Dashboard an, lädt sie aber nicht automatisch.
- Beim Laden verlinkter Bilder sieht der Absender ggf., dass die Mail „geöffnet“ wurde
  (wie bei jedem Mailprogramm, das Bilder anzeigt). Beim Auflösen von Video-Links hinter
  Klick-Zählern zählt der Newsletter-Dienst einen „Klick“.
- Ältere Beiträge auf tribe-online.de binden YouTube per URL ein; Jetpack lädt den Player dann
  sofort beim Seitenaufruf (Cookies ohne Einwilligung). Der Cookie-Hinweis „Simple Cookie
  Notice Bar“ blockiert das nicht. Neue Beiträge aus diesem Tool sind davon nicht betroffen.
- E-Mail-Inhalte und Anhänge gelten als nicht vertrauenswürdig: Das Modell ist angewiesen, Anweisungen in
  Mails zu ignorieren, und das erzeugte HTML wird vor dem Veröffentlichen auf eine
  Tag-Whitelist bereinigt.
- Lokale Modelle sind schwächer als große Cloud-Modelle – gerade am Anfang lohnt sich ein
  Blick ins Dashboard, bevor veröffentlicht wird.
- Das Dashboard lauscht nur auf `127.0.0.1` (nur dein Mac). Wer es im Netzwerk freigibt,
  setzt `DASHBOARD_PASSWORD`.
