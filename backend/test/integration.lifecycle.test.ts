/**
 * Inaktive Konten (CI-Job "Datenbank", INTEGRATION_PG=1): Sperren, Schonfrist, Entsperren, Löschen.
 * Keycloak wird durch eine kleine In-Memory-Attrappe ersetzt; die Datenbank ist echt (portal_app).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { runAccountLifecycle } from '../src/accountLifecycle.js';
import { cleanupDeletedAccount } from '../src/accountCleanup.js';
import { KeycloakAdmin, type KcUser } from '../src/keycloakAdmin.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const DAY = 86_400_000;
const run = randomUUID().slice(0, 8);

class FakeKc {
  users = new Map<string, KcUser>();
  admins = new Set<string>();
  logins = new Map<string, number>();
  records = true;
  async recordsLogins() { return this.records; }
  async lastLogin(id: string) { return this.logins.get(id) ?? null; }
  async searchUsers(_q: string, first: number, max: number) {
    const all = [...this.users.values()];
    return { users: all.slice(first, first + max), total: all.length };
  }
  async lifecycleExemptIds() { return this.admins; }
  async setEnabled(id: string, enabled: boolean) { this.users.get(id)!.enabled = enabled; }
  async logout() { /* nichts */ }
  async deleteUser(id: string) { this.users.delete(id); }
}

