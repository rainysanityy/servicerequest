/** Platzhalter in Antwortvorlagen (gleiche Liste wie backend/src/placeholders.ts). */
export interface PlaceholderCtx {
  name?: string | null; number?: string | null; title?: string | null; dueAt?: string | null;
  status?: string | null; agent?: string | null; item?: string | null;
}
export const PLACEHOLDER_HELP = '{Name}, {Ticketnummer}, {Titel}, {Antrag}, {Status}, {Zieltermin}, {Bearbeiter}';

export function fillPlaceholders(text: string, c: PlaceholderCtx): string {
  const due = c.dueAt ? new Date(c.dueAt) : null;
  const dueText = due && !Number.isNaN(due.getTime())
    ? `${due.toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} Uhr`
    : 'in Kürze';
  const map: Record<string, string> = {
    '{Name}': c.name ?? '', '{Ticketnummer}': c.number ?? '', '{Titel}': c.title ?? '', '{Antrag}': c.item ?? c.title ?? '',
    '{Status}': c.status ?? '', '{Zieltermin}': dueText, '{Bearbeiter}': c.agent ?? 'Ihr Service Desk',
  };
  return text.replace(/\{(Name|Ticketnummer|Titel|Antrag|Status|Zieltermin|Bearbeiter)\}/g, (m) => map[m] ?? m).replace(/Hallo ,/g, 'Hallo,');
}
