import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Links from '../src/pages/Links';
import { mockApi, renderRoute } from './helpers';
import { auth, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => (await import('./mocks')).authMock);

const categories = [{ id: 'c1', parent_id: null, name: 'Personal', color: '' }, { id: 'c2', parent_id: 'c1', name: 'Reisen', color: '' }];
const links = [
  { id: 'l1', category_id: 'c2', title: 'Reisekosten', url: 'https://reisen.example.local/start', note: '', icon: 'plane', site_id: null, site_name: null, can_edit: true },
  { id: 'l2', category_id: null, title: 'Intranet', url: 'https://intranet.example.local', note: '', icon: '', site_id: null, site_name: null, can_edit: true },
];
const renderPage = () => renderRoute('/links', '/links', <Links />);

describe('Links', () => {
  it('Mitarbeitende sehen die Links nach Kategorien, aber keine Bearbeitung', async () => {
    mockApi({ 'GET /api/links': { canEdit: false, editSites: [], links: links.map((l) => ({ ...l, can_edit: false })), categories } });
    renderPage();
    const group = await screen.findByRole('group', { name: 'Personal / Reisen' });
    const a = within(group).getByRole('link', { name: /Reisekosten/ });
    expect(a).toHaveAttribute('href', 'https://reisen.example.local/start');
    expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(screen.getByRole('region', { name: 'Ohne Kategorie' })).getByRole('link', { name: /Intranet/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hinzufügen|bearbeiten|Kategorien/i })).not.toBeInTheDocument();
  });

  it('mit Bearbeitungsrecht: Link anlegen', async () => {
    const { calls } = mockApi({ 'GET /api/links': { canEdit: true, editSites: null, links: [], categories }, 'POST /api/links': { id: 'n1' } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Link hinzufügen' }));
    const dialog = screen.getByRole('dialog', { name: 'Link hinzufügen' });
    await userEvent.type(within(dialog).getByLabelText(/Titel/), 'Kantine');
    expect(within(dialog).getByRole('button', { name: 'Speichern' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Adresse/), 'kantine.example.local');
    await userEvent.selectOptions(within(dialog).getByLabelText('Kategorie'), 'c1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Link hinzugefügt')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ title: 'Kantine', url: 'https://kantine.example.local', category_id: 'c1', note: '', icon: '', siteId: null });
  });

  it('Löschen erst nach Rückfrage', async () => {
    const { calls } = mockApi({ 'GET /api/links': { canEdit: true, editSites: null, links, categories }, 'POST /api/links/l2/delete': { ok: true } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Link bearbeiten: Intranet' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Link bearbeiten' })).getByRole('button', { name: 'Löschen' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Link löschen?' })).getByRole('button', { name: 'Endgültig löschen' }));
    expect(await screen.findByText('Link gelöscht')).toBeInTheDocument();
  });

  it('Bearbeitung nur für die eigene Dienststelle: gemeinsame Links und Kategorien bleiben gesperrt', async () => {
    auth.me = { ...testUser, viewSites: [{ id: 's2', name: 'Nebenstandort' }] };
    const own = { ...links[1]!, id: 'l3', title: 'Kantine Nord', site_id: 's2', site_name: 'Nebenstandort' };
    const { calls } = mockApi({
      'GET /api/links': { canEdit: true, editSites: ['s2'], links: [...links.map((l) => ({ ...l, can_edit: false })), own], categories }, 'POST /api/links': { id: 'n1' },
    });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Link bearbeiten: Kantine Nord' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Link bearbeiten: Intranet' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Kategorie/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Link hinzufügen' }));
    const dialog = screen.getByRole('dialog', { name: 'Link hinzufügen' });
    expect(within(dialog).queryByRole('option', { name: 'Alle Dienststellen' })).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/Titel/), 'Neu');
    await userEvent.type(within(dialog).getByLabelText(/Adresse/), 'neu.example.local');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Link hinzugefügt')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ siteId: 's2' });
    auth.me = testUser;
  });
});
