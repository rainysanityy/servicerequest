import { buildApp } from './app.js';
import { remoteJwks } from './auth.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { KeycloakAdmin } from './keycloakAdmin.js';
import { pruneNotifications } from './routes/notifications.js';
import { pruneModules } from './modules.js';
import { runAccountLifecycle } from './accountLifecycle.js';
import { runFrequentJobs } from './scheduler.js';
import { readFileSync } from 'node:fs';
import { errorDetail, WerkbankClient } from './werkbank.js';
import { syncTlsFromWerkbank } from './routes/werkbank.js';

const cfg = loadConfig();
const { env } = cfg;
const pool = createPool(cfg);

const secret = (() => {
  if (env.KEYCLOAK_ADMIN_CLIENT_SECRET_FILE) {
    try { return readFileSync(env.KEYCLOAK_ADMIN_CLIENT_SECRET_FILE, 'utf8').trim(); } catch { console.warn('KEYCLOAK_ADMIN_CLIENT_SECRET_FILE nicht lesbar – Benutzerverwaltung bleibt aus'); return ''; }
  }
  return env.KEYCLOAK_ADMIN_CLIENT_SECRET?.trim() ?? '';
})();
const kc = secret && secret.length >= 16 && !secret.includes('CHANGE_ME')
  ? new KeycloakAdmin({ baseUrl: env.KEYCLOAK_INTERNAL_URL, realm: env.KEYCLOAK_REALM, clientId: env.KEYCLOAK_ADMIN_CLIENT_ID, clientSecret: secret })
  : null;

// Kopplung mit der Admin-Werkbank: nur mit WERKBANK_URL und Client-Secret (Standard: aus)
const wbSecret = (() => {
  if (!env.WERKBANK_URL || !env.WERKBANK_CLIENT_SECRET_FILE) return '';
  try { return readFileSync(env.WERKBANK_CLIENT_SECRET_FILE, 'utf8').trim(); } catch { return ''; }
})();
if (env.WERKBANK_URL && wbSecret.length < 16) console.warn('WERKBANK_URL gesetzt, aber kein Client-Secret – Kopplung bleibt aus');
const werkbank = env.WERKBANK_URL && wbSecret.length >= 16
  ? new WerkbankClient({
    baseUrl: env.WERKBANK_URL, clientId: env.WERKBANK_CLIENT_ID, clientSecret: wbSecret, caFile: env.WERKBANK_CA_FILE,
    tokenUrl: `${env.KEYCLOAK_INTERNAL_URL}/realms/${encodeURIComponent(env.KEYCLOAK_REALM)}/protocol/openid-connect/token`,
    certTarget: env.WERKBANK_CERT_TARGET || undefined,
  })
  : null;

const app = await buildApp({
  pool,
  kc,
  werkbank,
  publicOrigin: env.PUBLIC_ORIGIN!,
  logLevel: env.LOG_LEVEL,
  rateLimitMax: env.RATE_LIMIT_MAX,
  tls: { dir: env.TLS_DIR, proxyAddr: env.PROXY_TLS_ADDR },
  werkbankPush: { clientId: env.WERKBANK_PUSH_CLIENT_ID, allowCidr: env.WERKBANK_PUSH_ALLOW_CIDR },
  lifecycle: { lockDays: env.ACCOUNT_LOCK_AFTER_DAYS, deleteDays: env.ACCOUNT_DELETE_AFTER_DAYS },
  personnelNoPattern: env.PERSONNEL_NO_PATTERN,
  securityAudit: {
    publicOrigin: env.PUBLIC_ORIGIN!,
    proxyAddr: env.PROXY_TLS_ADDR,
    hostReportFile: env.SECURITY_REPORT_FILE,
    allowedEmailDomains: env.ALLOWED_EMAIL_DOMAINS,
    lockDays: env.ACCOUNT_LOCK_AFTER_DAYS,
    deleteDays: env.ACCOUNT_DELETE_AFTER_DAYS,
    rateLimitMax: env.RATE_LIMIT_MAX,
    retentionTicketDays: env.RETENTION_TICKET_DAYS,
    retentionAuditDays: env.RETENTION_AUDIT_DAYS,
  },
  auth: {
    issuer: env.OIDC_ISSUER!,
    audience: env.OIDC_AUDIENCE,
    allowedAzp: env.OIDC_ALLOWED_AZP,
    jwks: remoteJwks(env.OIDC_JWKS_URL!),
    allowedEmailDomains: env.ALLOWED_EMAIL_DOMAINS,
  },
});

