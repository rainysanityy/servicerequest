import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogItemDetail } from '../src/api/types';
import RequestForm from '../src/pages/RequestForm';
import { mockApi, renderRoute } from './helpers';
import { auth, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => (await import('./mocks')).authMock);

const headset: CatalogItemDetail = {
  id: 'headset', category_id: 'hardware', category_name: 'Hardware', name: 'Headset', description: 'Für Telefonate',
  requires_approval: false, allow_group: false, popular: false, default_priority: 'medium',
  form_schema: {
    fields: [
      { name: 'email', label: 'E-Mail Antragsteller/in', type: 'email', required: true, prefill: 'email' },
      { name: 'modell', label: 'Modell', type: 'select', required: true, options: [{ value: 'usb', label: 'USB' }, { value: 'bt', label: 'Bluetooth' }] },
      { name: 'anzahl', label: 'Anzahl', type: 'number', min: 1, max: 5 },
    ],
  },
};

const monitor: CatalogItemDetail = {
  ...headset, id: 'monitor', name: 'Monitor', description: 'Zusätzlicher Bildschirm', requires_approval: true,
  form_schema: { fields: [{ name: 'groesse', label: 'Bildschirmgröße', type: 'text', required: true }] },
};

const renderForm = (id: string) => renderRoute(`/anfrage/${id}`, '/anfrage/:itemId', <RequestForm />);

beforeEach(() => { auth.me = testUser; });

describe('Antragsformular', () => {
  it('lädt den Katalogeintrag und belegt Felder aus dem Profil vor', async () => {
    mockApi({ 'GET /api/catalog/items/headset': headset });
    renderForm('headset');

    expect(await screen.findByRole('heading', { level: 1, name: 'Headset' })).toBeInTheDocument();
    // Vorbelegung läuft in einem Effekt nach dem ersten Rendern – darauf warten
    await waitFor(() => expect(screen.getByLabelText(/E-Mail Antragsteller\/in/)).toHaveValue('anna.mueller@firma.de'));
    expect(screen.getByRole('navigation', { name: 'Brotkrumen' })).toHaveTextContent('KatalogHardwareHeadset');
    // Kein Freigabefeld ohne requires_approval
    expect(screen.queryByLabelText(/E-Mail der\/des Vorgesetzten/)).toBeNull();
  });

  it('prüft Pflichtfelder vor dem Senden und sendet dann nichts', async () => {
    const { calls } = mockApi({ 'GET /api/catalog/items/headset': headset });
    const user = userEvent.setup();
    renderForm('headset');
    await screen.findByRole('heading', { level: 1, name: 'Headset' });

    await user.click(screen.getByRole('button', { name: /Anfrage absenden/ }));

    const modell = screen.getByLabelText(/Modell/);
    expect(modell).toHaveAttribute('aria-invalid', 'true');
    expect(modell).toHaveAccessibleDescription('Modell ist ein Pflichtfeld');
    expect(modell).toHaveFocus();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    // Fehler verschwindet bei Eingabe
    await user.selectOptions(modell, 'bt');
    expect(modell).not.toHaveAttribute('aria-invalid');
  });

  it('sendet gültige Angaben und öffnet das neue Ticket', async () => {
    const { calls } = mockApi({
      'GET /api/catalog/items/headset': headset,
      'POST /api/tickets': { id: 't-42', number: 'SR-2026-0042' },
    });
    const user = userEvent.setup();
    renderForm('headset');
    await screen.findByRole('heading', { level: 1, name: 'Headset' });

    await user.selectOptions(screen.getByLabelText(/Modell/), 'usb');
    await user.type(screen.getByLabelText(/Anzahl/), '2');
    await user.type(screen.getByLabelText('Weitere Hinweise (optional)'), '  Bitte mit Ersatzpolstern  ');
    await user.click(screen.getByRole('button', { name: /Anfrage absenden/ }));

    expect(await screen.findByTestId('location')).toHaveTextContent('/tickets/t-42');
    expect(screen.getByRole('status')).toHaveTextContent('Anfrage SR-2026-0042 wurde erstellt');
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST', path: '/api/tickets',
      body: {
        catalogItemId: 'headset',
        description: 'Bitte mit Ersatzpolstern',
        formData: { email: 'anna.mueller@firma.de', modell: 'usb', anzahl: 2 },
      },
    });
  });

  it('verlangt bei Freigabepflicht die E-Mail der/des Vorgesetzten und sendet sie mit', async () => {
    const { calls } = mockApi({
      'GET /api/catalog/items/monitor': monitor,
      'GET /api/approvers': { items: [{ name: 'Mia Mgr', email: 'mia@firma.de', department: 'Einkauf' }] },
      'POST /api/tickets': { id: 't-7', number: 'SR-2026-0007' },
    });
    const user = userEvent.setup();
    renderForm('monitor');
    await screen.findByRole('heading', { level: 1, name: 'Monitor' });
    expect(screen.getByText('Freigabe erforderlich')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Bildschirmgröße/), '27 Zoll');
    await user.click(screen.getByRole('button', { name: /Anfrage absenden/ }));
    const approver = screen.getByLabelText(/E-Mail der\/des Vorgesetzten/);
    expect(approver).toHaveAccessibleDescription('Bitte die E-Mail-Adresse Ihrer/Ihres Vorgesetzten angeben');
    expect(approver).toHaveFocus();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.type(approver, 'mia@firma.de');
    expect(approver).toHaveAccessibleDescription(/Mia Mgr, Abteilungsleitung Einkauf/);
    await user.click(screen.getByRole('button', { name: /Anfrage absenden/ }));

    expect(await screen.findByTestId('location')).toHaveTextContent('/tickets/t-7');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ catalogItemId: 'monitor', approverEmail: 'mia@firma.de', formData: { groesse: '27 Zoll' } });
  });

  it('zeigt Prüffehler des Servers am passenden Feld', async () => {
    mockApi({
      'GET /api/catalog/items/headset': headset,
      'POST /api/tickets': { status: 400, body: { error: 'validation', message: 'Angaben unvollständig', issues: [{ path: 'formData.anzahl', message: 'Höchstens 5' }] } },
    });
    const user = userEvent.setup();
    renderForm('headset');
    await screen.findByRole('heading', { level: 1, name: 'Headset' });

    await user.selectOptions(screen.getByLabelText(/Modell/), 'usb');
    await user.click(screen.getByRole('button', { name: /Anfrage absenden/ }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Angaben unvollständig')).toBeInTheDocument();
    expect(screen.getByLabelText(/Anzahl/)).toHaveAccessibleDescription('Höchstens 5');
    expect(screen.getByRole('button', { name: /Anfrage absenden/ })).toBeEnabled();
    expect(screen.queryByTestId('location')).toBeNull();
  });

  it('meldet einen unbekannten Katalogeintrag', async () => {
    mockApi({ 'GET /api/catalog/items/gibtsnicht': { status: 404, body: { message: 'Katalogeintrag nicht gefunden' } } });
    renderForm('gibtsnicht');
    expect(await screen.findByRole('alert')).toHaveTextContent('Katalogeintrag nicht gefunden');
  });
});

