import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../src/api/types';
import { HomeSiteGate } from '../src/components/HomeSite';
import { SnackbarProvider } from '../src/components/ui';
import Admin from '../src/pages/Admin';
import { SitesAdmin } from '../src/pages/AdminSites';
import RequestForm from '../src/pages/RequestForm';
import SupportQueue from '../src/pages/SupportQueue';
import SupportUsers from '../src/pages/SupportUsers';
import TicketDetail from '../src/pages/TicketDetail';
import { mockApi, renderRoute } from './helpers';
import { auth, rights, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => (await import('./mocks')).authMock);
vi.mock('../src/components/Notifications', () => ({ useNotifications: () => ({ unreadTickets: new Set(), markTicketRead: () => undefined }), UnreadDot: () => null }));

const haupt = { id: 's1', name: 'Hauptstandort' }, neben = { id: 's2', name: 'Nebenstandort' };
const both = { items: [haupt, neben] };
const multi: Me = { ...testUser, multiSite: true };
const uhd: Me = { ...multi, sub: 'u-9', name: 'Uwe Hansen', roles: ['user', 'first-level'], links: 'write', sites: [haupt], viewSites: [haupt], rights: rights('write') };
const admin: Me = { ...uhd, roles: ['user', 'first-level', 'admin'], sites: [], seesAllSites: true };
const siteAdmin: Me = { ...uhd, roles: ['user', 'first-level', 'site-admin'], sites: [neben], viewSites: [neben] };
const row = (s: typeof haupt, over = {}) => ({
  ...s, active: true, sees_all: s.id === 's1', people: 0, tickets: 0, open_tickets: 0, unassigned: 0, overdue: 0, approvals: 0, rights: rights('write'),
  phone: '4711', hours: 'Mo–Fr 08:00–16:00', hours_checked: true, sla_checked: true, announcement: false, solutions: 0, templates: 0, links: 0, ...over,
});

beforeEach(() => { auth.me = multi; });

