import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { ModulesProvider } from '../src/components/Modules';
import SupportQueue from '../src/pages/SupportQueue';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import type { ModuleStates, ModuleLevel, Role } from '../src/api/types';
import { mockApi, renderRoute } from './helpers';
import { auth, testUser } from './mocks';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => ({ ...(await import('./mocks')).authMock, RequireRole: () => null, logout: () => undefined }));

const off = { level: 'off', sidebar: false } as const;
const signIn = (level: ModuleLevel, sidebar: boolean, ...roles: Role[]) => { auth.me = { ...testUser, roles: ['user', ...roles], modules: { fleet: off, rooms: off, appointments: { level, sidebar } } as ModuleStates }; };
afterEach(() => { auth.me = testUser; });
const open = (path: string) => renderRoute(path, '*', <ThemeProvider><ModulesProvider><App /></ModulesProvider></ThemeProvider>);
const day = new Date(Date.now() + 7 * 86_400_000), at = (h: number) => { const d = new Date(day); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const offer = (over: object = {}) => ({ minutes: 60, place: 'Raum 012', hint: '', maxOpen: 1, mine: [], days: [{ date, slots: [{ start: at(9), free: true }, { start: at(10), free: false }] }], ...over });

describe('Terminbuchung beim UHD', () => {
  it('bucht eine freie Zeit; nicht buchbare Zeiten sind gesperrt und nennen keinen Grund', async () => {
    signIn('use', true);
    const { calls } = mockApi({ 'GET /api/appointments': offer(), 'POST /api/appointments': { id: 'a1' } });
    open('/termine');
    expect(await screen.findByRole('button', { name: '10:00, nicht buchbar' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Kalender des UHD' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '09:00, frei' }));
    const dialog = screen.getByRole('dialog', { name: 'Termin buchen' });
    await userEvent.type(within(dialog).getByLabelText(/Worum geht es/), 'Notebook abholen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ path: '/api/appointments', body: { starts_at: at(9), topic: 'Notebook abholen' } }));
  });

  it('Terminverwalter tragen auch für andere ein, selbst mit eigenem offenen Termin', async () => {
    const mine = { id: 'm1', topic: 'Eigener', note: '', starts_at: at(14), ends_at: at(15), status: 'booked', cancelled_by_uhd: false, message: '' };
    signIn('use', true);
    mockApi({ 'GET /api/appointments': offer({ mine: [mine] }) });
    const user = open('/termine');
    expect(await screen.findByRole('button', { name: '09:00, frei' })).toBeDisabled();
    user.unmount();
    signIn('manage', true);
    const { calls } = mockApi({ 'GET /api/appointments': offer({ mine: [mine] }), 'POST /api/appointments': { id: 'a1' } });
    open('/termine');
    await userEvent.click(await screen.findByRole('button', { name: '09:00, frei' }));
    const dialog = screen.getByRole('dialog', { name: 'Termin buchen' });
    expect(within(dialog).getByLabelText(/Für wen/)).toBeRequired();
    await userEvent.type(within(dialog).getByLabelText(/Für wen/), 'Eva Extern');
    await userEvent.type(within(dialog).getByLabelText(/Worum geht es/), 'Notebook');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ starts_at: at(9), person: 'Eva Extern' }));
  });

  it('ohne freie Zeit nur ein neutraler Hinweis', async () => {
    signIn('use', true);
    mockApi({ 'GET /api/appointments': offer({ days: [{ date, slots: [{ start: at(9), free: false }] }] }) });
    open('/termine');
    expect(await screen.findByText('Zurzeit ist kein Termin frei')).toBeInTheDocument();
  });

  it('in der Seitenleiste ausgeblendet bleibt die Seite erreichbar, ausgeschaltet nicht', async () => {
    signIn('use', false);
    mockApi({ 'GET /api/appointments': offer() });
    const first = open('/termine');
    expect(await screen.findByRole('button', { name: '09:00, frei' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Terminbuchung' })).not.toBeInTheDocument();
    first.unmount();
    signIn('off', false, 'first-level', 'admin');
    open('/termine');
    expect(await screen.findByText('Seite nicht gefunden')).toBeInTheDocument();
  });

  it('der UHD sieht Termine, Sperren und nicht mehr besetzte Termine', async () => {
    signIn('manage', true, 'first-level');
    mockApi({ 'GET /api/appointments/calendar': {
      absences: 'stale', minutes: 60, staff: 2, days: [{ date, closed: null, ranges: [{ open: '08:00', close: '16:00' }], present: 0 }],
      items: [{ id: 'a1', person: 'Anna Müller', topic: 'Akku tauschen', note: '', starts_at: at(9), ends_at: at(10), uncovered: true }],
      blocks: [{ id: 'b1', starts_at: at(12), ends_at: at(13), note: 'Teamrunde' }] } });
    open('/termine/kalender');
    expect(await screen.findByText('0 von 2 da')).toBeInTheDocument();
    expect(screen.getByText('Nicht mehr besetzt')).toBeInTheDocument();
    expect(screen.getByText('Teamrunde')).toBeInTheDocument();
    expect(screen.getByText(/Werkbank antwortet gerade nicht/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Einstellungen' })).not.toBeInTheDocument();
  });

  it('Support zeigt die nächsten Termine auch bei ausgeblendetem Menüpunkt, ausgeschaltet nichts davon', async () => {
    const item = { id: 'a1', person: 'Anna Müller', topic: 'Akku tauschen', note: 'Zweiter Akku dabei', starts_at: at(9), ends_at: at(10), uncovered: false };
    const api = { 'GET /api/appointments/calendar': { items: [item] }, 'POST /api/appointments/a1/cancel': {} };
    const support = () => renderRoute('/support', '*', <ModulesProvider><SupportQueue /></ModulesProvider>);
    signIn('manage', false, 'first-level');
    const { calls } = mockApi(api);
    const first = support();
    const card = await screen.findByRole('region', { name: /Termine vor Ort/ });
    expect(within(card).getByRole('link', { name: 'Zum Kalender' })).toHaveAttribute('href', '/termine/kalender');
    await userEvent.click(within(card).getByRole('button', { name: /Anna Müller/ }));
    expect(screen.getByText('Zweiter Akku dabei')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Absagen' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Termin absagen?' })).getByRole('button', { name: 'Absagen' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/appointments/a1/cancel')).toBe(true));
    first.unmount();

    signIn('off', false, 'first-level', 'admin');
    const off = mockApi(api);
    support();
    expect(await screen.findByRole('heading', { name: 'Support' })).toBeInTheDocument();
    await waitFor(() => expect(off.calls.some((c) => c.path.startsWith('/api/support/tickets'))).toBe(true));
    expect(screen.queryByText('Termine vor Ort')).not.toBeInTheDocument();
    expect(off.calls.some((c) => c.path.startsWith('/api/appointments'))).toBe(false);
  });
});
