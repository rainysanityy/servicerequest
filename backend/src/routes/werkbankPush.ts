/**
 * Empfang des TLS-Zertifikats, das die Admin-Werkbank aus ihrem Tresor ausrollt (Push; Standard: AUS).
 *
 * Eingeschaltet mit WERKBANK_PUSH_CLIENT_ID (scripts/werkbank-kopplung.sh setzt „werkbank-admin-api“):
 *  - Anmeldung nur mit Client-Credentials-Token dieses Keycloak-Clients (gleicher Realm, Signatur + Issuer + azp geprüft)
 *  - optional nur von WERKBANK_PUSH_ALLOW_CIDR (IP der Werkbank)
 *  - gleiche Prüfungen wie beim Upload (Schlüssel passt, Hostname, Laufzeit, Schlüsselstärke, EKU)
 *  - Ablage im Volume „tls“; der Proxy prüft mit nginx -t und lädt neu (bei Fehlern bleibt das bisherige Zertifikat)
 * Die Werkbank prüft danach selbst per TLS-Handshake, ob das neue Zertifikat ausgeliefert wird.
 * Schlüssel und Zertifikat stehen nie im Protokoll.
 */
import { BlockList, isIPv4, isIPv6 } from 'node:net';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { jwtVerify, type JWTVerifyGetKey } from 'jose';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { checkServerCertificate } from '../pkcs12.js';
import { HttpError } from '../util.js';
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
}

export const PUSH_PREFIX = '/api/integration/werkbank/';

const Body = z.object({
  certPem: z.string().min(100).max(64 * 1024),
  keyPem: z.string().min(100).max(16 * 1024),
  sha256: z.string().max(100).optional(),
}).strict();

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

  const authenticate = async (req: FastifyRequest): Promise<string> => {
    if (!o.clientId) throw new HttpError(404, 'Nicht gefunden', 'not_found');
    const ip = req.ip.replace(/^::ffff:/, '');
    if (allow && !allow.check(ip, isIPv4(ip) ? 'ipv4' : 'ipv6')) {
      await writeAudit(o.pool, req, { action: 'admin.tls.push', entityType: 'tls', outcome: 'denied', details: { reason: 'ip', ip } });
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
      await writeAudit(o.pool, req, { action: 'admin.tls.push', entityType: 'tls', outcome: 'denied', details: { reason: 'token', why: why.slice(0, 200) } });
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
}
