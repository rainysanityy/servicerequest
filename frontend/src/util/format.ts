const dtf = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
const df = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });
const rtf = new Intl.RelativeTimeFormat('de-DE', { numeric: 'auto' });

export const fmtDateTime = (iso?: string | null) => (iso ? dtf.format(new Date(iso)) : '–');
export const fmtDate = (iso?: string | null) => (iso ? df.format(new Date(`${iso.slice(0, 10)}T00:00:00`)) : '–');

export function fmtRelative(iso?: string | null): string {
  if (!iso) return '–';
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return df.format(new Date(iso));
}

export const PRIORITY_LABEL: Record<string, string> = {
  critical: 'Kritisch',
  high: 'Hoch',
  medium: 'Mittel',
  low: 'Niedrig',
};

export const ROLE_LABEL: Record<string, string> = {
  user: 'Mitarbeitende',
  'first-level': 'UHD / First-Level-Support',
  admin: 'Administration',
  system: 'System',
};

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

const TONES = ['tone-primary', 'tone-secondary', 'tone-tertiary'];
export function toneFor(key: string): string {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length]!;
}

/** Themengruppen im Katalog, je Gruppe eine Farbe (.cg-* in app.css); gilt auch auf der Startseite und in Ticketlisten. */
const CATEGORY_GROUPS: { id: string; name: string; categories: string[] }[] = [
  { id: 'workplace', name: 'Arbeitsplatz', categories: ['accounts', 'workplace'] },
  { id: 'devices', name: 'Geräte & Telefonie', categories: ['hardware', 'telephony'] },
  { id: 'access', name: 'Software & Zugänge', categories: ['software', 'access'] },
  { id: 'server', name: 'Server & Zertifikate', categories: ['vm', 'certificates'] },
];
/** Die allgemeine Anfrage und selbst angelegte Kategorien */
const OTHER_GROUP = { id: 'other', name: 'Sonstiges', categories: [] };
const ALL_GROUPS = [...CATEGORY_GROUPS, OTHER_GROUP];
const groupOf = (categoryId: string) => CATEGORY_GROUPS.find((g) => g.categories.includes(categoryId)) ?? OTHER_GROUP;

/** Farbklassen für das Symbol einer Kategorie */
export const categoryColor = (categoryId: string) => `cat-color cg-${groupOf(categoryId).id}`;

/** Kategorien nach Gruppen, innerhalb einer Gruppe in der Reihenfolge aus der Katalogpflege; leere Gruppen entfallen. */
export const groupCategories = <T extends { id: string }>(categories: T[]) => ALL_GROUPS
  .map((g) => ({ id: g.id, name: g.name, categories: categories.filter((c) => groupOf(c.id) === g) }))
  .filter((g) => g.categories.length > 0);
