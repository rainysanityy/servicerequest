import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { HttpError } from '../util.js';

/**
 * Dokumentation im Admin-Bereich: die PDFs aus docs/pdf in genau der Fassung, die mit dem Portal
 * installiert ist (beim Image-Bau aus dem Repository übernommen, siehe backend/Dockerfile).
 * Version und Datum stammen aus dem Kopf der Markdown-Quelle in docs/src.
 */
export const DOCUMENTS = [
  { id: 'benutzerhandbuch', file: 'Benutzerhandbuch.pdf', src: '01-Benutzerhandbuch.md' },
  { id: 'support-admin', file: 'Support-und-Admin-Handbuch.pdf', src: '02-Support-und-Admin-Handbuch.md' },
  { id: 'infosicherheit', file: 'Infosicherheitskonzept.pdf', src: '03-Infosicherheitskonzept.md' },
  { id: 'datenschutz', file: 'Datenschutzkonzept.pdf', src: '04-Datenschutzkonzept.md' },
  { id: 'betrieb', file: 'Betriebskonzept.pdf', src: '05-Betriebskonzept.md' },
  { id: 'installation', file: 'Installationsanleitung.pdf', src: '06-Installationsanleitung.md' },
] as const;

const Params = z.object({ id: z.enum(DOCUMENTS.map((d) => d.id) as [string, ...string[]]) }).strict();
const Query = z.object({ download: z.enum(['0', '1']).optional() }).strict();

function frontMatter(md: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---/.exec(md);
  const out: Record<string, string> = {};
  for (const line of (m?.[1] ?? '').split('\n')) {
    const kv = /^([a-z]+):\s*"?(.*?)"?\s*$/.exec(line);
    if (kv) out[kv[1]!] = kv[2]!;
  }
  return out;
}

export async function documentRoutes(app: FastifyInstance, { pool, dir }: { pool: pg.Pool; dir?: string }) {
  const admin = requireRole(pool, 'admin');
  const base = resolve(dir ?? process.env['DOCS_DIR'] ?? join(process.cwd(), 'docs'));

  app.get('/api/admin/documents', { preHandler: admin }, async () => {
    const items = await Promise.all(DOCUMENTS.map(async (d) => {
      const [st, md] = await Promise.all([
        stat(join(base, 'pdf', d.file)).catch(() => null),
        readFile(join(base, 'src', d.src), 'utf8').catch(() => ''),
      ]);
      const fm = frontMatter(md);
      return {
        id: d.id, file: d.file, title: fm['title'] ?? d.file.replace(/\.pdf$/, ''), subtitle: fm['subtitle'] ?? null,
        version: fm['version'] ?? null, date: fm['date'] ?? null, classification: fm['classification'] ?? null,
        audience: fm['audience'] ?? null, available: !!st?.isFile(), size: st?.isFile() ? st.size : null,
      };
    }));
    return { items };
  });

  app.get('/api/admin/documents/:id', { preHandler: admin }, async (req, reply) => {
    const { id } = Params.parse(req.params);
    const { download } = Query.parse(req.query ?? {});
    const d = DOCUMENTS.find((x) => x.id === id)!;
    const path = join(base, 'pdf', d.file);
    const st = await stat(path).catch(() => null);
    if (!st?.isFile()) throw new HttpError(404, 'Dokument ist in dieser Installation nicht vorhanden', 'not_found');
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Length', String(st.size))
      .header('Content-Disposition', `${download === '1' ? 'attachment' : 'inline'}; filename="${d.file}"`)
      .header('Cache-Control', 'no-store');
    return reply.send(createReadStream(path));
  });
}
