/** Rechenregeln des Fuhrparks ohne Datenbank. */
export interface Span { from: number; to: number }

/**
 * Frühester Beginn ab `from`, zu dem die gewünschte Dauer frei ist. Gleich `from`, wenn sofort frei; null bei einer Sperre ohne Ende.
 * Ein Ende genau zum Beginn des nächsten ist kein Konflikt.
 */
export function freeFrom(busy: Span[], from: number, to: number): number | null {
  const length = to - from;
  let start = from;
  for (const b of [...busy].sort((x, y) => x.from - y.from)) {
    if (b.to <= start) continue;
    if (b.from >= start + length) break;
    start = b.to;
  }
  return Number.isFinite(start) ? start : null;
}

export type FileMime = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
/** Dateityp am Inhalt erkennen, nicht an der Endung. Erwartet Base64. */
export function sniff(base64: string): FileMime | null {
  const head = atob(base64.slice(0, 16));
  if (head.startsWith('%PDF-')) return 'application/pdf';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
}
