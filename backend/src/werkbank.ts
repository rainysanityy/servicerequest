/**
 * Kopplung mit der Admin-Werkbank (standardmäßig AUS: ohne WERKBANK_URL ist alles abgeschaltet).
 *
 *  - Lager: Bestand lesen (Hinweis für den UHD), Gerät oder Menge mit Ticketnummer ausbuchen.
 *  - Dienststellen: Das Portal schickt seine vollständige Liste (Name, Aktivstatus, Reihenfolge), keine Personen.
 *  - TLS: Das Portal holt das ihm in der Werkbank zugewiesene Zertifikat ab (Pull) und installiert es
 *    über dieselbe Ablage wie der manuelle Upload (Volume "tls", Proxy prüft mit nginx -t und lädt neu).
 *
 * Anmeldung an der Werkbank per Client-Credentials (vertraulicher Client "servicerequest-werkbank").
 * Feste Basis-URL aus der Konfiguration (kein Nutzer-Input), TLS mit der internen CA.
 */
import { request } from 'node:https';
import { readFileSync } from 'node:fs';
import type pg from 'pg';
import type { DbClient } from './db.js';
import { HttpError } from './util.js';

/** Technische Ursache für das Log (nicht für die Oberfläche), z. B. TLS- oder DNS-Fehler. */
export function errorDetail(e: unknown): string {
  return (e as { detail?: string }).detail ?? (e as Error).message;
}
function detailed(e: HttpError, detail: string): HttpError {
  return Object.assign(e, { detail });
}

export interface WerkbankOptions {
  baseUrl: string;          // z. B. https://werkbank.example.local
  tokenUrl: string;         // Keycloak-Token-Endpunkt des Realms
  clientId: string;
  clientSecret: string;
  caFile?: string;          // interne CA (PEM), sonst System-Vertrauensspeicher
  certTarget?: string;      // Ziel-Name in der Werkbank, z. B. "portal" (leer = kein TLS-Abgleich)
}

export interface StockArticle { id: string; category: string; manufacturer: string; name: string; serialized: boolean; min_quantity: number; in_stock: number; low: boolean; empty: boolean }
export interface StockDevice { id: string; serial_no: string; asset_tag: string; warranty_until: string | null }

export class WerkbankClient {
  /** Hat diese Werkbank die Dienststellen angenommen? Eine ältere kennt siteId nicht und lieferte jedem dasselbe Lager. */
  private hasSites = false;
  private token: { value: string; exp: number } | null = null;
  private readonly ca?: Buffer;
  constructor(readonly o: WerkbankOptions) {
    this.ca = o.caFile ? readFileSync(o.caFile) : undefined;
  }

