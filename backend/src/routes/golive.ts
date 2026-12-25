import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { PORTAL_GROUPS, type KeycloakAdmin } from '../keycloakAdmin.js';
import { sitesOn } from '../siteSwitch.js';
import { runSecurityAudit, type AuditOptions } from '../securityAudit.js';

/**
 * Administration → Go-live: prüft automatisch, was vor dem Start erledigt sein sollte, und führt
 * organisatorische Punkte zum Abhaken (gespeichert in portal_settings 'golive.manual').
 * Die Sicherung erfolgt über die VM und erscheint nur als Punkt zum Abhaken.
 */
type Status = 'ok' | 'warn' | 'fail' | 'info';
export interface GoLiveCheck { id: string; title: string; status: Status; detail: string; hint?: string; link?: string }

export const MANUAL_ITEMS: { id: string; title: string; hint: string }[] = [
  { id: 'vm_backup', title: 'VM-Sicherung eingerichtet und Wiederherstellung einmal getestet', hint: 'Die Sicherung des Portals läuft über die Sicherung der gesamten VM.' },
  { id: 'dns', title: 'DNS-Name im Netz eingerichtet und Portal darüber erreichbar', hint: 'Mitarbeitende sollen den Namen statt der IP-Adresse nutzen.' },
  { id: 'privacy', title: 'Datenschutz (und ggf. Personalrat) über Statistik, Prognosen, Zufriedenheit und XML-Export informiert', hint: 'Grundlage: Datenschutzkonzept im Ordner docs.' },
  { id: 'contact', title: 'Telefonnummer des Service Desks in Servicezeiten-Hinweis und Selbsthilfe-Artikeln eingetragen', hint: 'Der Hilfe-Assistent verweist bei dringenden Störungen auf das Telefon.' },
  { id: 'pilot', title: 'Pilotbetrieb mit einer kleinen Gruppe abgeschlossen', hint: 'Tipp: Zugang sperren und nur die Pilotgruppe zulassen (Administration → Pilot & Feedback); Rückmeldungen kommen über den Knopf „Feedback“.' },
  { id: 'announce', title: 'Mitarbeitende über den Start informiert (Adresse, Registrierung mit Personalnummer, Benutzerhandbuch)', hint: 'Das Benutzerhandbuch liegt unter docs/pdf.' },
];

const Manual = z.object({ id: z.string().max(40), done: z.boolean() }).strict();
const Complete = z.object({ done: z.boolean() }).strict();

interface ManualState { [id: string]: { done: boolean; by: string; at: string } }

