import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type pg from 'pg';
import { describe, expect, it } from 'vitest';
import { heapHardened, runSecurityAudit } from '../src/securityAudit.js';

describe('Heap-Härtung (hardened_malloc) im Sicherheits-Audit', () => {
  it('erkennt die geladene Bibliothek an der Speicherbelegung des Prozesses', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'maps-'));
    const maps = async (lib: string) => { const f = path.join(dir, 'maps'); await writeFile(f, `7f00-7f01 r-xp 00000000 08:01 42 ${lib}\n`); return heapHardened(f); };
    expect(await maps('/usr/local/lib/libhardened_malloc.so')).toBe(true);
    expect(await maps('/usr/lib/libc.so.6')).toBe(false);
    await expect(heapHardened(path.join(dir, 'fehlt'))).rejects.toThrow();
  });

  it.runIf(process.platform === 'linux')('meldet den eigenen Prozess, nicht die Konfiguration', async () => {
    const pool = { query: async () => { throw new Error('keine Datenbank'); } } as unknown as pg.Pool;
    const before = process.env['LD_PRELOAD'];
    process.env['LD_PRELOAD'] = '/usr/local/lib/libhardened_malloc.so'; // nur gesetzt, nicht geladen
    try {
      const r = await runSecurityAudit(pool, null, { publicOrigin: 'https://portal.example', proxyAddr: '127.0.0.1:1', hostReportFile: '/fehlt.json',
        allowedEmailDomains: [], lockDays: 0, deleteDays: 0, rateLimitMax: 300, retentionTicketDays: 1, retentionAuditDays: 1 });
      expect(r.checks.find((c) => c.id === 'app.heap')).toMatchObject({ title: 'hardened_malloc: Portal-Backend', status: 'fail' });
    } finally {
      if (before === undefined) delete process.env['LD_PRELOAD']; else process.env['LD_PRELOAD'] = before;
    }
  });
});
