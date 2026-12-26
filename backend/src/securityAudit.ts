/**
 * Sicherheits-Audit für Administration → Sicherheit.
 *  - Live-Prüfungen aus dem Backend: TLS und Security-Header am Proxy, Keycloak-Realm, Konten,
 *    Datenbank (Audit-Hash-Kette, Rechte, Löschlauf), Anwendungskonfiguration.
 *  - Server-Prüfungen (SELinux, Firewall, SSH, Kernel, Updates, Container …) kommen aus dem Bericht,
 *    den der Host stündlich als root erzeugt (fedora-hardening/scripts/security-report.sh) und
 *    nur lesend in den Container einbindet. Der Container selbst hat bewusst keinen Zugriff auf den Host.
 * Ergebnisse sind reine Diagnose: keine Prüfung ändert etwas.
 */
import { readFile } from 'node:fs/promises';
import https from 'node:https';
import tls from 'node:tls';
import type pg from 'pg';
import { PORTAL_GROUPS, type KeycloakAdmin } from './keycloakAdmin.js';

export type Status = 'ok' | 'warn' | 'fail' | 'info';
export interface Check { id: string; category: string; title: string; status: Status; detail?: string; hint?: string }
export interface AuditResult {
  generatedAt: string;
  summary: Record<Status, number>;
  checks: Check[];
  host: { available: boolean; generatedAt: string | null; hostname: string | null; stale: boolean };
}

export interface AuditOptions {
  publicOrigin: string;
  proxyAddr: string;                 // z. B. proxy:9443
  hostReportFile: string;            // /host-report/report.json
  allowedEmailDomains: string[];
  lockDays: number;
  deleteDays: number;
  rateLimitMax: number;
  retentionTicketDays: number;
  retentionAuditDays: number;
}

const DAY = 86_400_000;

