import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SupportUsers from '../src/pages/SupportUsers';
import { mockApi, renderRoute } from './helpers';
import { auth, rights, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => (await import('./mocks')).authMock);

const admin = { ...testUser, sub: 'adm-1', username: '91234567', name: 'Ada Admin', roles: ['user', 'first-level', 'admin'], rights: rights('write') } as typeof testUser;
const rows = [
  { id: 'adm-1', username: '91234567', name: 'Ada Admin', email: 'ada@firma.de', enabled: true, role: 'admin' },
  { id: 'u-2', username: '61000002', name: 'Bert Nutzer', email: 'bert@firma.de', enabled: true, role: 'user' },
];
const routes = (extra: Record<string, unknown> = {}) => ({
  'GET /api/support/users': { items: rows, total: rows.length, page: 1, pageSize: 20 },
  'GET /api/support/approvers': { items: [], counts: {} },
  ...extra,
});
const renderPage = () => renderRoute('/konten', '/konten', <SupportUsers />);

describe('Konten löschen', () => {
  afterEach(() => { auth.me = testUser; });

  it('Admin löscht ein Konto nach Begründung und Namenseingabe', async () => {
    auth.me = admin;
    const { calls } = mockApi(routes({ 'POST /api/admin/users/u-2/delete': { deleted: true, openTickets: 0 } }));
    renderPage();
    expect(await screen.findByRole('button', { name: 'Ada Admin löschen' })).toBeDisabled(); // eigenes Konto
    await userEvent.click(screen.getByRole('button', { name: 'Bert Nutzer löschen' }));
    const dialog = screen.getByRole('dialog', { name: 'Konto löschen' });
    const go = within(dialog).getByRole('button', { name: 'Endgültig löschen' });
    expect(go).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Begründung/), 'SR-001234');
    await userEvent.type(within(dialog).getByLabelText(/Benutzernamen/), '61000002');
    expect(go).toBeEnabled();
    await userEvent.click(go);
    expect(await screen.findByText('Konto 61000002 gelöscht')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST', path: '/api/admin/users/u-2/delete', body: { reason: 'SR-001234', confirmUsername: '61000002' },
    });
  });

  it('Fehler der Benutzerverwaltung erscheint im Dialog', async () => {
    auth.me = admin;
    mockApi(routes({ 'POST /api/admin/users/u-2/delete': { status: 502, body: { error: 'idp_forbidden', message: 'Der Benutzerverwaltung fehlen Rechte in Keycloak' } } }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bert Nutzer löschen' }));
    const dialog = screen.getByRole('dialog', { name: 'Konto löschen' });
    await userEvent.type(within(dialog).getByLabelText(/Begründung/), 'SR-001234');
    await userEvent.type(within(dialog).getByLabelText(/Benutzernamen/), '61000002');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Endgültig löschen' }));
    expect(await within(dialog).findByText(/fehlen Rechte in Keycloak/)).toBeInTheDocument();
  });

  it('UHD sieht keinen Löschen-Knopf', async () => {
    auth.me = { ...testUser, roles: ['user', 'first-level'], rights: rights('write') };
    mockApi(routes());
    renderPage();
    expect(await screen.findByText('Bert Nutzer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /löschen$/ })).toBeNull();
  });
});