describe('Administration → Dienststellen', () => {
  const uwe = { sub: 'u-9', name: 'Uwe Hansen', username: '61234568', admin: false, siteIds: ['s1'], views: null as string[] | null };
  const info = {
    items: [row(haupt, { tickets: 4, open_tickets: 3, overdue: 1 }), row(neben, { phone: '', hours_checked: false, sla_checked: false })],
    accounts: [uwe], linksForUsers: 'read', openWithoutSite: 0, werkbankUrl: null as string | null,
  };
  const open = (path = '', routes = {}, data: object = info) => {
    auth.me = admin;
    const api = mockApi({ 'GET /api/admin/sites': data, ...routes });
    renderRoute(`/admin/dienststellen${path}`, '/admin/dienststellen/*', <SitesAdmin />);
    return api;
  };

  it('zeigt je Dienststelle Zahlen, Team und was noch fehlt', async () => {
    open('', {}, { ...info, werkbankUrl: 'https://werkbank.test/einstellungen/standorte' });
    const h = await screen.findByRole('region', { name: 'Hauptstandort' }), n = screen.getByRole('region', { name: 'Nebenstandort' });
    expect(within(h).getByRole('link', { name: 'Hauptstandort: 1 Überfällig' })).toHaveAttribute('href', '/support?site=s1&overdue=true&snoozed=all');
    expect(within(h).getByText('Uwe Hansen')).toBeInTheDocument();
    expect(within(h).getByText('Vollständig eingerichtet')).toBeInTheDocument();
    expect(within(n).getAllByRole('link', { name: /für Nebenstandort einrichten/ }).map((a) => a.textContent)).toEqual(['Team', 'Telefonnummer', 'Servicezeiten', 'SLA-Fristen']);
    expect(screen.getByRole('link', { name: 'in der Werkbank verwalten' })).toHaveAttribute('href', 'https://werkbank.test/einstellungen/standorte');
  });

  describe('Einsicht je Person', () => {
    const nord = row({ id: 's3', name: 'Lager Nord' });
    const alex = { sub: 'u-2', name: 'Alex Berger', username: '61', admin: true, siteIds: ['s1'], views: null as string[] | null };
    const self = { ...alex, sub: 'u-9', name: 'Ich Selbst' };
    const body = (calls: { method: string; path: string; body?: unknown }[]) => calls.filter((c) => c.method === 'PUT').map((c) => c.body);
    const put = { 'PUT /api/admin/site-views/u-9': { views: [], unassigned: 0 }, 'PUT /api/admin/site-views/u-2': { views: [], unassigned: 0 } };
    const other = { ...uwe, sub: 'u-2' };

    it('Schalter an der Dienststelle: aus lässt die übrigen, an hebt die Beschränkung auf', async () => {
      const { calls } = open('/s2/team', put, { ...info, items: [...info.items, nord], accounts: [other] });
      await userEvent.click(await screen.findByRole('switch', { name: 'Uwe Hansen sieht Nebenstandort' }));
      expect(body(calls)).toEqual([{ siteIds: ['s3'] }]);
    });
    it('letzte fehlende freigeben: wieder alle, auch künftige', async () => {
      const { calls } = open('/s2/team', put, { ...info, items: [...info.items, nord], accounts: [{ ...other, views: ['s3'] }] });
      const sw = await screen.findByRole('switch', { name: 'Uwe Hansen sieht Nebenstandort' });
      expect(sw).not.toBeChecked();
      await userEvent.click(sw);
      expect(body(calls)).toEqual([{ siteIds: null }]);
    });
    it('Admin: erst nach Rückfrage; die eigene Einsicht ist gesperrt', async () => {
      const { calls } = open('/s2/team', put, { ...info, accounts: [alex, self] });
      expect(await screen.findByRole('switch', { name: 'Ich Selbst sieht Nebenstandort' })).toBeDisabled();
      await userEvent.click(screen.getByRole('switch', { name: 'Alex Berger sieht Nebenstandort' }));
      expect(body(calls)).toEqual([]);
      await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Beschränken' }));
      expect(body(calls)).toEqual([{ siteIds: [] }]);
    });
  });

  it('öffnet nach dem Anlegen die Seite der neuen Dienststelle', async () => {
    const data = { ...info, items: [...info.items] };
    const { calls } = open('', { 'POST /api/admin/sites': () => { data.items.push(row({ id: 's3', name: 'Lager Nord' }, { hours_checked: false })); return { id: 's3' }; } }, data);
    await userEvent.click(await screen.findByRole('button', { name: 'Dienststelle hinzufügen' }));
    const dialog = screen.getByRole('dialog', { name: 'Dienststelle hinzufügen' });
    expect(within(dialog).getByRole('button', { name: 'Anlegen' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Lager Nord');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    expect(await screen.findByRole('heading', { name: 'Lager Nord' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Einrichtung' })).toHaveTextContent('Noch niemand zugeordnet');
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({ path: '/api/admin/sites', body: { name: 'Lager Nord' } });
  });

  it('bestätigt Startwerte ohne Umweg', async () => {
    const { calls } = open('/s2', { 'POST /api/admin/sites/s2/confirm': { ok: true } });
    await userEvent.click(await screen.findByRole('button', { name: 'SLA-Fristen: Startwerte passen' }));
    expect(await screen.findByText('SLA-Fristen übernommen')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ part: 'sla' });
  });

  it('Seite der Dienststelle: Team ergänzen', async () => {
    const { calls } = open('/s2/team', { 'PUT /api/admin/uhd-sites/u-9': { sites: [], unassigned: 0 } });
    await userEvent.selectOptions(await screen.findByLabelText('Konto hinzufügen'), 'u-9');
    await userEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(await screen.findByText('Uwe Hansen gehört jetzt zu Nebenstandort')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ siteIds: ['s1', 's2'] });
  });

  it('Dienststelle mit Tickets ist nicht löschbar; unbekannte führt zur Übersicht', async () => {
    open('/s1');
    expect(await screen.findByRole('button', { name: 'Dienststelle löschen' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Andere Dienststelle öffnen'), 's2');
    expect(await screen.findByRole('button', { name: 'Dienststelle löschen' })).toBeEnabled();
  });

  it('speichert nur die Rolle der geänderten Dienststelle', async () => {
    const { calls } = open('/rechte', { 'PUT /api/admin/sites/s2/rights': {} });
    const save = await screen.findByRole('button', { name: 'Rechte speichern' });
    expect(save).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Support-Statistik: UHD Nebenstandort'), 'none');
    await userEvent.click(save);
    expect(await screen.findByText('Rechte gespeichert')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([{ method: 'PUT', path: '/api/admin/sites/s2/rights', body: rights('write', { stats: 'none' }) }]);
  });

  it('kein Schalter für die Einsicht; der Hauptstandort ist nicht löschbar; alte Adresse führt zu Benutzer & Rollen', async () => {
    open('/s1', {}, { ...info, items: [row(haupt), row(neben)] });
    expect(await screen.findByRole('button', { name: 'Dienststelle löschen' })).toBeDisabled();
    expect(screen.queryByRole('switch', { name: /Sieht alle/ })).toBeNull();
    cleanup();
    open('/konten');
    expect(await screen.findByTestId('location')).toHaveTextContent('/admin/rollen');
  });
});

describe('Administration → Benutzer & Rollen: Dienststellen', () => {
  const nord = { id: 's3', name: 'Lager Nord' };
  const items = [row(haupt), row(neben), row(nord)];
  const account = (id: string, name: string, admin: boolean, siteIds: string[], views: string[] | null = null) => ({ sub: id, name, username: id, admin, siteIds, views });
  const accounts = [account('u-2', 'Uwe Hansen', false, ['s1']), account('u-3', 'Petra Lang', true, ['s2']), account('u-9', 'Ich Selbst', true, ['s1'])];
  const user = (id: string, name: string, role: string, homeSite: string | null = null) => ({ id, username: id, name, email: null, enabled: true, emailVerified: true, createdAt: null, role, homeSite, otp: true, otpPending: false, lockedInactiveAt: null, lastSeen: null });
  const open = (enabled = true, path = '') => {
    auth.me = admin;
    const asked: URLSearchParams[] = [];
    const api = mockApi({
      'GET /api/admin/sites': { items, accounts }, 'GET /api/admin/users/status': { enabled },
      'GET /api/admin/users': ({ url }: { url: URL }) => {
        asked.push(url.searchParams);
        return { items: [user('u-2', 'Uwe Hansen', 'first-level'), user('u-3', 'Petra Lang', 'admin'), user('u-9', 'Ich Selbst', 'admin'), user('u-4', 'Nina Kurz', 'user', 'Nebenstandort')], total: 4, page: 1, pageSize: 20, counts: { user: 1, 'first-level': 1, admin: 2 }, missingOtp: [] };
      },
      'PUT /api/admin/uhd-sites/u-2': { sites: [], views: [], unassigned: 2 }, 'PUT /api/admin/users/u-4/role': { role: 'first-level', changed: true, otpSetupRequired: false },
    });
    renderRoute(`/admin/rollen${path}`, '/admin/*', <Admin />);
    return { ...api, asked };
  };
  const edit = async (name: string) => { await userEvent.click(await screen.findByRole('button', { name: `Dienststelle von ${name} ändern` })); return within(screen.getByRole('dialog')); };

  it('ordnet zu und beschränkt die Einsicht in einem Schritt', async () => {
    const { calls } = open();
    const d = await edit('Uwe Hansen');
    await userEvent.click(d.getByRole('radio', { name: 'Nur ausgewählte' }));
    await userEvent.click(d.getByRole('checkbox', { name: 'Lager Nord sehen' }));
    await userEvent.click(d.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText(/2 offene Tickets sind jetzt nicht mehr zugewiesen/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ siteIds: ['s1'], views: ['s3'] });
  });
  it('andere Dienststellen haben keine einstellbare Einsicht, das eigene Konto keine änderbare', async () => {
    open();
    // „Ändern“ steht nur bei UHD und Administration
    expect(await screen.findAllByRole('button', { name: /^Dienststelle von .* ändern$/ })).toHaveLength(3);
    const d = await edit('Petra Lang');
    expect(d.queryByRole('radio')).toBeNull();
    await userEvent.click(d.getByRole('checkbox', { name: 'Nebenstandort' }));
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled(); // Admin ohne Dienststelle
    await userEvent.click(d.getByRole('button', { name: 'Abbrechen' }));
    expect((await edit('Ich Selbst')).getByRole('radio', { name: 'Nur ausgewählte' })).toBeDisabled();
  });
  it('Rolle vergeben: Dienststelle und Einsicht gehen mit', async () => {
    const { calls } = open();
    await userEvent.click(within(await screen.findByRole('group', { name: 'Rolle für Nina Kurz' })).getByRole('button', { name: 'UHD' }));
    const d = within(screen.getByRole('dialog'));
    // bisherige Dienststelle ist vorausgewählt, ohne geht es nicht weiter
    expect(d.getByRole('checkbox', { name: 'Nebenstandort' })).toBeChecked();
    await userEvent.click(d.getByRole('checkbox', { name: 'Nebenstandort' }));
    expect(d.getByRole('button', { name: 'Bestätigen' })).toBeDisabled();
    await userEvent.click(d.getByRole('checkbox', { name: 'Hauptstandort' }));
    await userEvent.click(d.getByRole('radio', { name: 'Nur ausgewählte' }));
    await userEvent.type(d.getByRole('textbox'), 'SR-1234');
    await userEvent.click(d.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ role: 'first-level', reason: 'SR-1234', siteIds: ['s1'], views: [] }));
  });
  it('filtert nach Dienststelle und übernimmt die Suche aus der Adresse', async () => {
    const { asked } = open(true, '?q=u-3');
    await userEvent.selectOptions(await screen.findByLabelText('Dienststelle'), 'none');
    await waitFor(() => expect(asked.at(-1)?.get('site')).toBe('none'));
    expect(asked.every((q) => q.get('q') === 'u-3')).toBe(true);
  });
  it('ohne Benutzerverwaltung lassen sich Konten trotzdem zuordnen', async () => {
    open(false);
    expect((await edit('Uwe Hansen')).getByRole('checkbox', { name: 'Hauptstandort' })).toBeChecked();
  });
});