export async function runSecurityAudit(pool: pg.Pool, kc: KeycloakAdmin | null, o: AuditOptions): Promise<AuditResult> {
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  const guard = async (category: string, id: string, title: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (e) {
      add({ id, category, title, status: 'warn', detail: `nicht prüfbar: ${(e as Error).message}`.slice(0, 300) });
    }
  };

  const host = new URL(o.publicOrigin).hostname;
  const [proxyHost, proxyPort] = o.proxyAddr.split(':') as [string, string];

  // ------------------------------------------------------------------ TLS & Web
  const TLS = 'TLS & Webserver';
  await guard(TLS, 'tls.cert', 'Server-Zertifikat', async () => {
    const cert = await peerCert(proxyHost, Number(proxyPort), host);
    const days = Math.floor((new Date(cert.valid_to).getTime() - Date.now()) / DAY);
    add({ id: 'tls.cert.expiry', category: TLS, title: 'Zertifikat – Laufzeit',
      status: days < 14 ? 'fail' : days < 30 ? 'warn' : 'ok', detail: `läuft ab am ${new Date(cert.valid_to).toLocaleDateString('de-DE')} (in ${days} Tagen)`,
      hint: days < 30 ? 'Neues Zertifikat unter Administration → Zertifikat hochladen' : undefined });
    const selfSigned = JSON.stringify(cert.issuer) === JSON.stringify(cert.subject);
    add({ id: 'tls.cert.issuer', category: TLS, title: 'Zertifikat – Aussteller',
      status: selfSigned ? 'warn' : 'ok', detail: selfSigned ? 'selbstsigniert (vorläufig) – Browser warnen' : `Aussteller: ${cert.issuer?.CN ?? cert.issuer?.O ?? '–'}`,
      hint: selfSigned ? '.p12 der PKI unter Administration → Zertifikat hochladen' : undefined });
    const bits = cert.bits ?? 0;
    const isRsa = !!cert.modulus;
    const strong = isRsa ? bits >= 3072 : bits >= 256;
    add({ id: 'tls.cert.key', category: TLS, title: 'Zertifikat – Schlüssellänge (BSI TR-02102)',
      status: strong ? 'ok' : isRsa && bits >= 2048 ? 'warn' : 'fail', detail: `${isRsa ? 'RSA' : 'EC'} ${bits} Bit`,
      hint: strong ? undefined : 'RSA ≥ 3072 Bit oder EC ≥ 256 Bit verwenden' });
  });
  await guard(TLS, 'tls.v13', 'TLS 1.3 verfügbar', async () => {
    const ok = await handshake(proxyHost, Number(proxyPort), host, 'TLSv1.3', 'TLSv1.3');
    add({ id: 'tls.v13', category: TLS, title: 'TLS 1.3', status: ok ? 'ok' : 'warn', detail: ok ? 'unterstützt' : 'nicht unterstützt' });
  });
  await guard(TLS, 'tls.legacy', 'Veraltete Protokolle', async () => {
    const legacy = await handshake(proxyHost, Number(proxyPort), host, 'TLSv1', 'TLSv1.1');
    add({ id: 'tls.legacy', category: TLS, title: 'Veraltete Protokolle (TLS 1.0/1.1)', status: legacy ? 'fail' : 'ok',
      detail: legacy ? 'werden akzeptiert – im Proxy abschalten' : 'werden abgelehnt' });
  });
  await guard(TLS, 'http.headers', 'Security-Header', async () => {
    const h = await headers(proxyHost, Number(proxyPort), host);
    const hsts = /max-age=(\d+)/.exec(h['strict-transport-security'] ?? '');
    add({ id: 'http.hsts', category: TLS, title: 'HSTS (Soll: mindestens 180 Tage)', status: hsts && Number(hsts[1]) >= 15_552_000 ? 'ok' : 'fail', detail: h['strict-transport-security'] ?? 'fehlt' });
    const csp = h['content-security-policy'] ?? '';
    add({ id: 'http.csp', category: TLS, title: 'Content-Security-Policy', status: csp && !/unsafe-eval/.test(csp) ? 'ok' : csp ? 'warn' : 'fail',
      detail: csp ? (/unsafe-eval/.test(csp) ? 'enthält unsafe-eval' : 'gesetzt') : 'fehlt' });
    add({ id: 'http.nosniff', category: TLS, title: 'X-Content-Type-Options', status: h['x-content-type-options'] === 'nosniff' ? 'ok' : 'fail', detail: h['x-content-type-options'] ?? 'fehlt' });
    const frame = h['x-frame-options'] || /frame-ancestors/.test(csp);
    add({ id: 'http.frame', category: TLS, title: 'Schutz vor Clickjacking', status: frame ? 'ok' : 'fail', detail: frame ? 'aktiv' : 'fehlt' });
    add({ id: 'http.referrer', category: TLS, title: 'Referrer-Policy', status: h['referrer-policy'] ? 'ok' : 'warn', detail: h['referrer-policy'] ?? 'fehlt' });
    const server = h['server'] ?? '';
    add({ id: 'http.server', category: TLS, title: 'Server-Header', status: /\d/.test(server) ? 'warn' : 'ok', detail: server ? (/\d/.test(server) ? `${server} – verrät die Version` : `${server} (ohne Version)`) : 'nicht gesetzt' });
  });

  // ------------------------------------------------------------------ Keycloak
  const IDP = 'Anmeldung (Keycloak)';
  if (!kc) {
    add({ id: 'kc.api', category: IDP, title: 'Keycloak-Verwaltung angebunden', status: 'warn', detail: 'Secret des Clients portal-admin-api fehlt (secrets/keycloak_admin_api_secret) – Konten- und Realm-Prüfungen entfallen' });
  } else {
    await guard(IDP, 'kc.realm', 'Realm-Einstellungen', async () => {
      const r = await kc.realm();
      add({ id: 'kc.bruteforce', category: IDP, title: 'Schutz vor Passwort-Raten (Brute Force)', status: r['bruteForceProtected'] ? 'ok' : 'fail',
        detail: r['bruteForceProtected'] ? `Sperre nach ${r['failureFactor']} Fehlversuchen` : 'aus', hint: r['bruteForceProtected'] ? undefined : 'Realm-Einstellungen → Security Defenses → Brute Force Detection' });
      const pol = String(r['passwordPolicy'] ?? '');
      const len = Number(/length\((\d+)\)/.exec(pol)?.[1] ?? 0);
      add({ id: 'kc.pwpolicy', category: IDP, title: 'Passwortrichtlinie (Soll: mindestens 12 Zeichen)', status: len >= 12 ? 'ok' : len > 0 ? 'warn' : 'fail', detail: pol || 'keine' });
      add({ id: 'kc.ssl', category: IDP, title: 'HTTPS-Pflicht', status: ['external', 'all'].includes(String(r['sslRequired'])) ? 'ok' : 'fail', detail: ['external', 'all'].includes(String(r['sslRequired'])) ? 'aktiv' : `nicht aktiv (sslRequired=${r['sslRequired']})` });
      add({ id: 'kc.events', category: IDP, title: 'Protokoll der Anmeldeereignisse', status: r['eventsEnabled'] ? 'ok' : 'warn', detail: r['eventsEnabled'] ? 'aktiv' : 'aus' });
      add({ id: 'kc.adminevents', category: IDP, title: 'Protokoll der Admin-Änderungen in Keycloak', status: r['adminEventsEnabled'] ? 'ok' : 'warn', detail: r['adminEventsEnabled'] ? 'aktiv' : 'aus' });
      const at = Number(r['accessTokenLifespan'] ?? 0);
      add({ id: 'kc.token', category: IDP, title: 'Laufzeit der Anmelde-Token (Soll: höchstens 15 min)', status: at > 0 && at <= 900 ? 'ok' : 'warn', detail: `${Math.round(at / 60)} min` });
      add({ id: 'kc.otp', category: IDP, title: 'Zwei-Faktor-Verfahren', status: r['otpPolicyType'] === 'totp' ? 'ok' : 'warn',
        detail: `${r['otpPolicyAlgorithm']}, ${r['otpPolicyDigits']} Stellen, ${r['otpPolicyPeriod']} s` });
      add({ id: 'kc.emaillogin', category: IDP, title: 'Anmeldename', status: r['loginWithEmailAllowed'] ? 'info' : 'ok',
        detail: r['loginWithEmailAllowed'] ? 'Personalnummer oder E-Mail-Adresse' : 'nur Personalnummer' });
      if (r['registrationAllowed']) {
        const up = await kc.userProfileConfig();
        const mail = up.attributes.find((a) => a.name === 'email');
        add({ id: 'kc.regdomain', category: IDP, title: 'Domain-Prüfung bei der Selbstregistrierung',
          status: mail?.validations?.['pattern'] ? 'ok' : 'warn', detail: mail?.validations?.['pattern'] ? 'aktiv' : 'fehlt – private Adressen möglich', hint: mail?.validations?.['pattern'] ? undefined : 'ALLOWED_EMAIL_DOMAINS setzen und ./scripts/keycloak-setup.sh ausführen' });
      }
    });
    await guard(IDP, 'kc.loginerrors', 'Fehlgeschlagene Anmeldungen (24 h)', async () => {
      const since = new Date(Date.now() - DAY).toISOString().slice(0, 10);
      const ev = (await kc.events('LOGIN_ERROR', since)).filter((e) => e.time > Date.now() - DAY);
      const ips = new Map<string, number>();
      for (const e of ev) ips.set(e.ipAddress ?? '?', (ips.get(e.ipAddress ?? '?') ?? 0) + 1);
      const top = [...ips.entries()].sort((a, b) => b[1] - a[1])[0];
      add({ id: 'kc.loginerrors', category: IDP, title: 'Fehlgeschlagene Anmeldungen (24 h)', status: ev.length > 100 ? 'warn' : 'ok',
        detail: ev.length ? `${ev.length} Fehlversuche${top ? `, meiste von ${top[0]} (${top[1]})` : ''}` : 'keine' });
    });
    await guard('Konten', 'acc.admins', 'Administrationskonten', async () => {
      const [admins, uhd] = await Promise.all([kc.groupMemberIds(PORTAL_GROUPS.admin), kc.groupMemberIds(PORTAL_GROUPS['first-level'])]);
      const privileged = [...new Set([...admins, ...uhd])].slice(0, 200);
      const noOtp: string[] = [];
      await Promise.all(privileged.map(async (id) => {
        const creds = await kc.credentials(id);
        if (!creds.some((c) => c.type === 'otp')) noOtp.push((await kc.getUser(id)).username);
      }));
      add({ id: 'acc.otp', category: 'Konten', title: 'Zwei-Faktor bei UHD und Admins', status: noOtp.length ? 'fail' : 'ok',
        detail: noOtp.length ? `ohne 2FA: ${noOtp.sort().join(', ')}` : `alle ${privileged.length} Konten eingerichtet`, hint: noOtp.length ? 'Benutzer & Rollen → „2FA erzwingen“' : undefined });
      add({ id: 'acc.admincount', category: 'Konten', title: 'Anzahl Administratoren', status: admins.size === 0 ? 'fail' : admins.size === 1 ? 'warn' : admins.size > 5 ? 'warn' : 'ok',
        detail: `${admins.size} Admin(s), ${uhd.size} UHD`, hint: admins.size === 1 ? 'Vertretung anlegen, damit niemand ausgesperrt wird' : admins.size > 5 ? 'Admin-Rechte auf das Nötigste beschränken' : undefined });
      const { users } = await kc.searchUsers('', 0, 500);
      const disabled = users.filter((u) => !u.enabled).length;
      add({ id: 'acc.total', category: 'Konten', title: 'Konten im Portal', status: 'info', detail: `${users.length}${users.length === 500 ? '+' : ''} Konten, davon ${disabled} gesperrt` });
    });
  }
  add({ id: 'acc.lifecycle', category: 'Konten', title: 'Inaktive Konten', status: o.lockDays > 0 ? 'ok' : 'warn',
    detail: o.lockDays > 0 ? `Sperre nach ${o.lockDays}, Löschung nach ${o.deleteDays || '–'} Tagen` : 'aus (ACCOUNT_LOCK_AFTER_DAYS=0)' });

  // ------------------------------------------------------------------ Datenbank & Protokollierung
  const DB = 'Datenbank & Protokollierung';
  await guard(DB, 'db.chain', 'Audit-Log manipulationssicher', async () => {
    // Verkettung (prev_hash = row_hash des Vorgängers) und Inhalt (row_hash neu berechnet wie im Trigger)
    const { rows } = await pool.query<{ total: string; broken: string; altered: string }>(
      `SELECT count(*)::text AS total,
              count(*) FILTER (WHERE prev_hash <> coalesce(lag_hash, prev_hash))::text AS broken,
              count(*) FILTER (WHERE row_hash <> calc)::text AS altered
         FROM (SELECT prev_hash, row_hash, lag(row_hash) OVER (ORDER BY id) AS lag_hash,
                      encode(sha256(convert_to(
                        prev_hash || '|' || (ts AT TIME ZONE 'UTC')::text || '|' || COALESCE(actor_sub,'') || '|' ||
                        action || '|' || entity_type || '|' || COALESCE(entity_id,'') || '|' ||
                        outcome || '|' || details::text, 'UTF8')), 'hex') AS calc
                 FROM audit_log) x`);
    const broken = Number(rows[0]?.broken ?? 0);
    const altered = Number(rows[0]?.altered ?? 0);
    add({ id: 'db.chain', category: DB, title: 'Audit-Log – Manipulationsschutz (Hash-Kette)', status: broken || altered ? 'fail' : 'ok',
      detail: broken || altered ? `${rows[0]?.total} Einträge geprüft – ${broken ? `${broken} Bruchstellen` : ''}${broken && altered ? ', ' : ''}${altered ? `${altered} veränderte Einträge` : ''}` : `${rows[0]?.total} Einträge geprüft, keine Veränderung`,
      hint: broken || altered ? 'Mögliche Manipulation – als Sicherheitsvorfall behandeln' : undefined });
  });
  await guard(DB, 'db.rights', 'Rechte der Anwendung', async () => {
    const { rows } = await pool.query<{ su: boolean; del: boolean; upd: boolean }>(
      `SELECT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su,
              has_table_privilege('audit_log', 'DELETE') AS del, has_table_privilege('audit_log', 'UPDATE') AS upd`);
    const r = rows[0]!;
    add({ id: 'db.rights', category: DB, title: 'Rechte der Anwendung in der Datenbank', status: r.su || r.del || r.upd ? 'fail' : 'ok',
      detail: r.su ? 'Anwendung läuft als Superuser' : r.del || r.upd ? 'Anwendung darf Audit-Log ändern/löschen' : 'kein Superuser, Audit-Log nur anfügbar' });
  });
  await guard(DB, 'db.retention', 'Täglicher Löschlauf', async () => {
    const { rows } = await pool.query<{ ts: Date | null }>(`SELECT max(ts) AS ts FROM audit_log WHERE action = 'system.retention'`);
    const ts = rows[0]?.ts;
    const age = ts ? (Date.now() - ts.getTime()) / 3_600_000 : Infinity;
    add({ id: 'db.retention', category: DB, title: 'Täglicher Löschlauf (Datenschutz)', status: age <= 26 ? 'ok' : 'warn',
      detail: ts ? `zuletzt ${ts.toLocaleString('de-DE')}` : 'noch nie gelaufen',
      hint: age <= 26 ? undefined : 'Backend-Protokoll prüfen (docker compose logs backend)' });
  });
  await guard(DB, 'db.denied', 'Abgewiesene Zugriffe (24 h)', async () => {
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit_log WHERE outcome = 'denied' AND ts > now() - interval '24 hours'`);
    const n = Number(rows[0]?.n ?? 0);
    add({ id: 'db.denied', category: DB, title: 'Abgewiesene Zugriffe im Portal (24 h)', status: n > 50 ? 'warn' : 'ok', detail: `${n} abgewiesen`,
      hint: n > 50 ? 'Audit-Log nach „authz.denied“ filtern' : undefined });
  });
  add({ id: 'cfg.retention', category: DB, title: 'Aufbewahrungsfristen', status: 'info',
    detail: `Tickets ${o.retentionTicketDays} Tage, Audit-Log ${o.retentionAuditDays} Tage` });

  // ------------------------------------------------------------------ Anwendung
  const APP = 'Anwendung';
  add({ id: 'cfg.domains', category: APP, title: 'Zulässige E-Mail-Domains', status: o.allowedEmailDomains.length ? 'ok' : 'warn',
    detail: o.allowedEmailDomains.length ? o.allowedEmailDomains.map((d) => `@${d}`).join(', ') : 'keine Einschränkung (ALLOWED_EMAIL_DOMAINS leer)' });
  add({ id: 'cfg.ratelimit', category: APP, title: 'Begrenzung der API-Anfragen (Rate Limiting)', status: o.rateLimitMax > 0 && o.rateLimitMax <= 600 ? 'ok' : 'warn', detail: `${o.rateLimitMax} Anfragen/min je Client` });
  add({ id: 'cfg.origin', category: APP, title: 'Portal-Adresse', status: /^\d+\.\d+\.\d+\.\d+$/.test(host) ? 'info' : 'ok',
    detail: /^\d+\.\d+\.\d+\.\d+$/.test(host) ? `${o.publicOrigin} – vorläufig über IP, DNS-Namen einrichten` : o.publicOrigin });
  add({ id: 'cfg.node', category: APP, title: 'Laufzeit', status: 'info', detail: `Node.js ${process.version}, ${process.env['NODE_ENV'] ?? 'production'}` });
  const HEAP = 'hardened_malloc: Portal-Backend';
  await guard(APP, 'app.heap', HEAP, async () => {
    const active = await heapHardened();
    add({ id: 'app.heap', category: APP, title: HEAP, status: active ? 'ok' : 'fail',
      detail: active ? 'im laufenden Prozess geladen' : 'im laufenden Prozess nicht geladen – es gilt der Heap-Schutz der Standardbibliothek',
      hint: active ? undefined : 'Image neu bauen: scripts/update.sh (die Alpine-Paketquelle muss dabei erreichbar sein)' });
  });

  // ------------------------------------------------------------------ Server (Bericht des Hosts)
  const hostInfo = { available: false, generatedAt: null as string | null, hostname: null as string | null, stale: false };
  try {
    const rep = JSON.parse(await readFile(o.hostReportFile, 'utf8')) as {
      generatedAt: string; hostname: string; checks: { section: string; title: string; status: 'pass' | 'fail' | 'na' | 'warn' | 'info'; detail?: string }[];
    };
    hostInfo.available = true;
    hostInfo.generatedAt = rep.generatedAt;
    hostInfo.hostname = rep.hostname;
    hostInfo.stale = Date.now() - new Date(rep.generatedAt).getTime() > 3 * 3_600_000;
    for (const [i, c] of (rep.checks ?? []).slice(0, 300).entries()) {
      add({ id: `host.${i}`, category: `Server – ${String(c.section).slice(0, 60)}`, title: String(c.title).slice(0, 200),
        status: c.status === 'pass' ? 'ok' : c.status === 'fail' ? 'fail' : c.status === 'warn' ? 'warn' : 'info',
        detail: c.detail ? String(c.detail).slice(0, 300)
          : c.status === 'na' ? 'auf dieser Plattform nicht anwendbar'
          : c.status === 'pass' ? 'erfüllt' : c.status === 'fail' ? 'nicht erfüllt – Härtung prüfen (sudo fedora-hardening/scripts/verify.sh)' : undefined });
    }
    if (hostInfo.stale) add({ id: 'host.stale', category: 'Server', title: 'Aktualität des Server-Berichts', status: 'warn',
      detail: `Stand ${new Date(rep.generatedAt).toLocaleString('de-DE')}`, hint: 'Timer prüfen: systemctl status srp-security-report.timer' });
  } catch {
    add({ id: 'host.missing', category: 'Server', title: 'Server-Prüfung', status: 'warn',
      detail: 'nicht eingerichtet – kein Bericht vom Server vorhanden', hint: 'Einmalig als Admin-Benutzer: sudo /srv/srp/app/fedora-hardening/scripts/install-security-report.sh' });
  }

  const summary: Record<Status, number> = { ok: 0, warn: 0, fail: 0, info: 0 };
  for (const c of checks) summary[c.status]++;
  return { generatedAt: new Date().toISOString(), summary, checks, host: hostInfo };
}

// --------------------------------------------------------------------- Hilfsfunktionen
/** Ist hardened_malloc in diesem Prozess geladen? LD_PRELOAD allein beweist es nicht: fehlt die Bibliothek, startet der Prozess trotzdem. */
export async function heapHardened(mapsFile = '/proc/self/maps'): Promise<boolean> {
  return (await readFile(mapsFile, 'utf8')).includes('libhardened_malloc');
}

function peerCert(host: string, port: number, servername: string): Promise<tls.DetailedPeerCertificate & { bits?: number; modulus?: string }> {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host, port, servername, rejectUnauthorized: false, timeout: 5000 }, () => {
      const c = s.getPeerCertificate(false) as tls.DetailedPeerCertificate & { bits?: number; modulus?: string };
      s.end();
      resolve(c);
    });
    s.on('error', reject);
    s.on('timeout', () => { s.destroy(); reject(new Error('Zeitüberschreitung')); });
  });
}

function handshake(host: string, port: number, servername: string, min: tls.SecureVersion, max: tls.SecureVersion): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean) => { if (!done) { done = true; resolve(v); } };
    try {
      const s = tls.connect({ host, port, servername, rejectUnauthorized: false, minVersion: min, maxVersion: max, timeout: 5000,
        // Für den Test veralteter Protokolle die Client-Sicherheitsstufe senken – sonst lehnt schon Node ab
        ciphers: min === 'TLSv1' ? 'DEFAULT:@SECLEVEL=0' : undefined }, () => { s.end(); finish(true); });
      s.on('error', () => finish(false));
      s.on('timeout', () => { s.destroy(); finish(false); });
    } catch { finish(false); }
  });
}

function headers(host: string, port: number, hostname: string): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const req = https.request({ host, port, path: '/', method: 'GET', servername: hostname, rejectUnauthorized: false, timeout: 5000,
      headers: { Host: hostname, 'User-Agent': 'srp-security-audit' } }, (res) => {
      res.resume();
      const h: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) h[k] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
      resolve(h);
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Zeitüberschreitung')); });
    req.end();
  });
}
