import type pg from 'pg';

/**
 * Zugangssperre für Mitarbeitende (Administration → Übersicht → Zugang für Mitarbeitende).
 * Gesperrt: Nur Konten mit Rolle UHD oder Admin dürfen die API nutzen; alle anderen erhalten 423
 * mit dem hinterlegten Hinweis. Gespeichert in portal_settings ('access.lock'), 5 s zwischengespeichert.
 */
export interface AccessLock { enabled: boolean; message: string; since: string | null; byName: string | null }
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
      v = { enabled: p.enabled === true, message: typeof p.message === 'string' ? p.message : '', since: p.since ?? null, byName: p.byName ?? null };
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
