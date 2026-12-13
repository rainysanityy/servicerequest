import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Category } from '../src/api/types';
import Catalog from '../src/pages/Catalog';
import { mockApi, renderRoute } from './helpers';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);

const categories: Category[] = [
  {
    id: 'hardware', name: 'Hardware', description: 'Geräte und Zubehör', icon: 'devices',
    items: [
      { id: 'monitor', category_id: 'hardware', name: 'Monitor', description: 'Zusätzlicher Bildschirm', requires_approval: true, allow_group: false, popular: true },
      { id: 'headset', category_id: 'hardware', name: 'Headset', description: 'Für Telefonate', requires_approval: false, allow_group: false, popular: false },
    ],
  },
  {
    id: 'software', name: 'Software', description: 'Programme und Lizenzen', icon: 'apps',
    items: [
      { id: 'lizenz', category_id: 'software', name: 'Softwarelizenz', description: 'Neue Lizenz beantragen', requires_approval: true, allow_group: true, popular: false },
    ],
  },
];

const renderCatalog = (path = '/katalog') => renderRoute(path, '/katalog/:categoryId?', <Catalog />);

describe('Service-Katalog', () => {
  it('zeigt alle Kategorien mit ihren Einträgen und verlinkt auf das Formular', async () => {
    const { calls, fetchMock } = mockApi({ 'GET /api/catalog': { categories } });
    renderCatalog();

    expect(await screen.findByRole('heading', { level: 2, name: /Hardware/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Service-Katalog' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Software/ })).toBeInTheDocument();

    const monitor = screen.getByRole('link', { name: /Monitor/ });
    expect(monitor).toHaveAttribute('href', '/anfrage/monitor');
    expect(within(monitor).getByText('Häufig gebraucht')).toBeInTheDocument();
    expect(within(monitor).getByText('Freigabe nötig')).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /Headset/ })).queryByText('Freigabe nötig')).toBeNull();

    // Genau ein Aufruf, mit Bearer-Token aus Keycloak
    expect(calls).toEqual([{ method: 'GET', path: '/api/catalog', body: undefined }]);
    expect(fetchMock.mock.calls[0]![1]!.headers).toMatchObject({ Authorization: 'Bearer test-token' });
  });

  it('filtert über die Suche nach Name, Beschreibung und Kategorie', async () => {
    mockApi({ 'GET /api/catalog': { categories } });
    const user = userEvent.setup();
    renderCatalog();
    await screen.findByRole('link', { name: /Monitor/ });

    await user.type(screen.getByLabelText('Katalog durchsuchen'), 'lizenz');
    expect(screen.getByRole('link', { name: /Softwarelizenz/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Monitor/ })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: /Hardware/ })).toBeNull();

    await user.clear(screen.getByLabelText('Katalog durchsuchen'));
    await user.type(screen.getByLabelText('Katalog durchsuchen'), 'hardware');
    expect(screen.getByRole('link', { name: /Monitor/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Headset/ })).toBeInTheDocument();
  });

  it('zeigt einen Hinweis auf die allgemeine Anfrage, wenn nichts passt', async () => {
    mockApi({ 'GET /api/catalog': { categories } });
    const user = userEvent.setup();
    renderCatalog();
    await screen.findByRole('link', { name: /Monitor/ });

    await user.type(screen.getByLabelText('Katalog durchsuchen'), 'Kaffeemaschine');
    expect(screen.getByText('Keine passenden Einträge')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'allgemeine IT-Anfrage' })).toHaveAttribute('href', '/katalog/general');
  });

  it('zeigt bei gewählter Kategorie nur deren Einträge', async () => {
    mockApi({ 'GET /api/catalog': { categories } });
    renderCatalog('/katalog/software');

    expect(await screen.findByRole('heading', { level: 1, name: 'Software' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Softwarelizenz/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Monitor/ })).toBeNull();
    const chips = within(screen.getByRole('navigation', { name: 'Kategorie filtern' }));
    expect(chips.getByRole('link', { name: /Software/ })).toHaveAttribute('aria-pressed', 'true');
    expect(chips.getByRole('link', { name: 'Alle' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('zeigt Fehler der API an', async () => {
    mockApi({ 'GET /api/catalog': { status: 503, body: { message: 'Katalog nicht verfügbar' } } });
    renderCatalog();
    expect(await screen.findByRole('alert')).toHaveTextContent('Katalog nicht verfügbar');
  });
});