describe('Administration einer Dienststelle', () => {
  const sla = [{ priority: 'high', name: 'Hoch', response_minutes: 60, resolution_minutes: 480, business_hours_only: true }];
  const hours = { site: neben, phone: '4711', days: [], note: '', summary: '', openNow: false, holidays: true, closures: [], upcoming: [], closedToday: null };

  it('sieht nur die eigenen Admin-Seiten und speichert für die eigene Dienststelle', async () => {
    auth.me = siteAdmin;
    let asked: string | null = null;
    const { calls } = mockApi({
      'GET /api/admin/sla': ({ url }: { url: URL }) => { asked = url.searchParams.get('siteId'); return sla; },
      'GET /api/admin/service-hours': hours, 'PUT /api/admin/service-hours': hours,
    });
    renderRoute('/admin/sla', '/admin/*', <Admin />);
    const nav = await screen.findByRole('navigation', { name: 'Admin-Bereiche' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Mitteilungen', 'SLA & Servicezeiten', 'Lösungen & Vorlagen']);
    const phone = await screen.findByLabelText('Telefon des Service Desks');
    expect(phone).toHaveValue('4711');
    expect(asked).toBe('s2');
    await userEvent.clear(phone);
    await userEvent.type(phone, '0815');
    await userEvent.click(within(screen.getByRole('region', { name: 'Servicezeiten' })).getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Servicezeiten gespeichert')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ siteId: 's2', phone: '0815' });
    expect(calls.some((c) => c.path === '/api/admin/sites')).toBe(false);
  });

  it('andere Admin-Seiten führen zurück; Gemeinsames lässt sich nicht ändern', async () => {
    auth.me = siteAdmin;
    const sol = { category_id: null, body: 'Text', active: true, self_service: false, keywords: '' };
    mockApi({ 'GET /api/admin/announcement': { announcement: null, active: false }, 'GET /api/catalog': { categories: [] },
      'GET /api/admin/solutions': [{ ...sol, id: 'a', title: 'Gemeinsam', site_id: null }, { ...sol, id: 'b', title: 'Eigene', site_id: 's2' }], 'GET /api/admin/reply-templates': { items: [] } });
    const { unmount } = renderRoute('/admin/audit', '/admin/*', <Admin />);
    expect(await screen.findByRole('heading', { name: 'Hinweisbanner' })).toBeInTheDocument();
    unmount();
    renderRoute('/admin/loesungen', '/admin/*', <Admin />);
    expect(await screen.findByRole('button', { name: 'Eigene bearbeiten' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gemeinsam bearbeiten' })).toBeNull();
  });
});

describe('Eigene Dienststelle', () => {
  it('wird vor der Nutzung einmal ausgewählt', async () => {
    const { calls } = mockApi({ 'PUT /api/me/site': { homeSite: neben } });
    const chosen = vi.fn();
    render(<SnackbarProvider><HomeSiteGate sites={[haupt, neben]} onChosen={chosen} /></SnackbarProvider>);
    expect(screen.getByRole('button', { name: 'Übernehmen' })).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: 'Nebenstandort' }));
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(chosen).toHaveBeenCalledWith(neben));
    expect(calls).toEqual([{ method: 'PUT', path: '/api/me/site', body: { siteId: 's2' } }]);
  });
});

describe('Dienststelle im Antrag', () => {
  const item = { id: 'maus', category_id: 'hw', category_name: 'Hardware', name: 'Maus', description: '', requires_approval: false, allow_group: false, popular: false, default_priority: 'medium', form_schema: { fields: [] } };
  const renderForm = () => renderRoute('/anfrage/maus', '/anfrage/:itemId', <RequestForm />);
  const send = () => userEvent.click(screen.getByRole('button', { name: /Anfrage absenden/ }));

  it('ist bei mehreren Dienststellen Pflicht und wird mitgesendet', async () => {
    const { calls } = mockApi({ 'GET /api/catalog/items/maus': item, 'GET /api/sites': both, 'POST /api/tickets': { id: 't1', number: 'SR-1', visible: true } });
    renderForm();
    const site = await screen.findByLabelText(/Dienststelle/);
    await send();
    expect(site).toHaveAccessibleDescription('Bitte die Dienststelle wählen');
    expect(site).toHaveFocus();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await userEvent.selectOptions(site, 's2');
    await send();
    expect(await screen.findByTestId('location')).toHaveTextContent('/tickets/t1');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ siteId: 's2' });
  });

  it('die eigene Dienststelle ist vorausgewählt und änderbar', async () => {
    auth.me = { ...multi, homeSite: neben };
    const { calls } = mockApi({ 'GET /api/catalog/items/maus': item, 'GET /api/sites': both, 'POST /api/tickets': { id: 't1', number: 'SR-1', visible: true } });
    renderForm();
    const site = await screen.findByLabelText(/Dienststelle/);
    await waitFor(() => expect(site).toHaveValue('s2'));
    await userEvent.selectOptions(site, 's1');
    await send();
    expect(await screen.findByTestId('location')).toHaveTextContent('/tickets/t1');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ siteId: 's1' });
  });

  it('entfällt bei nur einer Dienststelle', async () => {
    mockApi({ 'GET /api/catalog/items/maus': item });
    renderForm();
    await screen.findByRole('heading', { level: 1, name: 'Maus' });
    expect(screen.queryByLabelText(/Dienststelle/)).toBeNull();
  });

  it('im Auftrag für eine fremde Dienststelle geht es zurück zur Queue statt ins gesperrte Ticket', async () => {
    auth.me = uhd;
    mockApi({
      'GET /api/catalog/items/maus': item, 'GET /api/sites': both, 'POST /api/tickets': { id: 't1', number: 'SR-1', visible: false },
      'GET /api/support/people': { items: [{ sub: 'p1', name: 'Petra Pohl', username: '61234569', email: null, home_site_id: 's2' }] },
    });
    renderForm();
    await userEvent.click(await screen.findByRole('button', { name: /Für eine andere Person/ }));
    await userEvent.type(screen.getByLabelText(/Name, Personalnummer/), 'Petra');
    await userEvent.click(await screen.findByRole('button', { name: /Petra Pohl/ }));
    // vorausgewählt ist die Dienststelle der anfragenden Person
    expect(screen.getByLabelText(/Dienststelle/)).toHaveValue('s2');
    await send();
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/support$/);
    expect(screen.getByText(/liegt jetzt beim UHD Nebenstandort/)).toBeInTheDocument();
  });

  it('ohne das Recht gibt es keine Auswahl „für andere“', async () => {
    auth.me = { ...uhd, rights: rights('write', { onbehalf: 'none' }) };
    mockApi({ 'GET /api/catalog/items/maus': item });
    renderForm();
    await screen.findByRole('heading', { level: 1, name: 'Maus' });
    expect(screen.queryByRole('button', { name: /Für eine andere Person/ })).toBeNull();
  });
});

