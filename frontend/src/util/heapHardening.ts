/**
 * Heap-Härtung (GrapheneOS hardened_malloc) aus dem Sicherheits-Audit zusammenfassen:
 * die Live-Prüfung des Backends („hardened_malloc: Portal-Backend“) und der Server-Bericht aus verify.sh
 * („hardened_malloc installiert“, „hardened_malloc: <dienst>“, „hardened_malloc: Container“).
 */
type Status = 'ok' | 'warn' | 'fail' | 'info';
interface Check { id: string; title: string; status: Status; detail?: string }

/** unvollstaendig = nur das Backend geprüft, der Server-Bericht sagt dazu nichts */
export type HeapState = 'aktiv' | 'teilweise' | 'fehlt' | 'unvollstaendig' | 'unbekannt';
export interface HeapPart { name: string; status: Status; detail?: string }
export interface HeapSummary { state: HeapState; ok: number; total: number; parts: HeapPart[]; version: string | null; hostOff: boolean; hostChecked: boolean }

const PART = /^hardened_malloc: (.+)$/;

export function heapSummary(checks: Check[]): HeapSummary | null {
  const parts = checks.flatMap((c) => { const m = PART.exec(c.title); return m ? [{ name: m[1]!, status: c.status, detail: c.detail }] : []; });
  const lib = checks.find((c) => c.title === 'hardened_malloc installiert');
  const hostOff = checks.some((c) => c.title === 'hardened_malloc für Netz- und Systemdienste');
  if (!parts.length && !lib && !hostOff) return null;

  // „info“ = im Server-Bericht bewusst ausgenommen
  const counted = parts.filter((p) => p.status !== 'info');
  const ok = counted.filter((p) => p.status === 'ok').length;
  const failed = counted.some((p) => p.status === 'fail') || lib?.status === 'fail';
  const hostChecked = hostOff || !!lib;
  const state: HeapState = ok === 0 ? (failed ? 'fehlt' : 'unbekannt')
    : failed || ok < counted.length || hostOff ? 'teilweise'
      : hostChecked ? 'aktiv' : 'unvollstaendig';
  const version = lib?.status === 'ok' ? /Version (\S+?),/.exec(lib.detail ?? '')?.[1] ?? null : null;
  return { state, ok, total: counted.length, parts, version, hostOff, hostChecked };
}
