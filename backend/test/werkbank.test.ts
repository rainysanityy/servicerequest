import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type pg from 'pg';
import { parsePkcs12 } from '../src/pkcs12.js';
import { syncTlsFromWerkbank } from '../src/routes/werkbank.js';
import { HttpError } from '../src/util.js';
import { siteSender, WerkbankClient } from '../src/werkbank.js';

const audit: unknown[] = [];
const pool = { query: async (_s: string, p: unknown[]) => { audit.push(p); return { rows: [], rowCount: 1 }; } } as unknown as pg.Pool;
const log = { info: () => undefined, warn: () => undefined } as never;

function fakeClient(file: string, password: string): WerkbankClient {
  const c = parsePkcs12(readFileSync(join(__dirname, 'fixtures', file)), password);
  const leaf = c.certs.find((x) => c.keys.some((k) => x.checkPrivateKey(k)))!;
  const pkg = {
    sha256: leaf.fingerprint256,
    certPem: [leaf, ...c.certs.filter((x) => x !== leaf)].map((x) => x.toString()).join('\n'),
    keyPem: String(c.keys[0]!.export({ type: 'pkcs8', format: 'pem' })),
  };
  return { o: { certTarget: 'portal' }, certMeta: async () => ({ sha256: pkg.sha256, notAfter: null, name: 'x' }), certFetch: async () => pkg } as unknown as WerkbankClient;
}

describe('TLS-Abgleich mit der Werkbank', () => {
  it('installiert ein neues, gültiges Zertifikat und danach nichts mehr', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tls-'));
    const wb = fakeClient('ec-aes.p12', 'Geheim123!');
    expect(await syncTlsFromWerkbank(pool, wb, dir, 'portal.firma.de', log)).toBe('installed');
    expect(existsSync(join(dir, 'tls.crt')) && existsSync(join(dir, 'tls.key'))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')).uploadedBy).toBe('werkbank-sync');
    expect(await syncTlsFromWerkbank(pool, wb, dir, 'portal.firma.de', log)).toBe('unchanged');
  });
  it('lehnt ein Zertifikat für einen anderen Hostnamen ab und lässt die Ablage unverändert', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tls-'));
    expect(await syncTlsFromWerkbank(pool, fakeClient('wronghost.p12', 'x'), dir, 'portal.firma.de', log)).toBe('rejected');
    expect(existsSync(join(dir, 'meta.json'))).toBe(false);
  });
  it('ohne Ziel kein Abgleich', async () => {
    const wb = { o: {} } as unknown as WerkbankClient;
    expect(await syncTlsFromWerkbank(pool, wb, '/nicht-da', 'portal.firma.de', log)).toBe('none');
  });
});

describe('Dienststellen an die Werkbank', () => {
  const quiet = { info: () => undefined, warn: () => undefined };
  it('liest die Liste je Aufruf frisch und sendet der Reihe nach', async () => {
    let n = 0;
    const db = { query: async (sql: string) => ({ rows: sql.startsWith('SELECT id, name') ? [{ id: 'a', name: `Stand ${++n}`, active: true }] : [] }) } as unknown as pg.Pool;
    const got: string[] = [];
    const send = siteSender(db, { sendSites: async (s) => { if (!got.length) await new Promise((r) => setTimeout(r, 20)); got.push(s[0]!.name); return { changed: 1 }; } }, quiet);
    await Promise.all([send(), send()]);
    expect(got).toEqual(['Stand 1', 'Stand 2']);
  });
  it('ein Fehler landet im Log und blockiert den nächsten Versuch nicht', async () => {
    const db = { query: async () => ({ rows: [] }) } as unknown as pg.Pool;
    let calls = 0; const warned: unknown[] = [];
    const send = siteSender(db, { sendSites: async () => { if (++calls === 1) throw new Error('weg'); return { changed: 0 }; } }, { ...quiet, warn: (o) => warned.push(o) });
    await send(); await send();
    expect([calls, warned]).toEqual([2, [{ err: 'weg' }]]);
  });
  it('fragt kein Lager ab, solange die Werkbank keine Dienststellen angenommen hat', async () => {
    // Eine ältere Werkbank ignoriert siteId und zeigte jeder Dienststelle das Lager des Hauptstandorts
    const wb = new WerkbankClient({ baseUrl: 'https://wb.invalid', tokenUrl: 'https://kc.invalid', clientId: 'x', clientSecret: 'x' });
    for (const p of [wb.stock('s1'), wb.devices('s1', 'a'), wb.issued('s1', 'SR-1')]) await expect(p).rejects.toMatchObject({ code: 'site_unknown' });
  });
  it('ältere Werkbank ohne views: Liste noch einmal ohne, andere Fehler nicht wiederholen', async () => {
    const wb = new WerkbankClient({ baseUrl: 'https://wb.invalid', tokenUrl: 'https://kc.invalid', clientId: 'x', clientSecret: 'x' });
    const bodies: object[] = []; let status = 400;
    Object.assign(wb, { call: async (_m: string, _p: string, body: object) => { bodies.push(body); if ('views' in body) throw new HttpError(status, 'x'); return { changed: 1 }; } });
    const views = [{ sub: 'u', sites: ['a'] }];
    expect(await wb.sendSites([], views)).toEqual({ changed: 1 });
    expect(bodies).toEqual([{ sites: [], views }, { sites: [] }]);
    status = 502;
    await expect(wb.sendSites([], views)).rejects.toMatchObject({ statusCode: 502 });
  });
  it('ohne Kopplung passiert nichts', async () => { await expect(siteSender(null as unknown as pg.Pool, null, quiet)()).resolves.toBeUndefined(); });
});

describe('Konfiguration der Kopplung', () => {
  const base = { DB_USER: 'portal_app', DB_PASSWORD: 'x' };
  it('leere Werte aus docker-compose bedeuten „aus“', async () => {
    const { loadConfig } = await import('../src/config.js');
    const { env } = loadConfig({ ...base, WERKBANK_URL: '', WERKBANK_CA_FILE: '', WERKBANK_CERT_TARGET: '', WERKBANK_CLIENT_SECRET_FILE: '/run/werkbank/client_secret' }, false);
    expect(env.WERKBANK_URL).toBeUndefined();
    expect(env.WERKBANK_CA_FILE).toBeUndefined();
  });
  it('nimmt nur https-Adressen', async () => {
    const { loadConfig } = await import('../src/config.js');
    expect(() => loadConfig({ ...base, WERKBANK_URL: 'http://tools.firma.local' }, false)).toThrow(/WERKBANK_URL/);
    expect(loadConfig({ ...base, WERKBANK_URL: 'https://tools.firma.local' }, false).env.WERKBANK_URL).toBe('https://tools.firma.local');
  });
});