describe('Nachfrage beim Verlassen', () => {
  const open = async () => {
    const api = mockApi({ 'GET /api/catalog/items/headset': headset, 'POST /api/tickets': { id: 't1', number: 'SR-1' } });
    const user = userEvent.setup();
    renderForm('headset');
    await waitFor(() => expect(screen.getByLabelText(/E-Mail Antragsteller\/in/)).toHaveValue('anna.mueller@firma.de'));
    return { user, ...api };
  };
  const unload = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };

  it('geht ohne eigene Eingaben sofort, auch mit Vorbelegung', async () => {
    const { user } = await open();
    expect(unload()).toBe(false);
    await user.click(screen.getByRole('link', { name: 'Abbrechen' }));
    expect(await screen.findByTestId('location')).toHaveTextContent('/katalog');
  });

  it('hält mit Eingaben an, bleibt oder verwirft', async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText(/Modell/), 'usb');
    expect(unload()).toBe(true);
    await user.click(screen.getByRole('link', { name: 'Abbrechen' }));
    await user.click(await screen.findByRole('button', { name: 'Weiter ausfüllen' }));
    expect(screen.getByLabelText(/Modell/)).toHaveValue('usb');
    await user.click(screen.getByRole('link', { name: 'Abbrechen' }));
    await user.click(await screen.findByRole('button', { name: 'Eingaben verwerfen' }));
    expect(await screen.findByTestId('location')).toHaveTextContent('/katalog');
  });

  it('fragt nach dem Absenden nicht', async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText(/Modell/), 'usb');
    await user.click(screen.getByRole('button', { name: /Anfrage absenden/ }));
    expect(await screen.findByTestId('location')).toHaveTextContent('/tickets/t1');
  });
});