// --- Tägliche Aufbewahrungs-/Löschroutine (Datenschutzkonzept) -------------
async function runRetention(): Promise<void> {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM apply_retention($1, $2, $3)',
      [env.RETENTION_TICKET_DAYS, env.RETENTION_AUDIT_DAYS, env.RETENTION_IP_DAYS],
    );
    const notificationsDeleted = await pruneNotifications(pool);
    // Freitext der Zufriedenheitsabfrage verschwindet mit der Anonymisierung des Tickets
    await pool.query(`UPDATE ticket_feedback f SET comment = NULL FROM tickets t WHERE t.id = f.ticket_id AND t.anonymized AND f.comment IS NOT NULL`);
    // Feedback zum Portal: erledigte Einträge nach 365 Tagen löschen
    const fb = await pool.query(`DELETE FROM portal_feedback WHERE done_at < now() - interval '365 days'`);
    const modules = await pruneModules(pool, env.RETENTION_TICKET_DAYS);
    const details = { ...(rows[0] ?? {}), ...modules, deleted_notifications: notificationsDeleted, deleted_portal_feedback: fb.rowCount ?? 0 };
    app.log.info({ retention: details }, 'retention job finished');
    await pool.query(
      `INSERT INTO audit_log (action, entity_type, entity_id, details) VALUES ('system.retention','system','retention',$1)`,
      [JSON.stringify(details)],
    );
  } catch (err) {
    app.log.error({ err }, 'retention job failed');
  }
  // Inaktive Konten sperren/löschen (braucht den Keycloak-Admin-Zugang)
  if (kc && env.ACCOUNT_LOCK_AFTER_DAYS > 0) {
    try {
      const r = await runAccountLifecycle(pool, kc, { lockDays: env.ACCOUNT_LOCK_AFTER_DAYS, deleteDays: env.ACCOUNT_DELETE_AFTER_DAYS });
      if (r.noEvents) app.log.warn('Inaktive Konten: Keycloak zeichnet keine Anmeldungen auf (Realm-Einstellung „Events“), es wird nichts gesperrt oder gelöscht');
      app.log.info({ accounts: { checked: r.checked, locked: r.locked.length, deleted: r.deleted.length, capped: r.capped, paused: r.paused ?? false } }, 'account lifecycle finished');
    } catch (err) {
      app.log.error({ err }, 'account lifecycle failed');
    }
  }
}
const retentionTimer = setInterval(runRetention, 24 * 60 * 60 * 1000);
retentionTimer.unref();
setTimeout(runRetention, 60_000).unref();

// --- Alle 5 Minuten: Freigabe-Erinnerungen, Wiedervorlagen, Wartungsfenster --------
let jobsRunning = false;
async function runJobs(): Promise<void> {
  if (jobsRunning) return;
  jobsRunning = true;
  try {
    const r = await runFrequentJobs(pool, { remindHours: env.APPROVAL_REMIND_HOURS, escalateHours: env.APPROVAL_ESCALATE_HOURS, autoCloseDays: env.AUTO_CLOSE_DAYS, slaWarnPercent: env.SLA_WARN_PERCENT });
    if (Object.values(r).some((v) => v > 0)) app.log.info({ jobs: r }, 'scheduled jobs finished');
  } catch (err) {
    app.log.error({ err }, 'scheduled jobs failed');
  } finally { jobsRunning = false; }
}
const jobTimer = setInterval(runJobs, 5 * 60 * 1000);
jobTimer.unref();
setTimeout(runJobs, 30_000).unref();

// --- TLS-Zertifikat aus der Werkbank übernehmen (nur wenn gekoppelt und WERKBANK_CERT_TARGET gesetzt) ---
let tlsSyncTimer: NodeJS.Timeout | null = null;
if (werkbank && env.WERKBANK_CERT_TARGET && env.PUBLIC_ORIGIN) {
  const host = new URL(env.PUBLIC_ORIGIN).hostname;
  const runTlsSync = () => syncTlsFromWerkbank(pool, werkbank, env.TLS_DIR, host, app.log)
    .then((r) => { if (r !== 'unchanged') app.log.info({ werkbankTls: r }, 'werkbank tls sync'); })
    .catch((err) => app.log.warn({ err: errorDetail(err) }, 'werkbank tls sync failed'));
  tlsSyncTimer = setInterval(runTlsSync, env.WERKBANK_CERT_SYNC_MINUTES * 60 * 1000);
  tlsSyncTimer.unref();
  setTimeout(runTlsSync, 60_000).unref();
}

// --- Graceful Shutdown -----------------------------------------------------
const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  clearInterval(retentionTimer);
  clearInterval(jobTimer);
  if (tlsSyncTimer) clearInterval(tlsSyncTimer);
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ host: '0.0.0.0', port: env.PORT });

// Kopplung prüfen (einmal nach dem Start): Zeile "werkbank coupling ok" wertet scripts/werkbank-kopplung.sh aus
if (werkbank) {
  setTimeout(() => {
    werkbank.stock()
      .then((a) => app.log.info({ articles: a.length }, 'werkbank coupling ok'))
      .catch((err) => app.log.warn({ err: errorDetail(err) }, 'werkbank coupling failed'));
  }, 5_000).unref();
}