  private raw(method: string, url: string, headers: Record<string, string>, body?: string): Promise<{ status: number; text: string }> {
    return new Promise((resolve, reject) => {
      const req = request(url, { method, headers, ca: this.ca, timeout: 8000 }, (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => { size += c.length; if (size > 512 * 1024) { req.destroy(); reject(new Error('Antwort zu groß')); } else chunks.push(c); });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      });
      req.on('timeout', () => req.destroy(new Error('Zeitüberschreitung')));
      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.exp - 20_000) return this.token.value;
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: this.o.clientId, client_secret: this.o.clientSecret }).toString();
    const url = this.o.tokenUrl;
    const res = url.startsWith('https:')
      ? await this.raw('POST', url, { 'Content-Type': 'application/x-www-form-urlencoded' }, body)
      : await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(5000) })
        .then(async (r) => ({ status: r.status, text: await r.text() }));
    if (res.status !== 200) throw detailed(new HttpError(502, 'Anmeldung an der Werkbank fehlgeschlagen', 'werkbank_unavailable'), `Keycloak-Token: HTTP ${res.status} ${res.text.slice(0, 200)}`);
    const data = JSON.parse(res.text) as { access_token: string; expires_in: number };
    this.token = { value: data.access_token, exp: Date.now() + data.expires_in * 1000 };
    return data.access_token;
  }

  private async forSite<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    if (!this.hasSites) throw new HttpError(404, 'Die Werkbank kennt diese Dienststelle noch nicht', 'site_unknown');
    return this.call<T>(method, path, body);
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    if (!path.startsWith('/api/integration/')) throw new Error('Ungültiger Pfad');
    let res;
    try {
      res = await this.raw(method, new URL(path, this.o.baseUrl).toString(), {
        Authorization: `Bearer ${await this.accessToken()}`, Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      }, body !== undefined ? JSON.stringify(body) : undefined);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw detailed(new HttpError(502, 'Werkbank nicht erreichbar', 'werkbank_unavailable'), (e as Error).message);
    }
    const data = res.text ? JSON.parse(res.text) as { message?: string; error?: string } : {};
    if (res.status >= 400) {
      // Fachliche Fehler der Werkbank (z. B. "nicht genug auf Lager") durchreichen, alles andere neutral
      if (res.status === 400 || res.status === 404 || res.status === 409) throw new HttpError(res.status, data.message ?? 'Fehler in der Werkbank', data.error ?? 'werkbank_error');
      throw detailed(new HttpError(502, `Werkbank antwortet mit Fehler ${res.status}`, 'werkbank_error'), `HTTP ${res.status} ${res.text.slice(0, 200)}`);
    }
    return data as T;
  }

  /**
   * Lager je Dienststelle. Fehler der Werkbank: 404 site_unknown (Dienststelle dort noch nicht angekommen, siehe
   * siteSender), 409 stock_site (Artikel gehört zum Lager einer anderen Dienststelle).
   */
  stock(siteId: string) { return this.forSite<StockArticle[]>('GET', `/api/integration/stock?siteId=${encodeURIComponent(siteId)}`); }
  devices(siteId: string, articleId: string) { return this.forSite<StockDevice[]>('GET', `/api/integration/stock/${encodeURIComponent(articleId)}/devices?siteId=${encodeURIComponent(siteId)}`); }
  issue(b: { siteId: string; ref: string; ticket: string; person: string; personSub?: string; personUsername?: string; actor: string; articleId: string; deviceId?: string; quantity?: number; note?: string }) {
    return this.forSite<{ duplicate: boolean; movement: { id: number; serial_no: string; quantity: number } }>('POST', '/api/integration/stock/issue', b);
  }
  /** Was aus dem Lager der Dienststelle zu einem Ticket ausgegeben wurde und was die Person (Keycloak-sub) gerade daraus hat */
  issued(siteId: string, ticket: string, sub?: string) {
    const q = new URLSearchParams({ siteId, ticket });
    if (sub) q.set('sub', sub);
    return this.forSite<{ ticket: IssuedTicketLine[]; person: IssuedPersonLine[] }>('GET', `/api/integration/stock/issued?${q.toString()}`);
  }
  /** Vollständige Liste in Reihenfolge; Fehlendes schaltet die Werkbank nur inaktiv, reine Werkbank-Dienststellen bleiben */
  async sendSites(sites: { id: string; name: string; active: boolean }[], views: ViewLimit[]) {
    const send = (body: object) => this.call<{ changed: number }>('POST', '/api/integration/sites', body);
    // Eine ältere Werkbank lehnt views ab (400). Die Liste braucht sie trotzdem, sonst gäbe es im Portal kein Lager.
    const r = await send({ sites, views }).catch((e: unknown) => {
      if (e instanceof HttpError && e.statusCode === 400) return send({ sites });
      throw e;
    });
    this.hasSites = true;
    return r;
  }
  certMeta(target: string) { return this.call<{ sha256: string | null; notAfter: string | null; name: string }>('GET', `/api/integration/certs/${encodeURIComponent(target)}`); }
  certFetch(target: string) { return this.call<{ sha256: string; certPem: string; keyPem: string }>('POST', `/api/integration/certs/${encodeURIComponent(target)}/fetch`, {}); }
}

/** Beschränktes Konto (Keycloak-sub) und die Dienststellen, die es neben den eigenen sieht */
export interface ViewLimit { sub: string; sites: string[] }
/** Alle beschränkten Konten; wer fehlt, ist nicht beschränkt. */
export async function viewLimits(db: DbClient): Promise<ViewLimit[]> {
  return (await db.query<ViewLimit>(
    `SELECT l.sub, ARRAY(SELECT v.site_id FROM user_site_views v JOIN sites s ON s.id = v.site_id WHERE v.sub = l.sub ORDER BY s.sort_order) AS sites
       FROM user_view_limits l ORDER BY l.sub`)).rows;
}

/**
 * Schickt die Dienststellen und die beschränkten Konten an die Werkbank: nach jeder Änderung, beim Start und regelmäßig (holt Ausfälle nach).
 * Aufrufe laufen nacheinander und lesen die Liste jeweils frisch, damit nie ein alter Stand zuletzt ankommt.
 * Ein Fehler steht nur im Log: Dienststellen lassen sich auch ohne erreichbare Werkbank verwalten.
 */
export function siteSender(pool: pg.Pool, wb: Pick<WerkbankClient, 'sendSites'> | null, log: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void }): () => Promise<void> {
  if (!wb) return async () => undefined;
  let last = Promise.resolve();
  const run = async () => {
    try {
      const { rows } = await pool.query<{ id: string; name: string; active: boolean }>('SELECT id, name, active FROM sites ORDER BY sort_order, lower(name)');
      const r = await wb.sendSites(rows, await viewLimits(pool));
      if (r.changed) log.info({ changed: r.changed }, 'werkbank sites sent');
    } catch (err) { log.warn({ err: errorDetail(err) }, 'werkbank sites failed'); }
  };
  return () => (last = last.then(run));
}

export interface IssuedTicketLine { created_at: string; kind: 'out' | 'return'; article_name: string; serial_no: string; quantity: number; person: string; status_now: string | null; still_out: boolean | null }
export interface IssuedPersonLine { type: 'device' | 'transponder'; article_name: string; manufacturer: string; serial_no: string; since: string | null; ticket: string }
