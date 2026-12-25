import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * Zentrale, validierte Konfiguration. Die Anwendung startet nicht, wenn
 * Pflichtwerte fehlen oder ungültig sind (Fail-Secure).
 */
const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  PORT: z.coerce.number().int().min(1024).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  PUBLIC_ORIGIN: z.string().url().optional(),
  OIDC_ISSUER: z.string().url().optional(),
  OIDC_JWKS_URL: z.string().url().optional(),
  OIDC_AUDIENCE: z.string().min(1).default('portal-api'),
  OIDC_ALLOWED_AZP: z.string().min(1).default('portal-frontend'),
  DB_HOST: z.string().min(1).default('db'),
  DB_PORT: z.coerce.number().int().default(5432),
  DB_NAME: z.string().min(1).default('portal'),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().optional(),
  DB_PASSWORD_FILE: z.string().optional(),
  DB_SSLMODE: z.enum(['disable', 'require', 'verify-full']).default('disable'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(15),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).max(10000).default(300),
  RETENTION_TICKET_DAYS: z.coerce.number().int().min(30).default(1095),
  // Inaktive Konten (ohne Anmeldung im Portal): sperren bzw. löschen nach n Tagen; 0 = aus
  ACCOUNT_LOCK_AFTER_DAYS: z.coerce.number().int().min(0).max(3650).default(90),
  ACCOUNT_DELETE_AFTER_DAYS: z.coerce.number().int().min(0).max(3650).default(180),
  RETENTION_AUDIT_DAYS: z.coerce.number().int().min(30).default(365),
  RETENTION_IP_DAYS: z.coerce.number().int().min(7).default(90),
  MIGRATIONS_DIR: z.string().default('/app/migrations'),
  // Keycloak-Admin-API (Benutzer & Rollen). Ohne Secret ist die Funktion deaktiviert.
  KEYCLOAK_INTERNAL_URL: z.string().url().default('http://keycloak:8080/auth'),
  KEYCLOAK_REALM: z.string().regex(/^[a-z0-9-]{1,64}$/).default('itportal'),
  KEYCLOAK_ADMIN_CLIENT_ID: z.string().min(1).default('portal-admin-api'),
  KEYCLOAK_ADMIN_CLIENT_SECRET: z.string().optional(),
  // bevorzugt: Secret als Datei (Podman-Secret), nicht als Umgebungsvariable
  KEYCLOAK_ADMIN_CLIENT_SECRET_FILE: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  // Kopplung mit der Admin-Werkbank – ohne WERKBANK_URL komplett aus (Standard)
  // docker-compose reicht leere Werte durch (${WERKBANK_URL:-}) – leer = nicht gesetzt
  WERKBANK_URL: z.preprocess(emptyToUndefined, z.string().url().startsWith('https://').optional()),
  WERKBANK_CLIENT_ID: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/).default('servicerequest-werkbank'),
  WERKBANK_CLIENT_SECRET_FILE: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  WERKBANK_CA_FILE: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  // Ziel-Name in der Werkbank für das automatische TLS-Zertifikat (leer = kein Abgleich)
  WERKBANK_CERT_TARGET: z.string().regex(/^[a-z0-9-]{0,40}$/).default(''),
  WERKBANK_CERT_SYNC_MINUTES: z.coerce.number().int().min(5).max(1440).default(15),
  // Zertifikat von der Werkbank ausrollen lassen (Push): Keycloak-Client der Werkbank (leer = aus), optional nur deren IP
  WERKBANK_PUSH_CLIENT_ID: z.string().regex(/^[A-Za-z0-9._-]{0,64}$/).default(''),
  WERKBANK_PUSH_ALLOW_CIDR: z.string().regex(/^[0-9a-fA-F.:/, ]{0,300}$/).default(''),
  // Mehrere Dienststellen mit eigenem UHD, eigenen Zeiten und Inhalten (1 = an); aus = ein Standort (siteAccess.ts)
  SITES_ENABLED: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(1).default(0)),
  // TLS-Zertifikat per Admin-Oberfläche (Volume "tls", vom Proxy gelesen)
  TLS_DIR: z.string().min(1).default('/tls'),
  // Bericht der Server-Prüfung (vom Host stündlich erzeugt, nur lesend eingebunden)
  SECURITY_REPORT_FILE: z.string().min(1).default('/host-report/report.json'),
  PROXY_TLS_ADDR: z.string().regex(/^[a-z0-9.-]+:\d{2,5}$/).default('proxy:9443'),
  // Offene Freigaben: Erinnerung an die Freigabeperson nach … Stunden, Hinweis an den UHD nach … Stunden (0 = aus)
  // Format der Personalnummer (wie scripts/keycloak-setup.mjs) – für die Go-live-Prüfung der Admin-Konten
  PERSONNEL_NO_PATTERN: z.string().default('^[169][0-9]{7}$'),
  APPROVAL_REMIND_HOURS: z.coerce.number().int().min(0).max(24 * 60).default(48),
  APPROVAL_ESCALATE_HOURS: z.coerce.number().int().min(0).max(24 * 90).default(120),
  // gelöste Tickets nach so vielen Tagen automatisch abschließen (0 = aus)
  AUTO_CLOSE_DAYS: z.coerce.number().int().min(0).max(365).default(7),
  // Kommagetrennte E-Mail-Domains für Mitarbeitende (Selbstregistrierung). Leer = keine Einschränkung.
  ALLOWED_EMAIL_DOMAINS: z.string().default('').transform((v) =>
    v.split(',').map((d) => d.trim().toLowerCase()).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))),
});

export type Env = z.infer<typeof EnvSchema>;

function readSecret(env: Env): string {
  if (env.DB_PASSWORD_FILE) {
    return readFileSync(env.DB_PASSWORD_FILE, 'utf8').trim();
  }
  if (env.DB_PASSWORD) return env.DB_PASSWORD;
  throw new Error('DB_PASSWORD_FILE oder DB_PASSWORD muss gesetzt sein');
}

export interface AppConfig {
  env: Env;
  dbPassword: string;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env, requireOidc = true): AppConfig {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Ungültige Konfiguration: ${issues}`);
  }
  const env = parsed.data;
  if (env.ACCOUNT_LOCK_AFTER_DAYS > 0 && env.ACCOUNT_DELETE_AFTER_DAYS > 0 && env.ACCOUNT_DELETE_AFTER_DAYS <= env.ACCOUNT_LOCK_AFTER_DAYS) {
    throw new Error('Ungültige Konfiguration: ACCOUNT_DELETE_AFTER_DAYS muss größer als ACCOUNT_LOCK_AFTER_DAYS sein');
  }
  if (requireOidc && (!env.OIDC_ISSUER || !env.OIDC_JWKS_URL || !env.PUBLIC_ORIGIN)) {
    throw new Error('OIDC_ISSUER, OIDC_JWKS_URL und PUBLIC_ORIGIN sind Pflichtwerte');
  }
  return { env, dbPassword: readSecret(env) };
}

export const APP_VERSION = '1.2.0';
