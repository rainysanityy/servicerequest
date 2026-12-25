/**
 * Admins, die vor dem Zurückstellen der Dienststellen nur ihre eigene verwalten durften (Migration 029). In Keycloak haben sie
 * weiter die Rolle admin; das Portal behandelt sie als UHD, bis die Administration ihre Rolle neu vergibt.
 */
import type { DbClient } from './db.js';

export async function adminsOnHold(db: DbClient, subs: string[]): Promise<Set<string>> {
  if (!subs.length) return new Set();
  return new Set((await db.query<{ sub: string }>('SELECT sub FROM admins_on_hold WHERE sub = ANY($1::text[])', [subs])).rows.map((r) => r.sub));
}

export async function releaseAdminHold(db: DbClient, sub: string): Promise<void> {
  await db.query('DELETE FROM admins_on_hold WHERE sub = $1', [sub]);
}
