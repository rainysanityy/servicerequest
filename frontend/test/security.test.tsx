import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SecurityAdmin } from '../src/pages/AdminSecurity';
import { heapSummary } from '../src/util/heapHardening';
import { mockApi, renderRoute } from './helpers';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);

type Status = 'ok' | 'warn' | 'fail' | 'info';
const c = (title: string, status: Status, detail?: string) => ({ id: title, category: 'Test', title, status, detail });
const backend = (s: Status = 'ok') => c('hardened_malloc: Portal-Backend', s);
const lib = c('hardened_malloc installiert', 'ok', 'Version 2026121600-d84693b, /usr/local/lib64/libhardened_malloc.so');

describe('Heap-Härtung zusammenfassen', () => {
  it('alles geladen: aktiv; Ausnahmen zählen nicht mit', () =>
    expect(heapSummary([backend(), lib, c('hardened_malloc: sshd', 'ok'), c('hardened_malloc: nginx', 'info', 'ausgenommen')]))
      .toMatchObject({ state: 'aktiv', ok: 2, total: 2, version: '2026121600-d84693b' }));
  it('ein Dienst ohne: teilweise', () => expect(heapSummary([backend(), lib, c('hardened_malloc: Container', 'fail')])).toMatchObject({ state: 'teilweise', ok: 1, total: 2 }));
  it('Bibliothek auf dem Server fehlt: nicht „aktiv“', () => expect(heapSummary([backend(), c('hardened_malloc installiert', 'fail')])!.state).toBe('teilweise'));
  it('auf dem Server abgeschaltet: nicht „aktiv“', () => expect(heapSummary([backend(), c('hardened_malloc für Netz- und Systemdienste', 'info')])).toMatchObject({ state: 'teilweise', hostOff: true }));
  it('ohne Server-Bericht nur unvollständig', () => expect(heapSummary([backend()])!.state).toBe('unvollstaendig'));
  it('nicht geladen bzw. nicht prüfbar', () => {
    expect(heapSummary([backend('fail')])!.state).toBe('fehlt');
    expect(heapSummary([backend('warn')])!.state).toBe('unbekannt');
  });
  it('ohne Prüfungen: keine Karte', () => expect(heapSummary([c('SELinux', 'ok')])).toBeNull());
});

it('Admin → Sicherheit zeigt die Karte mit den Diensten', async () => {
  mockApi({ 'GET /api/admin/security-audit': { generatedAt: '2026-12-26T12:00:00Z', summary: { ok: 2, warn: 0, fail: 1, info: 0 },
    checks: [backend(), lib, c('hardened_malloc: rsyslog', 'fail', 'läuft noch ohne')], host: { available: true, generatedAt: '2026-12-26T11:40:00Z', hostname: 'srv', stale: false } } });
  renderRoute('/admin/sicherheit', '/admin/sicherheit', <SecurityAdmin />);
  const card = await screen.findByRole('region', { name: 'Heap-Härtung' });
  expect(card).toHaveTextContent('teilweise aktiv · 1 von 2 · Version 2026121600-d84693b');
  expect(within(card).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Portal-Backend', 'rsyslog: nicht aktiv']);
});
