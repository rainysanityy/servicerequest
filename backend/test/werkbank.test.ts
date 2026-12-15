import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type pg from 'pg';
import { parsePkcs12 } from '../src/pkcs12.js';
import { syncTlsFromWerkbank } from '../src/routes/werkbank.js';
import type { WerkbankClient } from '../src/werkbank.js';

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
