import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { countTicks } from '../src/components/charts';
import Statistics, { flowBuckets } from '../src/pages/Statistics';
import { mockApi, renderRoute } from './helpers';
import { auth, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => (await import('./mocks')).authMock);
beforeEach(() => { auth.me = { ...testUser, multiSite: true }; vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });

const general = {
  openNow: 20, resolved: 32, slaPct: 81.3, avgResolutionHours: 27.3, medianFirstResponseHours: 1.5,
  resolvedWeekly: [{ label: '07.12.', value: 8 }, { label: '14.12.', value: 6 }, { label: '21.12.', value: 1 }],
  resolutionByCategory: [{ label: 'Software', value: 24.4, n: 5 }, { label: 'Hardware', value: 37.5, n: 5 }],
  mine: [{ code: 'new', label: 'Neu', value: 0 }, { code: 'in_progress', label: 'In Bearbeitung', value: 1 }],
};
const support = {
  openByStatus: [{ code: 'new', label: 'Neu', value: 5 }, { code: 'resolved', label: 'Gelöst', value: 5 }],
  openByPriority: [{ code: 'low', value: 1 }], flow: [{ label: '24.12.', created: 5, resolved: 1 }, { label: '25.12.', created: 0, resolved: 2 }],
  aging: ['< 1 Tag', '1–3 Tage', '3–7 Tage', '7–14 Tage', '> 14 Tage'].map((label, i) => ({ label, value: i })),
  categoryVolume: [{ label: 'Telefonie', value: 1 }],
  slaByPriority: [{ code: 'low', resolved: 0, sla_pct: null, median_first_response_h: 3 }, { code: 'high', resolved: 6, sla_pct: 33.3, median_first_response_h: null }],
  unassigned: 8, overdue: 1, waitingForUser: 1, feedback: { n: 1, avg: null, dist: null, responseRate: null },
};
const show = (stats: object, at = '/statistik') => { mockApi({ 'GET /api/stats': { days: 30, site: 'a', siteName: 'Nebenstandort', sites: [{ id: 'a', name: 'Nebenstandort' }], hidden: false, ...stats } }); renderRoute(at, '/statistik', <Statistics />); };

describe('Statistik', () => {
  it('nennt das SLA-Ziel und sortiert Kategorien nach Dauer', async () => {
    show({ scope: 'user', general });
    expect(await screen.findByText(/knapp unter Ziel \(ab 90 %\)/)).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Ø Lösungszeit nach Kategorie' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Hardware37,5 h5 Tickets', 'Software24,4 h5 Tickets']);
    // Durchschnitt ohne die laufende Woche: (8 + 6) / 2
    expect(screen.getByText(/Durchschnitt der vollen Wochen: 7$/)).toBeInTheDocument();
    expect(screen.queryByText('Support-Betrieb')).not.toBeInTheDocument();
  });

  it('Support: fehlende SLA-Werte sind nicht 0 %, Kernaussagen stimmen mit den Daten überein', async () => {
    show({ scope: 'support', general, support });
    const sla = await screen.findByRole('list', { name: 'SLA-Erfüllung nach Priorität' });
    const [low, high] = within(sla).getAllByRole('listitem');
    expect(low).toHaveTextContent('–noch keins gelöst');
    expect(high).toHaveTextContent('33,3 %6 gelöst');
    expect(screen.getByText('2 Tickets mehr herein')).toBeInTheDocument();
    expect(screen.getByText('7 offene Tickets sind')).toBeInTheDocument();
    const card = screen.getByRole('region', { name: 'SLA-Erfüllung nach Priorität' });
    await userEvent.click(within(card).getByRole('button', { name: 'Tabelle' }));
    expect(within(card).getByRole('table')).toHaveTextContent('Erste Antwort (Median)');
  });

  it('Dienststelle: Auswahl nur bei mehreren, lädt die Statistik neu', async () => {
    show({ scope: 'support', general, support });
    expect(await screen.findByText('Nebenstandort')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Dienststelle' })).not.toBeInTheDocument();
    cleanup();
    show({ scope: 'support', general, support, site: 'all', siteName: 'Alle Dienststellen', sites: [{ id: 'all', name: 'Alle Dienststellen' }, { id: 'a', name: 'Nebenstandort' }] });
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Dienststelle' }), 'a');
    const urls = vi.mocked(fetch).mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('/api/stats?') && u.includes('site=a'))).toBe(true);
    expect(urls.some((u) => u.includes('/api/forecast?site='))).toBe(true);
  });

  it('öffnet mit ?site=<ID> gleich diese Dienststelle', async () => {
    show({ scope: 'user', general }, '/statistik?site=a');
    expect(await screen.findByText('Nebenstandort')).toBeInTheDocument();
    expect(String(vi.mocked(fetch).mock.calls[0]![0])).toContain('site=a');
  });

  it('kleine Dienststelle: Leistungswerte sind ausgeblendet statt 0', async () => {
    show({ scope: 'support', hidden: true, general: { ...general, resolved: null, slaPct: null, resolvedWeekly: [], resolutionByCategory: [] },
      support: { ...support, flow: support.flow.map((f) => ({ ...f, resolved: null })) } });
    expect(await screen.findByText(/sind hier ausgeblendet/)).toBeInTheDocument();
    expect(screen.queryByText('SLA-Erfüllung')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'SLA-Erfüllung nach Priorität' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Eingang' })).not.toHaveTextContent('Gelöst');
    expect(screen.getByText('Offene Tickets')).toBeInTheDocument();
  });

  it('ohne gewählte Dienststelle: Hinweis und eigene Anfragen', async () => {
    show({ scope: 'user', general, siteName: null, sites: [] });
    expect(await screen.findByText(/sobald Sie Ihre Dienststelle gewählt haben/)).toBeInTheDocument();
    expect(screen.queryByText('Offene Tickets')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Meine Anfragen nach Status' })).toBeInTheDocument();
  });

  it('lange Zeiträume werden von heute rückwärts summiert, kurze Reste entfallen', () => {
    const flow = Array.from({ length: 53 }, (_, i) => ({ label: String(i), created: 1, resolved: 2 }));
    const b = flowBuckets(flow, 4);
    expect(b).toHaveLength(13);
    expect(b[0]).toEqual({ label: '1', created: 4, resolved: 8 });
    expect(flowBuckets(flow.slice(0, 13), 7).map((f) => f.created)).toEqual([6, 7]);
    expect(flowBuckets(flow, 1)).toEqual(flow);
  });

  it('Achsen haben nur ganze Schritte und reichen über den größten Wert', () => {
    for (const v of [0, 1, 3, 7, 8, 13, 21, 99, 122, 1001]) {
      const t = countTicks(v);
      expect(t.every(Number.isInteger)).toBe(true);
      expect(t[t.length - 1]).toBeGreaterThanOrEqual(v);
      expect(t.length).toBeLessThanOrEqual(6);
    }
  });
});