const ticket = {
  id: 't1', number: 'SR-1', title: 'Maus defekt', status: 'new', status_label: 'Neu', status_color: 'primary', is_final: false, priority: 'medium',
  category_id: 'hw', category_name: 'Hardware', item_name: 'Maus', catalog_item_id: null, requester_sub: 'u-1', requester_name: 'Anna Müller', assignee_sub: null, assignee_name: null,
  response_due_at: null, due_at: null, created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z', resolved_at: null, closed_at: null, version: 3, overdue: false,
  beneficiary_mode: 'self', beneficiary_count: 0, description: '', form_data: {}, form_schema: null, first_response_at: null, anonymized: false, site_id: 's1', site_name: 'Hauptstandort',
};

describe('Ticket im Support', () => {
  const detail = (support: unknown, over = {}) => ({ ticket: { ...ticket, ...over }, viewer: 'support', beneficiaries: [], comments: [], events: [], allowedTransitions: [], approval: null, canComment: true, canInternalComment: !!support, support });
  const agents = [
    { sub: 'a1', display_name: 'Admin Ada', email: null, site_ids: null },
    { sub: 'a2', display_name: 'Haupt Hugo', email: null, site_ids: ['s1'] },
    { sub: 'a3', display_name: 'Neben Nele', email: null, site_ids: ['s2'] },
  ];
  const open = (support: unknown, routes = {}) => {
    const api = mockApi({ 'GET /api/tickets/t1': detail(support), 'GET /api/sites': both, 'GET /api/support/agents': agents, ...routes });
    renderRoute('/support/tickets/t1', '/support/tickets/:id', <TicketDetail supportView />);
    return api;
  };

  it('Weitergabe an eine fremde Dienststelle führt zurück zur Queue', async () => {
    auth.me = uhd;
    const { calls } = open({ stock: 'none', transfer: 'write' }, { 'POST /api/support/tickets/t1/site': { version: 4, visible: false } });
    await userEvent.click(await screen.findByRole('button', { name: 'Weitergeben' }));
    const dialog = screen.getByRole('dialog', { name: 'An andere Dienststelle weitergeben' });
    expect(within(dialog).getByLabelText('Neue Dienststelle')).toHaveValue('s2');
    expect(within(dialog).getByText(/Sie verlieren den Zugriff/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Weitergeben' }));
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/support$/);
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ siteId: 's2', version: 3 });
  });

  it('bietet zur Zuweisung nur Personen mit Zugriff an und keine Weitergabe ohne Recht', async () => {
    auth.me = uhd;
    open({ stock: 'none', transfer: 'none' });
    const assignee = await screen.findByLabelText('Zugewiesen an');
    await waitFor(() => expect(within(assignee).getAllByRole('option').map((o) => o.textContent)).toEqual(['– nicht zugewiesen –', 'Admin Ada', 'Haupt Hugo']));
    expect(screen.queryByRole('button', { name: 'Weitergeben' })).toBeNull();
  });

  it('eigenes Ticket an einer fremden Dienststelle: keine Bearbeitung', async () => {
    auth.me = uhd;
    open(null, { 'GET /api/tickets/t1': detail(null, { requester_sub: 'u-9', site_id: 's2', site_name: 'Nebenstandort' }) });
    await screen.findByRole('heading', { level: 1, name: 'Maus defekt' });
    expect(screen.queryByLabelText('Zugewiesen an')).toBeNull();
    expect(screen.getByText('Nebenstandort')).toBeInTheDocument();
  });

  it('Queue: Administration filtert nach Dienststelle, UHD ohne Dienststelle bekommt einen Hinweis', async () => {
    const list = { items: [ticket], total: 1, page: 1, pageSize: 20 };
    auth.me = admin;
    let asked: string | null = null;
    mockApi({ 'GET /api/admin/sites': both, 'GET /api/support/tickets': ({ url }: { url: URL }) => { asked = url.searchParams.get('site'); return list; } });
    const { unmount } = renderRoute('/support', '/support', <SupportQueue />);
    await userEvent.selectOptions(await screen.findByLabelText('Dienststelle'), 's2');
    await waitFor(() => expect(asked).toBe('s2'));
    unmount();
    auth.me = { ...uhd, sites: [], rights: rights('none') };
    mockApi({ 'GET /api/support/tickets': list });
    renderRoute('/support', '/support', <SupportQueue />);
    expect(await screen.findByText(/gehört noch zu keiner Dienststelle/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Dienststelle')).toBeNull();
  });

  it('Queue: UHD mit Einsicht in alle Dienststellen startet in der eigenen', async () => {
    auth.me = { ...uhd, seesAllSites: true };
    const asked: (string | null)[] = [];
    mockApi({ 'GET /api/sites': both, 'GET /api/support/tickets': ({ url }: { url: URL }) => { asked.push(url.searchParams.get('site')); return { items: [], total: 0, page: 1, pageSize: 20 }; } });
    renderRoute('/support', '/support', <SupportQueue />);
    const select = await screen.findByLabelText('Dienststelle');
    expect(select).toHaveValue('s1');
    await userEvent.selectOptions(select, 'all');
    await waitFor(() => expect(asked.at(-1)).toBeNull());
    expect(asked[0]).toBe('s1');
  });

  it('Konten: mit „Ansehen“ kein Zurücksetzen, Abteilungsleitungen ausgeblendet', async () => {
    auth.me = { ...uhd, rights: rights('none', { accounts: 'read' }) };
    const { calls } = mockApi({ 'GET /api/support/users': { items: [{ id: 'x', username: '61234560', name: 'Max Test', email: null, enabled: true, role: 'user' }], total: 1, page: 1, pageSize: 20 } });
    renderRoute('/konten', '/konten', <SupportUsers />);
    expect(await screen.findByRole('button', { name: /Passwort/ })).toBeDisabled();
    expect(calls.some((c) => c.path === '/api/support/approvers')).toBe(false);
  });
});

describe('Ohne Dienststellen (multiSite aus)', () => {
  const single: Me = { ...admin, multiSite: false, homeSite: haupt, homeChoices: [haupt] };
  const wrong = () => expect(document.body.textContent).not.toMatch(/Dienststelle|standort/i);

  it('Administration: Rechte des UHD statt Dienststellen, Rolle vergeben ohne Zuordnung', async () => {
    auth.me = single;
    const { calls } = mockApi({
      'GET /api/admin/sites': { items: [row(haupt)], accounts: [], linksForUsers: 'read', openWithoutSite: 0, werkbankUrl: null, leftovers: { tickets: 0, content: 0, accounts: [] } },
      'PUT /api/admin/sites/s1/rights': rights('write'),
    });
    renderRoute('/admin/dienststellen', '/admin/*', <Admin />);
    await userEvent.selectOptions(await screen.findByLabelText('Support-Statistik'), 'none');
    expect(screen.getAllByRole('link', { name: 'Rechte des UHD' })).not.toHaveLength(0);
    expect(screen.queryByLabelText('Ticket weitergeben')).toBeNull();
    wrong();
    await userEvent.click(screen.getByRole('button', { name: 'Rechte speichern' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.path).toBe('/api/admin/sites/s1/rights'));
  });

  it('Benutzer & Rollen: Rolle ändern fragt nicht nach einer Dienststelle', async () => {
    auth.me = single;
    const user = { id: 'u-5', username: '6', name: 'Bert Blau', email: null, enabled: true, role: 'user', homeSite: null, createdAt: null, lastLoginAt: null, otp: true, otpPending: false };
    const { calls } = mockApi({
      'GET /api/admin/users/status': { enabled: true }, 'GET /api/admin/sites': { items: [row(haupt)], accounts: [] },
      'GET /api/admin/users': { items: [user], total: 1, page: 1, pageSize: 20, counts: {} }, 'PUT /api/admin/users/u-5/role': {},
    });
    renderRoute('/admin/rollen', '/admin/*', <Admin />);
    await userEvent.click(within(await screen.findByRole('group', { name: 'Rolle für Bert Blau' })).getByRole('button', { name: 'UHD' }));
    wrong();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ role: 'first-level', reason: '' }));
  });

  it('nennt der Administration, was noch an anderen Dienststellen hängt', async () => {
    auth.me = single;
    mockApi({
      'GET /api/admin/system': { counts: {}, version: '1', node: '22', database: '17', uptimeSeconds: 1, migrations: [], retention: {} },
      'GET /api/admin/sites': { items: [row(haupt)], accounts: [], leftovers: { tickets: 2, content: 1, accounts: ['Nele Nord'] } },
    });
    renderRoute('/admin', '/admin/*', <Admin />);
    expect(await screen.findByText(/Nele Nord: sieht weiterhin nur/)).toBeInTheDocument();
  });

  it('Queue ohne Auswahl und ohne Standort am Ticket', async () => {
    auth.me = { ...single, roles: ['user', 'first-level'] };
    mockApi({ 'GET /api/support/tickets': { items: [ticket], total: 1, page: 1, pageSize: 20 } });
    renderRoute('/support?site=s2', '/support', <SupportQueue />);
    await screen.findByText('Maus defekt');
    wrong();
  });
});
