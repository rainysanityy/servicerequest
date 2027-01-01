/** Kalenderdatei (RFC 5545) für einen Termin. Entsteht im Browser, es geht nichts an einen Kalenderdienst. */
export interface CalendarEntry {
  /** bleibt je Buchung gleich: erneutes Öffnen aktualisiert den Eintrag, statt ihn zu verdoppeln */
  id: string; title: string; place?: string | undefined; note?: string | undefined; from: string; to: string;
  /** noch nicht bestätigt */
  tentative?: boolean;
}
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/([;,])/g, '\\$1').replace(/[\u0000-\u001f\u007f]/g, ' ');
const utc = (t: string | number) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '');
/** Zeilen dürfen höchstens 75 Byte lang sein; Folgezeilen beginnen mit einem Leerzeichen. */
function fold(line: string): string {
  const enc = new TextEncoder();
  let out = '', len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > 74) { out += '\r\n '; len = 1; }
    out += ch; len += n;
  }
  return out;
}

export function toIcs(e: CalendarEntry, host: string, now = Date.now()): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//IT-Service-Portal//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${e.id}@${host}`, `SEQUENCE:${Math.floor(now / 1000)}`, `DTSTAMP:${utc(now)}`, `DTSTART:${utc(e.from)}`, `DTEND:${utc(e.to)}`,
    `SUMMARY:${esc(e.tentative ? `${e.title} (angefragt)` : e.title)}`,
    ...(e.place ? [`LOCATION:${esc(e.place)}`] : []), ...(e.note ? [`DESCRIPTION:${esc(e.note)}`] : []),
    `STATUS:${e.tentative ? 'TENTATIVE' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}

/** Dateiname ohne Umlaute, damit ihn jedes System übernimmt */
const ascii = (s: string) => s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function downloadIcs(e: CalendarEntry): void {
  const url = URL.createObjectURL(new Blob([toIcs(e, window.location.hostname || 'portal')], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${ascii(e.title).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'Termin'}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
