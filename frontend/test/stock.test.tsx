import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SnackbarProvider } from '../src/components/ui';
import { StockAlert, StockIssueCard, type StockState } from '../src/components/WerkbankStock';
import { mockApi } from './helpers';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);

const article = (name: string, in_stock: number) => ({ id: name, category: '', manufacturer: '', name, serialized: false, min_quantity: 3, in_stock, low: in_stock < 3, empty: in_stock === 0 });
const stockState = (over: Partial<StockState> = {}): StockState => ({ enabled: true, articles: [], ...over });
const text = (state: StockState, compact = false) => { render(<StockAlert state={state} compact={compact} />); return screen.queryByRole('status')?.textContent; };

it('Lagerhinweis nennt Leeres und fast Leeres', () => {
  expect(text(stockState({ articles: [article('Dock', 0), article('Maus', 1), article('Kabel', 9)] }))).toBe('Nicht mehr auf Lager: Dock. Fast leer: Maus (1/3).');
});
it('Kurzform im Ticket', () => { expect(text(stockState({ articles: [article('Maus', 1)] }), true)).toBe('1 Artikel unter Mindestbestand.'); });
it('Ausfall der Werkbank', () => { expect(text(stockState({ error: 'Weg.' }))).toBe('Weg.'); });
it('nichts knapp: kein Hinweis', () => { expect(text(stockState({ articles: [article('Dock', 5)] }))).toBeUndefined(); });

describe('Ausgeben im Ticket', () => {
  const ISSUE = 'POST /api/support/tickets/t1/stock-issue';
  interface Item { positionId: string; articleId: string; deviceId?: string; quantity?: number }
  const items = (body: unknown) => (body as { items: Item[] }).items;
  const state = stockState({ articles: [{ ...article('Laptop', 2), serialized: true }, article('Headset', 9), article('Dock', 0)] });
  const setup = (reply: (list: Item[]) => unknown) => {
    const onIssued = vi.fn();
    const { calls } = mockApi({
      'GET /api/support/stock/Laptop/devices': [{ id: 'd1', serial_no: 'SN-1', asset_tag: '' }, { id: 'd2', serial_no: 'SN-2', asset_tag: '' }],
      [ISSUE]: ({ body }: { body: unknown }) => reply(items(body)),
    });
    render(<SnackbarProvider><StockIssueCard ticketId="t1" requesterName="Anna" state={state} onIssued={onIssued} /></SnackbarProvider>);
    const user = userEvent.setup();
    return { user, onIssued, sent: () => calls.filter((c) => c.method === 'POST').map((c) => c.body),
      add: (name: string) => user.selectOptions(screen.getByLabelText(/auswählen|Weiteres/), name), rows: () => screen.queryAllByRole('listitem') };
  };
  const booked = (list: Item[]) => ({ results: list.map((i) => ({ positionId: i.positionId, state: 'booked', text: i.articleId })) });
  const button = (name: RegExp) => screen.getByRole('button', { name });

  it('bucht Laptop und Headset in einem Schritt, jedes Gerät nur einmal wählbar', async () => {
    const t = setup(booked);
    expect((screen.getByRole('option', { name: /Dock/ }) as HTMLOptionElement).disabled).toBe(true);
    await t.add('Laptop'); await t.add('Laptop'); await t.add('Headset');
    const serials = () => screen.getAllByLabelText(/Seriennummer/) as HTMLSelectElement[];
    await within(serials()[0]!).findByText('SN-1');
    await t.user.selectOptions(serials()[0]!, 'd1');
    expect(within(serials()[1]!).queryByText('SN-1')).toBeNull();
    expect((button(/3 Positionen ausbuchen/) as HTMLButtonElement).disabled).toBe(true); // zweite Seriennummer fehlt
    await t.user.selectOptions(serials()[1]!, 'd2');
    await t.user.dblClick(button(/3 Positionen ausbuchen/));
    expect(await screen.findByText('Ausgebucht: Laptop, Laptop, Headset')).toBeTruthy();
    expect(t.sent()).toHaveLength(1);
    expect(t.sent()[0]).toMatchObject({ person: 'Anna', items: [{ articleId: 'Laptop', deviceId: 'd1' }, { articleId: 'Laptop', deviceId: 'd2' }, { articleId: 'Headset', quantity: 1 }] });
    expect(t.rows()).toHaveLength(0);
    expect(t.onIssued).toHaveBeenCalledTimes(1);
  });

  it('nennt Gebuchtes und behält nur, was nicht gebucht wurde', async () => {
    const t = setup((l) => ({ results: [{ positionId: l[0]!.positionId, state: 'failed', text: 'Laptop', message: 'Das Gerät ist nicht mehr auf Lager' }, { positionId: l[1]!.positionId, state: 'booked', text: '1 × Headset' }] }));
    await t.add('Laptop'); await t.add('Headset');
    await within(screen.getByLabelText(/Seriennummer/)).findByText('SN-1');
    await t.user.selectOptions(screen.getByLabelText(/Seriennummer/), 'd1');
    await t.user.click(button(/2 Positionen/));
    expect((await screen.findByRole('alert')).textContent).toContain('Gebucht: 1 × Headset. Eine Position ist noch offen');
    expect(t.rows()).toHaveLength(1);
    expect(t.rows()[0]!.textContent).toContain('SN-1: Das Gerät ist nicht mehr auf Lager');
    expect((screen.getByLabelText(/Seriennummer/) as HTMLSelectElement).value).toBe('');
  });

  it('ohne Antwort: Zeile gesperrt, neuer Versuch mit derselben Kennung', async () => {
    let n = 0;
    const t = setup((l) => (++n === 1 ? { status: 504, body: {} } : booked(l)));
    await t.add('Headset');
    await t.user.click(button(/Ausbuchen/));
    expect(await screen.findByText(/Ob gebucht wurde, ist offen/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /entfernen/ })).toBeNull();
    expect((screen.getByLabelText('Ausgegeben an') as HTMLInputElement).disabled).toBe(true);
    await t.user.click(button(/Ausbuchen/));
    await screen.findByText('Ausgebucht: Headset');
    const [a, b] = t.sent();
    expect(items(b)).toEqual(items(a));
  });

  it('sicher nichts gebucht: Zeile bleibt änderbar', async () => {
    const t = setup(() => ({ status: 503, body: { error: 'stock_unavailable', message: 'Es wurde nichts gebucht.' } }));
    await t.add('Headset');
    await t.user.click(button(/Ausbuchen/));
    expect(await screen.findByText('Es wurde nichts gebucht.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Headset entfernen' })).toBeTruthy();
  });
});
