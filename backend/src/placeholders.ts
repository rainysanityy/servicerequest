/**
 * Platzhalter in Antwortvorlagen und Standardlösungen. Das Frontend hat dieselbe Liste
 * (frontend/src/util/placeholders.ts) für das Einfügen in das Nachrichtenfeld.
 */
export interface PlaceholderCtx {
  name?: string | null; number?: string | null; title?: string | null; dueAt?: string | Date | null;
  status?: string | null; agent?: string | null; item?: string | null;
}
export const PLACEHOLDERS = ['{Name}', '{Ticketnummer}', '{Titel}', '{Antrag}', '{Status}', '{Zieltermin}', '{Bearbeiter}'] as const;

export function fillPlaceholders(text: string, c: PlaceholderCtx): string {
  const due = c.dueAt ? new Date(c.dueAt) : null;
  const dueText = due && !Number.isNaN(due.getTime())
    ? due.toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }) + ' Uhr'
    : 'in Kürze';
  const map: Record<string, string> = {
    '{Name}': c.name ?? '', '{Ticketnummer}': c.number ?? '', '{Titel}': c.title ?? '', '{Antrag}': c.item ?? c.title ?? '',
    '{Status}': c.status ?? '', '{Zieltermin}': dueText, '{Bearbeiter}': c.agent ?? 'Ihr Service Desk',
  };
  return text.replace(/\{(Name|Ticketnummer|Titel|Antrag|Status|Zieltermin|Bearbeiter)\}/g, (m) => map[m] ?? m)
    .replace(/Hallo ,/g, 'Hallo,');
}
