import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Category } from '../src/api/types';
import { TABLER } from '../src/components/tabler-icons';
import Catalog from '../src/pages/Catalog';
import { mockApi, renderRoute } from './helpers';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);

const categories: Category[] = [
  {
    id: 'hardware', name: 'Hardware', description: 'Geräte und Zubehör', icon: 'devices',
    items: [
      { id: 'monitor', category_id: 'hardware', name: 'Monitor', description: 'Zusätzlicher Bildschirm', requires_approval: true, allow_group: false, popular: true, keywords: 'bildschirm display', icon: '' },
      { id: 'headset', category_id: 'hardware', name: 'Headset', description: 'Für Telefonate', requires_approval: false, allow_group: false, popular: false, keywords: '', icon: '' },
    ],
  },
  {
    id: 'software', name: 'Software', description: 'Programme und Lizenzen', icon: 'apps',
    items: [
      { id: 'lizenz', category_id: 'software', name: 'Softwarelizenz', description: 'Neue Lizenz beantragen', requires_approval: true, allow_group: true, popular: false, keywords: '', icon: '' },
    ],
  },
];

const renderCatalog = (path = '/katalog') => renderRoute(path, '/katalog/:categoryId?', <Catalog />);

describe('Service-Katalog', () => {
  it('zeigt jeden Antrag als Kachel und verlinkt auf das Formular', async () => {
    const { calls, fetchMock } = mockApi({ 'GET /api/catalog': { categories } });
    renderCatalog();

    const monitor = await screen.findByRole('link', { name: /Monitor/ });
    expect(screen.getByRole('heading', { level: 1, name: 'Service-Katalog' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    // Überschriften: Themengruppen statt einzelner Kategorien
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Geräte & Telefonie', 'Software & Zugänge']);
    expect(screen.queryByRole('link', { name: 'Alle Anträge anzeigen' })).toBeNull();

    expect(monitor).toHaveAttribute('href', '/anfrage/monitor');
    expect(within(monitor).getByText('Freigabe nötig')).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /Headset/ })).queryByText('Freigabe nötig')).toBeNull();

    // Genau ein Aufruf, mit Bearer-Token aus Keycloak
    expect(calls).toEqual([{ method: 'GET', path: '/api/catalog', body: undefined }]);
    expect(fetchMock.mock.calls[0]![1]!.headers).toMatchObject({ Authorization: 'Bearer test-token' });
  });

  it('fasst Kategorien zu Gruppen mit einer Farbe zusammen, eigene Kategorien stehen unter Sonstiges', async () => {
    const cat = (id: string, icon: string, itemIcon = ''): Category => ({
      id, name: `Kategorie ${id}`, description: '', icon,
      items: [{ id: `antrag-${id}`, category_id: id, name: `Antrag ${id}`, description: '', requires_approval: false, allow_group: false, popular: false, keywords: '', icon: itemIcon }],
    });
    mockApi({ 'GET /api/catalog': { categories: [cat('eigene', 'lock'), cat('access', 'key', 'vpn'), cat('hardware', 'laptop'), cat('software', 'apps'), cat('general', 'help')] } });
    renderCatalog();

    const region = async (name: string) => within(await screen.findByRole('region', { name })).getAllByRole('link');
    const access = await region('Software & Zugänge');
    expect(access.map((a) => a.getAttribute('href'))).toEqual(['/anfrage/antrag-access', '/anfrage/antrag-software']);
    for (const a of access) expect(a.querySelector('.tile-icon')).toHaveClass('cg-access');
    expect((await region('Sonstiges')).map((a) => a.getAttribute('href'))).toEqual(['/anfrage/antrag-eigene', '/anfrage/antrag-general']);
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Geräte & Telefonie', 'Software & Zugänge', 'Sonstiges']);

    // Eigenes Symbol des Antrags geht vor dem der Kategorie
    const paths = (name: string) => TABLER[name]!.map(([, attrs]) => attrs['d']);
    const drawn = (a: HTMLElement) => [...a.querySelectorAll('.tile-icon path')].map((p) => p.getAttribute('d'));
    expect(drawn(access[0]!)).toEqual(paths('vpn'));
    expect(drawn(access[1]!)).toEqual(paths('apps'));
  });

  it('filtert über die Suche nach Name, Beschreibung, Suchbegriffen und Kategorie', async () => {
    mockApi({ 'GET /api/catalog': { categories } });
    const user = userEvent.setup();
    renderCatalog();
    await screen.findByRole('link', { name: /Monitor/ });

    await user.type(screen.getByLabelText('Katalog durchsuchen'), 'lizenz');
    expect(screen.getByRole('link', { name: /Softwarelizenz/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Monitor/ })).toBeNull();

    await user.clear(screen.getByLabelText('Katalog durchsuchen'));
    await user.type(screen.getByLabelText('Katalog durchsuchen'), 'hardware');
    expect(screen.getByRole('link', { name: /Monitor/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Headset/ })).toBeInTheDocument();

    // Suchbegriff steht nur in keywords; mehrere Wörter müssen alle passen, die Reihenfolge ist egal
    await user.clear(screen.getByLabelText('Katalog durchsuchen'));
    await user.type(screen.getByLabelText('Katalog durchsuchen'), 'Display hardware');
    expect(screen.getByRole('link', { name: /Monitor/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Headset/ })).toBeNull();
  });

  it('zeigt einen Hinweis auf die allgemeine Anfrage, wenn nichts passt', async () => {
    mockApi({ 'GET /api/catalog': { categories: [...categories, {
      id: 'general', name: 'Allgemeine IT-Anfrage', description: '', icon: 'help',
      items: [{ id: 'allgemein', category_id: 'general', name: 'Allgemeine Anfrage / Störung', description: '', requires_approval: false, allow_group: false, popular: false, keywords: '', icon: '' }],
    }] } });
    const user = userEvent.setup();
    renderCatalog();
    await screen.findByRole('link', { name: /Monitor/ });

    await user.type(screen.getByLabelText('Katalog durchsuchen'), 'Kaffeemaschine');
    expect(screen.getByText('Keine passenden Einträge')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'allgemeine IT-Anfrage' })).toHaveAttribute('href', '/katalog/general');

    // Der Link leert die Suche, sonst bliebe die Zielseite leer
    await user.click(screen.getByRole('link', { name: 'allgemeine IT-Anfrage' }));
    expect(screen.getByLabelText('Katalog durchsuchen')).toHaveValue('');
    expect(await screen.findByRole('link', { name: /Allgemeine Anfrage/ })).toHaveAttribute('href', '/anfrage/allgemein');
  });

  it('zeigt bei gewählter Kategorie nur deren Einträge', async () => {
    mockApi({ 'GET /api/catalog': { categories } });
    renderCatalog('/katalog/software');

    expect(await screen.findByRole('heading', { level: 1, name: 'Software' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Softwarelizenz/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Monitor/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Alle Anträge anzeigen' })).toHaveAttribute('href', '/katalog');
  });

  it('zeigt Fehler der API an', async () => {
    mockApi({ 'GET /api/catalog': { status: 503, body: { message: 'Katalog nicht verfügbar' } } });
    renderCatalog();
    expect(await screen.findByRole('alert')).toHaveTextContent('Katalog nicht verfügbar');
  });
});