describe.skipIf(!enabled)('Inaktive Konten sperren und löschen', () => {
  let pool: pg.Pool;
  const kc = new FakeKc();
  const t0 = Date.now();
  const add = (name: string, createdDaysAgo: number) => {
    const u: KcUser = { id: `${name}-${run}`, username: `${name}-${run}`, enabled: true, createdTimestamp: t0 - createdDaysAgo * DAY };
    kc.users.set(u.id, u);
    return u;
  };
  const old = add('alt', 400);          // nie im Portal angemeldet
  const active = add('aktiv', 400);      // vor 10 Tagen im Portal
  const admin = add('admin', 400);       // Admin -> ausgenommen
  const fresh = add('neu', 5);           // gerade registriert
  const bastion = add('bastion', 400);   // nutzt nur Werkbank/Bastion, nie das Portal
  kc.admins.add(admin.id);
  const opts = { lockDays: 90, deleteDays: 180 };
  const at = (days: number) => new Date(t0 + days * DAY);
  const lc = (sub: string) => kc.users.get(sub) ? kc.users.get(sub)!.enabled : 'gelöscht';

  beforeAll(async () => {
    pool = new pg.Pool({ max: 2 });
    await pool.query(
      `INSERT INTO user_profiles (sub, username, display_name, email, last_seen) VALUES ($1,$1,'Aktiv','aktiv@firma.de', now() - interval '10 days')`,
      [active.id],
    );
  });
  afterAll(async () => { await pool?.end(); });

  it('Einführung: Schonfrist – niemand wird sofort gesperrt', async () => {
    const r = await runAccountLifecycle(pool, kc as unknown as KeycloakAdmin, opts, at(0));
    expect(r.locked.filter((n) => n.endsWith(run))).toEqual([]);
    expect([lc(old.id), lc(active.id), lc(admin.id), lc(fresh.id)]).toEqual([true, true, true, true]);
  });

  it('zeichnet Keycloak keine Anmeldungen auf, wird nichts gesperrt', async () => {
    kc.records = false;
    const r = await runAccountLifecycle(pool, kc as unknown as KeycloakAdmin, opts, at(91));
    kc.records = true;
    expect(r).toMatchObject({ noEvents: true, locked: [], deleted: [] });
    expect(lc(old.id)).toBe(true);
  });

  it('ist Keycloak nicht abfragbar, bricht der Lauf ab, ohne zu sperren', async () => {
    const broken = Object.assign(Object.create(kc) as FakeKc, { lastLogin: async () => { throw new Error('weg'); } });
    await expect(runAccountLifecycle(pool, broken as unknown as KeycloakAdmin, opts, at(91))).rejects.toThrow('weg');
    expect([lc(old.id), lc(bastion.id)]).toEqual([true, true]);
  });

  it('nach 90 Tagen ohne Anmeldung gesperrt, Admin ausgenommen', async () => {
    await pool.query("UPDATE user_profiles SET last_seen = now() + interval '60 days' WHERE sub = $1", [active.id]); // aktiv geblieben
    kc.logins.set(bastion.id, at(80).getTime());                  // Anmeldung an einer anderen Anwendung
    const r = await runAccountLifecycle(pool, kc as unknown as KeycloakAdmin, opts, at(91));
    kc.logins.clear();                                            // Keycloak hat das Ereignis inzwischen gelöscht
    expect(lc(bastion.id)).toBe(true);
    expect(r.locked).toEqual(expect.arrayContaining([old.username, fresh.username]));
    expect([lc(old.id), lc(active.id), lc(admin.id)]).toEqual([false, true, true]);
    const audit = await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'system.account.lock_inactive' AND entity_id = $1", [old.username]);
    expect(audit.rows[0].n).toBe(1);
  });

  it('entsperrt -> Frist beginnt neu; inaktiv gesperrt -> nach 180 Tagen gelöscht', async () => {
    kc.users.get(fresh.id)!.enabled = true;                       // Admin entsperrt "neu"
    await runAccountLifecycle(pool, kc as unknown as KeycloakAdmin, opts, at(100));
    const r = await runAccountLifecycle(pool, kc as unknown as KeycloakAdmin, opts, at(181));
    expect(r.deleted).toContain(old.username);
    expect(lc(old.id)).toBe('gelöscht');
    expect(lc(fresh.id)).toBe(true);                              // seit Entsperren erst 81 Tage
    expect(lc(admin.id)).toBe(true);
    expect(lc(bastion.id)).toBe(false);                           // 101 Tage nach der gemerkten Anmeldung gesperrt, nicht gelöscht
    expect(r.locked).toContain(bastion.username);
  });

  it('Löschen räumt Freischaltung, Vertretungen, Pilot-Eintrag, Meldungen und Rollen mit auf', async () => {
    const lead = `leitung-${run}`, other = `kollegin-${run}`;
    const mail = (n: string) => `${n}@firma.de`;
    for (const n of [lead, other]) {
      await pool.query(`INSERT INTO user_profiles (sub, username, display_name, email, roles) VALUES ($1,$1,$1,$2,'{first-level,user}')`, [n, mail(n)]);
      await pool.query(`INSERT INTO approver_verifications (sub, state, department) VALUES ($1, 'approved', 'Vertrieb')`, [n]);
    }
    await pool.query('INSERT INTO approval_delegations (approver_email, delegate_email, from_date) VALUES ($1, $2, CURRENT_DATE), ($2, $1, CURRENT_DATE)', [mail(lead), mail(other)]);
    await pool.query('INSERT INTO pilot_users (username) VALUES ($1)', [lead]);
    const count = async (sql: string, v: string) => (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, [v])).rows[0]!.n;
    expect(await count('notifications WHERE recipient_sub = $1', lead)).toBeGreaterThan(0);

    const r = await cleanupDeletedAccount(pool, lead, lead);
    expect(r).toMatchObject({ approver: true, delegations: 2, pilot: true });
    expect(await count('approver_verifications WHERE sub = $1', lead)).toBe(0);
    expect(await count('approval_delegations WHERE approver_email = $1 OR delegate_email = $1', mail(lead))).toBe(0);
    expect(await count('pilot_users WHERE username = $1', lead)).toBe(0);
    expect(await count('notifications WHERE recipient_sub = $1', lead)).toBe(0);
    expect(await count(`user_profiles WHERE sub = $1 AND roles = '{}'`, lead)).toBe(1);
    // die andere Person behält ihre Freischaltung und ihre Rollen
    expect(await count(`approver_verifications WHERE sub = $1 AND state = 'approved'`, other)).toBe(1);
    expect(await count(`user_profiles WHERE sub = $1 AND roles <> '{}'`, other)).toBe(1);
  });

  it('manuell gesperrte Konten werden nie gelöscht', async () => {
    const manual = add('manuell', 400);
    manual.enabled = false;                                       // von der Administration gesperrt
    await runAccountLifecycle(pool, kc as unknown as KeycloakAdmin, opts, at(500));
    expect(lc(manual.id)).toBe(false);
  });
});
