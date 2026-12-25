import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Links from '../src/pages/Links';
import { LinksAccessAdmin } from '../src/pages/AdminLinks';
import { mockApi, renderRoute } from './helpers';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => (await import('./mocks')).authMock);

const categories = [{ id: 'c1', parent_id: null, name: 'Personal', color: '' }, { id: 'c2', parent_id: 'c1', name: 'Reisen', color: '' }];
const links = [
  { id: 'l1', category_id: 'c2', title: 'Reisekosten', url: 'https://reisen.example.local/start', note: '', icon: 'plane' },
  { id: 'l2', category_id: null, title: 'Intranet', url: 'https://intranet.example.local', note: '', icon: '' },
];
const renderPage = () => renderRoute('/links', '/links', <Links />);

describe('Links', () => {
  it('Mitarbeitende sehen die Links nach Kategorien, aber keine Bearbeitung', async () => {
    mockApi({ 'GET /api/links': { canEdit: false, links, categories } });
    renderPage();
    const group = await screen.findByRole('group', { name: 'Personal / Reisen' });
    const a = within(group).getByRole('link', { name: /Reisekosten/ });
    expect(a).toHaveAttribute('href', 'https://reisen.example.local/start');
    expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(screen.getByRole('region', { name: 'Ohne Kategorie' })).getByRole('link', { name: /Intranet/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hinzufügen|bearbeiten|Kategorien/i })).not.toBeInTheDocument();
  });

  it('mit Bearbeitungsrecht: Link anlegen', async () => {
    const { calls } = mockApi({ 'GET /api/links': { canEdit: true, links: [], categories }, 'POST /api/links': { id: 'n1' } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Link hinzufügen' }));
    const dialog = screen.getByRole('dialog', { name: 'Link hinzufügen' });
    await userEvent.type(within(dialog).getByLabelText(/Titel/), 'Kantine');
    expect(within(dialog).getByRole('button', { name: 'Speichern' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Adresse/), 'kantine.example.local');
    await userEvent.selectOptions(within(dialog).getByLabelText('Kategorie'), 'c1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Link hinzugefügt')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ title: 'Kantine', url: 'https://kantine.example.local', category_id: 'c1', note: '', icon: '' });
  });

  it('Löschen erst nach Rückfrage', async () => {
    const { calls } = mockApi({ 'GET /api/links': { canEdit: true, links, categories }, 'POST /api/links/l2/delete': { ok: true } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Link bearbeiten: Intranet' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Link bearbeiten' })).getByRole('button', { name: 'Löschen' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Link löschen?' })).getByRole('button', { name: 'Endgültig löschen' }));
    expect(await screen.findByText('Link gelöscht')).toBeInTheDocument();
  });

  it('Rechte: UHD auf Ansehen stellen', async () => {
    const { calls } = mockApi({ 'GET /api/admin/links-access': { user: 'read', 'first-level': 'write' }, 'PUT /api/admin/links-access': { user: 'read', 'first-level': 'read' } });
    renderRoute('/admin/links', '/admin/links', <LinksAccessAdmin />);
    const uhd = await screen.findByRole('group', { name: /UHD/ });
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
    await userEvent.click(within(uhd).getByRole('button', { name: 'Ansehen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Rechte gespeichert')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ user: 'read', 'first-level': 'read' });
  });
});
