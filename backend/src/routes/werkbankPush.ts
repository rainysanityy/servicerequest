/**
 * Was die Admin-Werkbank ans Portal schickt (Push; Standard: AUS): das TLS-Zertifikat aus ihrem Tresor und Dienststellen
 * mit eigenem Ticketsystem, die dort in einem Schritt angelegt, umbenannt oder wieder ohne Ticketsystem geführt werden.
 *
 * Eingeschaltet mit WERKBANK_PUSH_CLIENT_ID (scripts/werkbank-kopplung.sh setzt „werkbank-admin-api“):
 *  - Anmeldung nur mit Client-Credentials-Token dieses Keycloak-Clients (gleicher Realm, Signatur + Issuer + azp geprüft)
 *  - optional nur von WERKBANK_PUSH_ALLOW_CIDR (IP der Werkbank)
 *  - gleiche Prüfungen wie beim Upload (Schlüssel passt, Hostname, Laufzeit, Schlüsselstärke, EKU)
 *  - Ablage im Volume „tls“; der Proxy prüft mit nginx -t und lädt neu (bei Fehlern bleibt das bisherige Zertifikat)
 * Die Werkbank prüft danach selbst per TLS-Handshake, ob das neue Zertifikat ausgeliefert wird.
 * Schlüssel und Zertifikat stehen nie im Protokoll.
 *
 * Dienststellen: Die Werkbank vergibt die Kennung, damit eine Wiederholung nach verlorener Antwort nichts doppelt anlegt.
 * Konten, Rechte und die Einsicht in andere Dienststellen ändert nur das Portal. Dienststellen, die alle anderen einsehen,
 * lassen sich von der Werkbank aus nicht löschen (daran hängen die Admins des ganzen Portals).
 */
import { BlockList, isIPv4, isIPv6 } from 'node:net';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { jwtVerify, type JWTVerifyGetKey } from 'jose';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { checkServerCertificate } from '../pkcs12.js';
import { withTx } from '../db.js';
import { createSite, deleteSite, keepOneActive, nameTaken, SITES_OFF, syncAccess } from '../sites.js';
import { sitesOn } from '../siteSwitch.js';
import { conflict, HttpError, line, notFound, uuid } from '../util.js';
import { invalidateSchedule } from '../workflow.js';
import { invalidateAssistant } from './assistant.js';
import { SitePhone } from './serviceHours.js';
import { installTlsFiles } from './tls.js';

export interface WerkbankPushOptions {
  pool: pg.Pool;
  /** leer = Empfang aus (Antwort 404, die Werkbank wartet dann auf die Abholung) */
  clientId: string;
  allowCidr: string;
  issuer: string;
  jwks: JWTVerifyGetKey;
  dir: string;
  hostname: string | null;
  /** Danach die Liste der Dienststellen an die Werkbank schicken */
  sendSites: () => Promise<void>;
}

export const PUSH_PREFIX = '/api/integration/werkbank/';

const Body = z.object({
  certPem: z.string().min(100).max(64 * 1024),
  keyPem: z.string().min(100).max(16 * 1024),
  sha256: z.string().max(100).optional(),
}).strict();

/** Wer in der Werkbank gespeichert hat (Anmeldename), nur fürs Protokoll */
const Actor = z.string().trim().min(1).max(120);
const SiteId = z.object({ id: uuid }).strict();
/** startValues: Servicezeiten und SLA-Fristen der ersten Dienststelle gelten ohne weitere Prüfung */
const SiteCreate = z.object({ id: uuid, name: line(1, 60), active: z.boolean(), phone: SitePhone, startValues: z.boolean().default(false), actor: Actor }).strict();
const SiteUpdate = z.object({ name: line(1, 60), active: z.boolean(), actor: Actor }).strict();

export function parseCidrs(list: string): BlockList | null {
  const parts = list.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const bl = new BlockList();
  for (const p of parts) {
    const [net, bits] = p.split('/');
    if (!net || !(isIPv4(net) || isIPv6(net))) throw new Error(`WERKBANK_PUSH_ALLOW_CIDR: ungültiger Eintrag „${p}“`);
    const type = isIPv4(net) ? 'ipv4' : 'ipv6';
    bl.addSubnet(net, Number(bits ?? (type === 'ipv4' ? 32 : 128)), type);
  }
  return bl;
}