async function setting<T>(db: pg.Pool | pg.PoolClient, key: string): Promise<T | null> {
  const r = (await db.query<{ value: string }>('SELECT value FROM portal_settings WHERE key = $1', [key])).rows[0];
  if (!r) return null;
  try { return JSON.parse(r.value) as T; } catch { return null; }
}
async function save(db: pg.PoolClient, key: string, v: unknown) {
  await db.query(`INSERT INTO portal_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(v)]);
}

export async function goLiveChecks(pool: pg.Pool, kc: KeycloakAdmin | null, options: AuditOptions, pnPattern: string): Promise<GoLiveCheck[]> {
  const checks: GoLiveCheck[] = [];
  const add = (c: GoLiveCheck) => checks.push(c);
  const q = async <T>(sql: string, p: unknown[] = []) => (await pool.query(sql, p)).rows as T[];

  // ---- Testdaten / Werkszustand
  const [reset] = await q<{ at: Date | null }>(`SELECT max(ts) AS at FROM audit_log WHERE action = 'admin.factory_reset'`);
  const [tk] = await q<{ total: number; before: number }>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE $1::timestamptz IS NULL OR created_at < $1)::int AS before FROM tickets`, [reset?.at ?? null]);
  add(reset?.at
    ? { id: 'reset', title: 'Testdaten entfernt (Werkszustand)', status: 'ok', detail: `Werkszustand am ${reset.at.toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })} hergestellt; seitdem ${tk?.total ?? 0} Tickets` }
    : { id: 'reset', title: 'Testdaten entfernt (Werkszustand)', status: (tk?.total ?? 0) > 0 ? 'warn' : 'ok',
      detail: (tk?.total ?? 0) > 0 ? `noch kein Werkszustand protokolliert – ${tk?.total} Tickets vorhanden (vermutlich Tests)` : 'keine Tickets vorhanden',
      hint: (tk?.total ?? 0) > 0 ? 'Auf dem Server: ./scripts/factory-reset.sh (löscht Tickets und Konten, legt den Admin neu an)' : undefined });

  // ---- Konten (Keycloak)
  if (kc) {
    try {
      const [admins, uhd] = await Promise.all([kc.groupMemberIds(PORTAL_GROUPS.admin), kc.groupMemberIds(PORTAL_GROUPS['first-level'])]);
      const adminUsers = await Promise.all([...admins].slice(0, 50).map((id) => kc.getUser(id)));
      const re = pnPattern === 'off' ? null : new RegExp(pnPattern);
      const badPn = re ? adminUsers.filter((u) => !re.test(u.username)).map((u) => u.username) : [];
      add({ id: 'admin_pn', title: 'Admin-Konten mit Personalnummer', status: badPn.length ? 'warn' : 'ok', link: '/admin/rollen',
        detail: badPn.length ? `ohne Personalnummer: ${badPn.join(', ')}` : `${adminUsers.length} Admin-Konto/-Konten mit Personalnummer`,
        hint: badPn.length ? 'Admin mit Personalnummer anlegen (Werkszustand oder Registrierung + Rolle) und Altkonten löschen' : undefined });
      add({ id: 'admin_count', title: 'Mindestens zwei Admins (Vertretung)', status: admins.size >= 2 ? 'ok' : 'warn', link: '/admin/rollen',
        detail: `${admins.size} Admin(s), ${uhd.size} UHD`, hint: admins.size < 2 ? 'Zweites Admin-Konto anlegen, damit niemand ausgesperrt wird' : undefined });
      const privileged = [...new Set([...admins, ...uhd])].slice(0, 200);
      const noOtp: string[] = [];
      await Promise.all(privileged.map(async (id) => {
        if (!(await kc.credentials(id)).some((c) => c.type === 'otp')) noOtp.push((await kc.getUser(id)).username);
      }));
      add({ id: 'otp', title: 'Zwei-Faktor bei allen UHD- und Admin-Konten', status: noOtp.length ? 'fail' : 'ok', link: '/admin/rollen',
        detail: noOtp.length ? `ohne 2FA: ${noOtp.sort().join(', ')}` : `alle ${privileged.length} Konten eingerichtet`,
        hint: noOtp.length ? 'Benutzer & Rollen → „2FA erzwingen“' : undefined });
      if (uhd.size === 0) add({ id: 'uhd', title: 'UHD-Konten angelegt', status: 'warn', detail: 'noch kein Konto mit der Rolle UHD', link: '/admin/rollen' });
    } catch {
      add({ id: 'accounts', title: 'Konten prüfen', status: 'warn', detail: 'Keycloak-Verwaltung nicht erreichbar – Konten konnten nicht geprüft werden' });
    }
  } else {
    add({ id: 'accounts', title: 'Konten prüfen', status: 'warn', detail: 'Keycloak-Verwaltung nicht angebunden' });
  }

  // ---- Dienststellen: jede wählbare Dienststelle braucht jemanden, der die Tickets sieht
  const noUhd = !sitesOn() ? [] : await q<{ name: string }>(
    `SELECT s.name FROM sites s WHERE s.active AND NOT EXISTS (SELECT 1 FROM user_sites us WHERE us.site_id = s.id) ORDER BY s.sort_order`);
  if (sitesOn()) add({ id: 'sites', title: 'Jede Dienststelle hat einen UHD', status: noUhd.length ? 'warn' : 'ok', link: '/admin/dienststellen',
    detail: noUhd.length ? `ohne UHD-Konto: ${noUhd.map((s) => s.name).join(', ')}` : 'alle wählbaren Dienststellen haben UHD-Konten',
    hint: noUhd.length ? 'UHD-Konten zuordnen; bis dahin sieht nur die Administration die Tickets dieser Dienststellen' : undefined });

  // ---- Inhalte: ausgelieferte Texte angepasst?
  // „unverändert ausgeliefert“ = nie in der Administration gespeichert (kein Audit-Eintrag zur ID)
  const unchanged = async (table: 'standard_solutions' | 'reply_templates', actions: string[], extra: string) => q<{ title: string }>(
    `SELECT x.title FROM ${table} x
      WHERE x.active ${extra}
        AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.action = ANY($1::text[]) AND a.entity_id = x.id::text)
      ORDER BY x.title`, [actions]);
  const arts = await unchanged('standard_solutions', ['admin.solution.create', 'admin.solution.update'], 'AND x.self_service');
  add({ id: 'articles', title: 'Selbsthilfe-Artikel an die eigene Umgebung angepasst', status: arts.length ? 'warn' : 'ok', link: '/admin/loesungen',
    detail: arts.length ? `${arts.length} unverändert ausgeliefert: ${arts.map((a) => a.title).join(', ')}` : 'alle aktiven Artikel bearbeitet',
    hint: arts.length ? 'Programmnamen, Abläufe und Telefonnummern prüfen – oder nicht passende Artikel deaktivieren' : undefined });
  const tpls = await unchanged('reply_templates', ['admin.reply_template.create', 'admin.reply_template.update'], '');
  add({ id: 'templates', title: 'Antwortvorlagen geprüft', status: tpls.length ? 'warn' : 'ok', link: '/admin/loesungen',
    detail: tpls.length ? `${tpls.length} unverändert ausgeliefert: ${tpls.map((a) => a.title).join(', ')}` : 'alle aktiven Vorlagen bearbeitet',
    hint: tpls.length ? 'Einmal öffnen und speichern genügt, wenn der Text passt' : undefined });
  const [hours] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'admin.service_hours.update'`);
  add({ id: 'hours', title: 'Servicezeiten und Schließtage gepflegt', status: (hours?.n ?? 0) > 0 ? 'ok' : 'warn', link: '/admin/sla',
    detail: (hours?.n ?? 0) > 0 ? 'Servicezeiten wurden in der Administration gespeichert' : 'noch die Voreinstellung (Mo–Fr 8–17 Uhr)',
    hint: (hours?.n ?? 0) > 0 ? undefined : 'SLA & Servicezeiten: Zeiten, Mittagspause, Feiertage und Schließtage prüfen' });

  // ---- Technik (aus dem Sicherheits-Audit)
  try {
    const audit = await runSecurityAudit(pool, kc, options);
    const by = new Map(audit.checks.map((c) => [c.id, c]));
    const cert = by.get('tls.cert.issuer');
    if (cert) add({ id: 'cert', title: 'Zertifikat der eigenen PKI statt selbstsigniert', status: cert.status === 'ok' ? 'ok' : 'warn', detail: cert.detail ?? '', link: '/admin/zertifikat', hint: cert.hint });
    const origin = by.get('cfg.origin');
    if (origin) add({ id: 'origin', title: 'Portal-Adresse ist ein DNS-Name', status: origin.status === 'ok' ? 'ok' : 'warn', detail: origin.detail ?? '', hint: origin.hint });
    const fails = audit.checks.filter((c) => c.status === 'fail' && c.id !== 'acc.otp');
    add({ id: 'audit', title: 'Sicherheits-Audit ohne rote Punkte', status: fails.length ? 'fail' : 'ok', link: '/admin/sicherheit',
      detail: fails.length ? fails.map((c) => c.title).join(', ') : `${audit.summary.ok} Prüfungen erfüllt, ${audit.summary.warn} Hinweise`,
      hint: fails.length ? 'Details unter Administration → Sicherheit' : undefined });
    if (by.has('host.missing')) add({ id: 'host', title: 'Server-Prüfungen eingerichtet', status: 'warn', detail: 'kein Bericht vom Server', hint: 'sudo /srv/srp/app/fedora-hardening/scripts/install-security-report.sh' });
  } catch {
    add({ id: 'audit', title: 'Sicherheits-Audit', status: 'warn', detail: 'konnte nicht ausgeführt werden' });
  }

  // ---- Zugang (nur Information)
  const lock = await setting<{ enabled?: boolean; pilot?: boolean }>(pool, 'access.lock');
  const pilots = lock?.enabled && lock.pilot ? (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM pilot_users')).rows[0]?.n ?? 0 : 0;
  add({ id: 'lock', title: 'Zugang für Mitarbeitende', status: 'info',
    detail: !lock?.enabled ? 'freigegeben'
      : lock.pilot ? `nur Pilotgruppe (${pilots} Konten) sowie UHD und Administration – zum Start freigeben`
        : 'gesperrt – nur UHD und Administration (gut vor dem Pilotbetrieb; zum Start freigeben)' });
  return checks;
}

export async function goLiveRoutes(app: FastifyInstance, o: { pool: pg.Pool; kc: KeycloakAdmin | null; options: AuditOptions; pnPattern: string }) {
  const { pool } = o;
  const admin = requireRole(pool, 'admin');

  app.get('/api/admin/golive', { preHandler: admin, config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async () => {
    const [checks, manual, done] = await Promise.all([
      goLiveChecks(pool, o.kc, o.options, o.pnPattern),
      setting<ManualState>(pool, 'golive.manual'),
      setting<{ at: string; by: string }>(pool, 'golive.done'),
    ]);
    const m = MANUAL_ITEMS.map((i) => ({ ...i, done: !!manual?.[i.id]?.done, by: manual?.[i.id]?.by ?? null, at: manual?.[i.id]?.at ?? null }));
    const open = checks.filter((c) => c.status === 'fail' || c.status === 'warn').length + m.filter((i) => !i.done).length;
    return { checks, manual: m, done, open };
  });

  /** Kurzstatus für die Übersicht (ohne Sicherheits-Audit). */
  app.get('/api/admin/golive/status', { preHandler: admin }, async () => {
    const [manual, done] = await Promise.all([setting<ManualState>(pool, 'golive.manual'), setting<{ at: string; by: string }>(pool, 'golive.done')]);
    return { done, manualOpen: MANUAL_ITEMS.filter((i) => !manual?.[i.id]?.done).length };
  });

  app.put('/api/admin/golive/manual', { preHandler: admin }, async (req) => {
    const user = mustUser(req);
    const b = Manual.parse(req.body);
    const item = MANUAL_ITEMS.find((i) => i.id === b.id);
    if (!item) return { ok: false };
    await withTx(pool, async (c) => {
      const cur = (await setting<ManualState>(c, 'golive.manual')) ?? {};
      cur[b.id] = { done: b.done, by: user.name || user.username, at: new Date().toISOString() };
      await save(c, 'golive.manual', cur);
      await writeAudit(c, req, { action: 'admin.golive.item', entityType: 'settings', entityId: b.id, details: { done: b.done } });
    });
    return { ok: true };
  });

  app.post('/api/admin/golive/complete', { preHandler: admin }, async (req) => {
    const user = mustUser(req);
    const b = Complete.parse(req.body);
    await withTx(pool, async (c) => {
      if (b.done) await save(c, 'golive.done', { at: new Date().toISOString(), by: user.name || user.username });
      else await save(c, 'golive.done', null);
      await writeAudit(c, req, { action: b.done ? 'admin.golive.complete' : 'admin.golive.reopen', entityType: 'settings', entityId: 'golive', details: {} });
    });
    return { ok: true };
  });
}
