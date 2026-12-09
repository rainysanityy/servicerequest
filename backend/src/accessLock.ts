import type pg from 'pg';

/**
 * Zugangssperre für Mitarbeitende (Administration → Übersicht → Zugang für Mitarbeitende).
 * Gesperrt: Nur Konten mit Rolle UHD oder Admin dürfen die API nutzen; alle anderen erhalten 423
 * mit dem hinterlegten Hinweis. Mit pilot = true dürfen zusätzlich die Konten der Pilotgruppe
 * (Tabelle pilot_users, Personalnummer) hinein. Gespeichert in portal_settings ('access.lock'), 5 s zwischengespeichert.
 * Ein Wartungsfenster ersetzt eine Pilot-Sperre vorübergehend durch eine volle Sperre (resume) und stellt sie danach wieder her.
 */
export interface AccessLock {
  enabled: boolean; message: string; since: string | null; byName: string | null;
  pilot?: boolean;
  /** während eines Wartungsfensters: die vorher aktive Sperre, die danach wiederhergestellt wird */
  resume?: AccessLock | null;
}
export const DEFAULT_LOCK_MESSAGE = 'Das Portal ist vorübergehend nur für den Service Desk geöffnet. Bitte versuchen Sie es später erneut.';
const OFF: AccessLock = { enabled: false, message: '', since: null, byName: null };

let cache: { at: number; v: AccessLock } | null = null;

export async function getAccessLock(db: pg.Pool | pg.PoolClient, fresh = false): Promise<AccessLock> {
  if (!fresh && cache && Date.now() - cache.at < 5_000) return cache.v;
  const row = (await db.query<{ value: string }>(`SELECT value FROM portal_settings WHERE key = 'access.lock'`)).rows[0];
  let v = OFF;
  if (row) {
    try {
      const p = JSON.parse(row.value) as Partial<AccessLock>;
      v = { enabled: p.enabled === true, message: typeof p.message === 'string' ? p.message : '', since: p.since ?? null, byName: p.byName ?? null,
        pilot: p.enabled === true && p.pilot === true, resume: p.resume && typeof p.resume === 'object' ? p.resume : null };
    } catch { v = OFF; }
  }
  cache = { at: Date.now(), v };
  return v;
}

export async function saveAccessLock(db: pg.PoolClient, v: AccessLock): Promise<void> {
  await db.query(
    `INSERT INTO portal_settings (key, value) VALUES ('access.lock', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify(v)]);
  cache = null;
}

export function invalidateAccessLock(): void { cache = null; }

let pilotCache: { at: number; v: Set<string> } | null = null;

/** Gehört das Konto zur Pilotgruppe? (Personalnummer, 5 s zwischengespeichert) */
export async function isPilotUser(db: pg.Pool | pg.PoolClient, username: string): Promise<boolean> {
  if (!pilotCache || Date.now() - pilotCache.at >= 5_000) {
    const { rows } = await db.query<{ username: string }>('SELECT username FROM pilot_users');
    pilotCache = { at: Date.now(), v: new Set(rows.map((r) => r.username)) };
  }
  return pilotCache.v.has(username.toLowerCase());
}

export function invalidatePilot(): void { pilotCache = null; }
