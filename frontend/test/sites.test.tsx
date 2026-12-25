import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../src/api/types';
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
const uhd: Me = { ...testUser, sub: 'u-9', name: 'Uwe Hansen', roles: ['user', 'first-level'], links: 'write', sites: [haupt], rights: rights('write') };
const admin: Me = { ...uhd, roles: ['user', 'first-level', 'admin'], sites: [] };
const row = (s: typeof haupt, over = {}) => ({ ...s, active: true, tickets: 0, open_tickets: 0, rights: rights('write'), ...over });

beforeEach(() => { auth.me = testUser; });

describe('Administration → Standorte & UHD-Rechte', () => {
  const info = { items: [row(haupt, { tickets: 4, open_tickets: 3 }), row(neben)], accounts: [{ sub: 'u-9', name: 'Uwe Hansen', username: '61234568', siteIds: ['s1'] }], linksForUsers: 'read', openWithoutSite: 0 };
  const open = (routes = {}) => {
    auth.me = admin;
    const api = mockApi({ 'GET /api/admin/sites': info, ...routes });
    renderRoute('/admin/standorte', '/admin/standorte', <SitesAdmin />);
    return api;
  };

  it('legt einen Standort an und warnt, solange ihm ein UHD fehlt', async () => {
    const { calls } = open({ 'POST /api/admin/sites': { id: 's3' } });
    expect(await screen.findByText(/Ohne UHD: Nebenstandort/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Standort hinzufügen' }));
    const dialog = screen.getByRole('dialog', { name: 'Standort hinzufügen' });
    expect(within(dialog).getByRole('button', { name: 'Anlegen' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Lager Nord');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    expect(await screen.findByText('Standort „Lager Nord“ angelegt')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({ path: '/api/admin/sites', body: { name: 'Lager Nord' } });
  });

  it('speichert nur die Rolle des geänderten Standorts', async () => {
    const { calls } = open({ 'PUT /api/admin/sites/s2/rights': {} });
    const save = await screen.findByRole('button', { name: 'Rechte speichern' });
    expect(save).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Support-Statistik: UHD Nebenstandort'), 'none');
    await userEvent.click(save);
    expect(await screen.findByText('Rechte gespeichert')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([{ method: 'PUT', path: '/api/admin/sites/s2/rights', body: rights('write', { stats: 'none' }) }]);
  });

  it('ordnet Konten zu; Standort mit Tickets ist nicht löschbar', async () => {
    const { calls } = open({ 'PUT /api/admin/uhd-sites/u-9': { sites: [], unassigned: 2 } });
    const group = await screen.findByRole('group', { name: 'Standorte von Uwe Hansen' });
    expect(within(group).getByRole('button', { name: 'Hauptstandort' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(group).getByRole('button', { name: 'Nebenstandort' }));
    expect(await screen.findByText(/2 offene Tickets sind jetzt nicht mehr zugewiesen/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ siteIds: ['s1', 's2'] });
    expect(screen.getByRole('button', { name: 'Hauptstandort löschen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Nebenstandort löschen' })).toBeEnabled();
  });
});

describe('Standort im Antrag', () => {
  const item = { id: 'maus', category_id: 'hw', category_name: 'Hardware', name: 'Maus', description: '', requires_approval: false, allow_group: false, popular: false, default_priority: 'medium', form_schema: { fields: [] } };
  const renderForm = () => renderRoute('/anfrage/maus', '/anfrage/:itemId', <RequestForm />);
  const send = () => userEvent.click(screen.getByRole('button', { name: /Anfrage absenden/ }));

  it('ist bei mehreren Standorten Pflicht und wird mitgesendet', async () => {
    const { calls } = mockApi({ 'GET /api/catalog/items/maus': item, 'GET /api/sites': both, 'POST /api/tickets': { id: 't1', number: 'SR-1', visible: true } });
    renderForm();
    const site = await screen.findByLabelText(/Standort/);
    await send();
    expect(site).toHaveAccessibleDescription('Bitte den Standort wählen');
    expect(site).toHaveFocus();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await userEvent.selectOptions(site, 's2');
    await send();
    expect(await screen.findByTestId('location')).toHaveTextContent('/tickets/t1');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ siteId: 's2' });
  });

  it('entfällt bei nur einem Standort', async () => {
    mockApi({ 'GET /api/catalog/items/maus': item });
    renderForm();
    await screen.findByRole('heading', { level: 1, name: 'Maus' });
    expect(screen.queryByLabelText(/Standort/)).toBeNull();
  });

  it('im Auftrag für einen fremden Standort geht es zurück zur Queue statt ins gesperrte Ticket', async () => {
    auth.me = uhd;
    mockApi({
      'GET /api/catalog/items/maus': item, 'GET /api/sites': both, 'POST /api/tickets': { id: 't1', number: 'SR-1', visible: false },
      'GET /api/support/people': { items: [{ sub: 'p1', name: 'Petra Pohl', username: '61234569', email: null }] },
    });
    renderForm();
    await userEvent.click(await screen.findByRole('button', { name: /Für eine andere Person/ }));
    await userEvent.type(screen.getByLabelText(/Name, Personalnummer/), 'Petra');
    await userEvent.click(await screen.findByRole('button', { name: /Petra Pohl/ }));
    await userEvent.selectOptions(screen.getByLabelText(/Standort/), 's2');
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

describe('Ticket im Support', () => {
  const ticket = {
    id: 't1', number: 'SR-1', title: 'Maus defekt', status: 'new', status_label: 'Neu', status_color: 'primary', is_final: false, priority: 'medium',
    category_id: 'hw', category_name: 'Hardware', item_name: 'Maus', catalog_item_id: null, requester_sub: 'u-1', requester_name: 'Anna Müller', assignee_sub: null, assignee_name: null,
    response_due_at: null, due_at: null, created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z', resolved_at: null, closed_at: null, version: 3, overdue: false,
    beneficiary_mode: 'self', beneficiary_count: 0, description: '', form_data: {}, form_schema: null, first_response_at: null, anonymized: false, site_id: 's1', site_name: 'Hauptstandort',
  };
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

  it('Weitergabe an einen fremden Standort führt zurück zur Queue', async () => {
    auth.me = uhd;
    const { calls } = open({ stock: 'none', transfer: 'write' }, { 'POST /api/support/tickets/t1/site': { version: 4, visible: false } });
    await userEvent.click(await screen.findByRole('button', { name: 'Weitergeben' }));
    const dialog = screen.getByRole('dialog', { name: 'An anderen Standort weitergeben' });
    expect(within(dialog).getByLabelText('Neuer Standort')).toHaveValue('s2');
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

  it('eigenes Ticket an einem fremden Standort: keine Bearbeitung', async () => {
    auth.me = uhd;
    open(null, { 'GET /api/tickets/t1': detail(null, { requester_sub: 'u-9', site_id: 's2', site_name: 'Nebenstandort' }) });
    await screen.findByRole('heading', { level: 1, name: 'Maus defekt' });
    expect(screen.queryByLabelText('Zugewiesen an')).toBeNull();
    expect(screen.getByText('Nebenstandort')).toBeInTheDocument();
  });

  it('Queue: Administration filtert nach Standort, UHD ohne Standort bekommt einen Hinweis', async () => {
    const list = { items: [ticket], total: 1, page: 1, pageSize: 20 };
    auth.me = admin;
    let asked: string | null = null;
    mockApi({ 'GET /api/admin/sites': both, 'GET /api/support/tickets': ({ url }: { url: URL }) => { asked = url.searchParams.get('site'); return list; } });
    const { unmount } = renderRoute('/support', '/support', <SupportQueue />);
    await userEvent.selectOptions(await screen.findByLabelText('Standort'), 's2');
    await waitFor(() => expect(asked).toBe('s2'));
    unmount();
    auth.me = { ...uhd, sites: [], rights: rights('none') };
    mockApi({ 'GET /api/support/tickets': list });
    renderRoute('/support', '/support', <SupportQueue />);
    expect(await screen.findByText(/gehört noch zu keinem Standort/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Standort')).toBeNull();
  });

  it('Konten: mit „Ansehen“ kein Zurücksetzen, Abteilungsleitungen ausgeblendet', async () => {
    auth.me = { ...uhd, rights: rights('none', { accounts: 'read' }) };
    const { calls } = mockApi({ 'GET /api/support/users': { items: [{ id: 'x', username: '61234560', name: 'Max Test', email: null, enabled: true, role: 'user' }], total: 1, page: 1, pageSize: 20 } });
    renderRoute('/konten', '/konten', <SupportUsers />);
    expect(await screen.findByRole('button', { name: /Passwort/ })).toBeDisabled();
    expect(calls.some((c) => c.path === '/api/support/approvers')).toBe(false);
  });
});
