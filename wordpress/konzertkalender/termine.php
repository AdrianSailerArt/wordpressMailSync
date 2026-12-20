<?php
/**
 * Termine für Maschinen: strukturierte Daten (schema.org/MusicEvent) unter der Liste und je Termin eine
 * ICS-Datei zum Speichern im eigenen Kalender (?kk_ics=<ID>).
 */

if (!defined('ABSPATH')) exit;

/** Mehr Termine zeichnet die Liste nicht aus, damit die Seite klein bleibt */
const KK_JSONLD_MAX = 100;
/** Veranstalter nennen nur den Beginn – so lange blockt ein Termin den Kalender */
const KK_ICS_STUNDEN = 3;

/** Beginn als Zeitpunkt; null ohne Uhrzeit oder bei unlesbarem Datum */
function kk_start($e) {
    if ($e['time'] === '') return null;
    $start = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $e['date'] . ' ' . $e['time'], wp_timezone());
    return $start ?: null;
}

/** Titel als reiner Text – WordPress speichert „&“ darin als „&amp;“ */
function kk_titel($e) {
    return html_entity_decode($e['title'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

/** „abgesagt“, „verschoben“, „neu“ (neuer Termin), „ausverkauft“ oder '' */
function kk_status_art($status) {
    $s = kk_fold($status);
    foreach ([
        'abgesagt' => '/abgesagt|cancel|annul/', 'neu' => '/neuer termin|reschedul|verlegt/',
        'verschoben' => '/verschoben|postpon|report/', 'ausverkauft' => '/ausverkauft|sold ?out|complet/',
    ] as $art => $pattern) {
        if (preg_match($pattern, $s)) return $art;
    }
    return '';
}

/* ---------------------------------------------------------------- schema.org */

/** Ein Termin als MusicEvent; null ohne Location, weil Suchmaschinen sie verlangen. */
function kk_schema_event($e, $page) {
    if ($e['venue'] === '' && $e['city'] === '') return null;
    $start = kk_start($e);
    $art = kk_status_art($e['status']);
    $status = ['abgesagt' => 'EventCancelled', 'verschoben' => 'EventPostponed', 'neu' => 'EventRescheduled'];
    $event = [
        '@type' => 'MusicEvent',
        'name' => $e['title'] !== '' ? kk_titel($e) : implode(', ', $e['artists']),
        'startDate' => $start ? $start->format('c') : $e['date'],
        'eventStatus' => 'https://schema.org/' . ($status[$art] ?? 'EventScheduled'),
        'eventAttendanceMode' => 'https://schema.org/OfflineEventAttendanceMode',
        'url' => $page . '#kk-' . $e['id'],
        'location' => [
            '@type' => 'Place',
            'name' => $e['venue'] !== '' ? $e['venue'] : $e['city'],
            'address' => array_filter(['@type' => 'PostalAddress', 'addressLocality' => $e['city'], 'addressCountry' => $e['country']]),
        ],
    ];
    if ($e['artists']) $event['performer'] = array_map(function ($a) { return ['@type' => 'MusicGroup', 'name' => $a]; }, $e['artists']);
    if ($e['info'] !== '') $event['description'] = preg_replace('/\s+/', ' ', $e['info']);
    if ($e['url'] !== '') {
        $event['offers'] = ['@type' => 'Offer', 'url' => $e['url']];
        if ($art === 'ausverkauft') $event['offers']['availability'] = 'https://schema.org/SoldOut';
    }
    return $event;
}

/** Strukturierte Daten zu den angezeigten Terminen. JSON_HEX_TAG: ein „</script>“ im Text kann den Block nicht beenden. */
function kk_render_schema($events) {
    $page = get_permalink() ?: home_url('/');
    $items = array_values(array_filter(array_map(function ($e) use ($page) { return kk_schema_event($e, $page); }, array_slice($events, 0, KK_JSONLD_MAX))));
    if (!$items) return '';
    $json = wp_json_encode(['@context' => 'https://schema.org', '@graph' => $items], JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES);
    return $json ? '<script type="application/ld+json">' . $json . '</script>' : '';
}

/* ---------------------------------------------------------------- ICS */

function kk_ics_url($id) {
    return add_query_arg('kk_ics', (int) $id, home_url('/'));
}

/** Sonderzeichen nach RFC 5545 maskieren */
function kk_ics_text($text) {
    $text = str_replace(["\r\n", "\r"], "\n", (string) $text);
    return str_replace(['\\', ';', ',', "\n"], ['\\\\', '\\;', '\\,', '\\n'], $text);
}

/** Zeilen auf 75 Byte umbrechen, ohne Umlaute zu zerschneiden */
function kk_ics_fold($line) {
    $out = '';
    $length = 0;
    foreach (preg_split('//u', $line, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $char) {
        if ($length + strlen($char) > 75) {
            $out .= "\r\n ";
            $length = 1;
        }
        $out .= $char;
        $length += strlen($char);
    }
    return $out;
}

function kk_ics($e, $modified) {
    $utc = new DateTimeZone('UTC');
    $start = kk_start($e);
    $art = kk_status_art($e['status']);
    $title = ($e['status'] !== '' ? '[' . $e['status'] . '] ' : '') . implode(', ', $e['artists'] ?: [kk_titel($e)]);
    $description = array_filter([$e['info'], $start ? 'Ende geschätzt.' : 'Beginn nicht bekannt.', $e['url'], 'Angaben ohne Gewähr, maßgeblich ist der Veranstalter.']);
    $lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Konzertkalender//' . KK_VERSION . '//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT'];
    $lines[] = 'UID:kk-' . $e['id'] . '@' . wp_parse_url(home_url(), PHP_URL_HOST);
    $lines[] = 'DTSTAMP:' . gmdate('Ymd\THis\Z', $modified);
    if ($start) {
        $lines[] = 'DTSTART:' . $start->setTimezone($utc)->format('Ymd\THis\Z');
        $lines[] = 'DTEND:' . $start->modify('+' . KK_ICS_STUNDEN . ' hours')->setTimezone($utc)->format('Ymd\THis\Z');
    } else {
        $day = new DateTimeImmutable($e['date'], $utc);
        $lines[] = 'DTSTART;VALUE=DATE:' . $day->format('Ymd');
        $lines[] = 'DTEND;VALUE=DATE:' . $day->modify('+1 day')->format('Ymd');
    }
    $lines[] = 'SUMMARY:' . kk_ics_text($title);
    $lines[] = 'LOCATION:' . kk_ics_text(implode(', ', array_filter([$e['venue'], $e['city'], $e['country']])));
    $lines[] = 'DESCRIPTION:' . kk_ics_text(implode("\n", $description));
    if ($e['url'] !== '') $lines[] = 'URL:' . $e['url'];
    $lines[] = 'STATUS:' . ($art === 'abgesagt' ? 'CANCELLED' : ($art === 'verschoben' ? 'TENTATIVE' : 'CONFIRMED'));
    array_push($lines, 'END:VEVENT', 'END:VCALENDAR');
    return implode("\r\n", array_map('kk_ics_fold', $lines)) . "\r\n";
}

/** Nur veröffentlichte Termine – Entwürfe und fremde Beiträge gibt es hier nicht. */
add_action('template_redirect', function () {
    if (!isset($_GET['kk_ics']) || !is_string($_GET['kk_ics'])) return;
    $post = get_post(absint($_GET['kk_ics']));
    $e = $post && $post->post_type === KK_POST_TYPE && $post->post_status === 'publish' ? kk_event($post) : null;
    if (!$e || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $e['date'])) wp_die('Diesen Termin gibt es nicht mehr.', 'Termin nicht gefunden', ['response' => 404]);
    nocache_headers();
    header('Content-Type: text/calendar; charset=utf-8');
    header('Content-Disposition: attachment; filename="konzert-' . $e['date'] . '-' . $post->ID . '.ics"');
    header('X-Robots-Tag: noindex');
    echo kk_ics($e, (int) get_post_modified_time('U', true, $post));
    exit;
});