export async function werkbankPushRoutes(app: FastifyInstance, o: WerkbankPushOptions): Promise<void> {
  const allow = parseCidrs(o.allowCidr);

  const authenticate = async (req: FastifyRequest, deny = { action: 'admin.tls.push', entityType: 'tls' }): Promise<string> => {
    if (!o.clientId) throw new HttpError(404, 'Nicht gefunden', 'not_found');
    const ip = req.ip.replace(/^::ffff:/, '');
    if (allow && !allow.check(ip, isIPv4(ip) ? 'ipv4' : 'ipv6')) {
      await writeAudit(o.pool, req, { ...deny, outcome: 'denied', details: { reason: 'ip', ip } });
      req.log.warn({ ip, allow: o.allowCidr }, 'werkbank push rejected: ip not allowed');
      // Nach außen nur die gesehene Adresse (kennt die Gegenseite ohnehin; hilft bei NAT/Port-Weiterleitung).
      // Das erlaubte Netz steht im Protokoll und im Audit-Log, nicht in der Antwort.
      throw new HttpError(403, `Anfrage von ${ip} ist nicht zugelassen – Einzelheiten im Protokoll des Portals`, 'push_ip');
    }
    const h = req.headers.authorization ?? '';
    if (!/^Bearer [A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(h)) throw new HttpError(401, 'Anmeldung erforderlich', 'unauthenticated');
    try {
      const { payload } = await jwtVerify(h.slice(7), o.jwks, { issuer: o.issuer, algorithms: ['RS256', 'PS256', 'ES256'], clockTolerance: 30, requiredClaims: ['exp', 'iat'] });
      if (payload['azp'] !== o.clientId) throw new Error(`azp ${String(payload['azp'])} statt ${o.clientId}`);
      if (payload['typ'] !== undefined && payload['typ'] !== 'Bearer') throw new Error('typ');
      return String(payload['preferred_username'] ?? payload['client_id'] ?? payload.sub ?? o.clientId).slice(0, 120);
    } catch (err) {
      const why = (err as Error).message;
      req.log.warn({ err: why, issuer: o.issuer, clientId: o.clientId }, 'werkbank push rejected: token');
      await writeAudit(o.pool, req, { ...deny, outcome: 'denied', details: { reason: 'token', why: why.slice(0, 200) } });
      // Grund, erwarteter Client und Aussteller stehen im Protokoll und im Audit-Log, nicht in der Antwort
      throw new HttpError(401, 'Token der Werkbank abgelehnt – Einzelheiten im Protokoll des Portals', 'push_token');
    }
  };

  app.post(`${PUSH_PREFIX}tls`, { bodyLimit: 160 * 1024, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const actor = await authenticate(req);
    if (!o.hostname) throw new HttpError(503, 'PUBLIC_ORIGIN ist nicht gesetzt – Hostname unbekannt', 'not_configured');
    const b = Body.parse(req.body);
    let result;
    try {
      const certs = (b.certPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []).map((p) => new X509Certificate(p));
      result = checkServerCertificate({ keys: [createPrivateKey(b.keyPem)], certs }, o.hostname);
    } catch {
      throw new HttpError(422, 'Zertifikat oder Schlüssel ist nicht lesbar', 'p12_invalid');
    }
    if (!result.ok || !result.info) {
      await writeAudit(o.pool, req, { action: 'admin.tls.install', entityType: 'tls', outcome: 'failure', details: { source: 'werkbank-push', errors: result.errors } });
      throw new HttpError(422, result.errors.join(' '), 'cert_rejected');
    }
    await installTlsFiles(o.dir, result, `Werkbank (${actor})`);
    await writeAudit(o.pool, req, { action: 'admin.tls.install', entityType: 'tls', entityId: result.info.fingerprint256.slice(0, 59),
      details: { source: 'werkbank-push', actor, subject: result.info.subject, issuer: result.info.issuer, validTo: result.info.validTo, warnings: result.warnings.length } });
    return { ok: true, fingerprint256: result.info.fingerprint256, warnings: result.warnings };
  });

  const sites = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  const siteAuth = async (req: FastifyRequest) => {
    await authenticate(req, { action: 'admin.site.push', entityType: 'site' });
    if (!sitesOn()) throw new HttpError(409, SITES_OFF, 'sites_off');
  };

  app.post(`${PUSH_PREFIX}sites`, sites, async (req, reply) => {
    await siteAuth(req);
    const b = SiteCreate.parse(req.body);
    await withTx(o.pool, async (c) => {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.sites'))`);
      const have = (await c.query<{ name: string }>('SELECT name FROM sites WHERE id = $1', [b.id])).rows[0];
      if (have) {
        if (have.name !== b.name) throw conflict('Diese Dienststelle gibt es im Portal schon unter einem anderen Namen.');
        return;
      }
      await createSite(c, req, b.name, { id: b.id, actor: b.actor });
      await c.query('UPDATE sites SET active = $2, phone = $3, hours_checked = $4, sla_checked = $4 WHERE id = $1', [b.id, b.active, b.phone, b.startValues]);
    });
    void o.sendSites();
    reply.code(201);
    return { id: b.id };
  });

  app.post(`${PUSH_PREFIX}sites/:id`, sites, async (req) => {
    await siteAuth(req);
    const { id } = SiteId.parse(req.params);
    const b = SiteUpdate.parse(req.body);
    await withTx(o.pool, async (c) => {
      if (!b.active) await keepOneActive(c, id);
      const before = (await c.query<{ name: string; active: boolean }>('SELECT name, active FROM sites WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!before) throw notFound();
      await c.query('UPDATE sites SET name = $2, active = $3, updated_at = now() WHERE id = $1', [id, b.name, b.active]).catch(nameTaken);
      await writeAudit(c, req, { action: 'admin.site.update', entityType: 'site', entityId: id,
        details: { source: 'werkbank', actor: b.actor, before, after: { name: b.name, active: b.active } } });
    });
    void o.sendSites();
    return { ok: true };
  });

  app.post(`${PUSH_PREFIX}sites/:id/delete`, sites, async (req) => {
    await siteAuth(req);
    const { id } = SiteId.parse(req.params);
    const { actor } = z.object({ actor: Actor }).strict().parse(req.body);
    const gone = await withTx(o.pool, async (c) => {
      const s = (await c.query<{ sees_all: boolean }>('SELECT sees_all FROM sites WHERE id = $1 FOR UPDATE', [id])).rows[0];
      // Schon gelöscht (z. B. im Portal oder Antwort verloren): Ziel erreicht
      if (!s) return true;
      if (s.sees_all) throw new HttpError(409, 'Diese Dienststelle sieht im Portal alle anderen ein. Löschen lässt sie sich nur dort.', 'site_sees_all');
      const { name, staff } = await deleteSite(c, id);
      for (const sub of staff) await syncAccess(c, req, sub);
      await writeAudit(c, req, { action: 'admin.site.delete', entityType: 'site', entityId: id, details: { name, source: 'werkbank', actor } });
      return false;
    });
    if (!gone) {
      invalidateAssistant();
      invalidateSchedule();
      void o.sendSites();
    }
    return { ok: true };
  });
}
