import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Approvals from '../src/pages/Approvals';
import { mockApi, renderRoute } from './helpers';

vi.mock('../src/auth/keycloak', async () => (await import('./mocks')).keycloakMock);
vi.mock('../src/auth/AuthProvider', async () => (await import('./mocks')).authMock);

const pending = {
  id: 't-1', number: 'SR-2026-0101', title: 'Monitor: 27 Zoll', description: 'Für das Homeoffice', priority: 'medium',
  created_at: '2026-12-10T09:30:00Z', item_name: 'Monitor', category_name: 'Hardware',
  requester_name: 'Nora Req', requester_email: 'nora@firma.de',
  form_schema: { fields: [
    { name: 'groesse', label: 'Bildschirmgröße', type: 'text' },
    { name: 'hdmi', label: 'HDMI-Kabel', type: 'checkbox' },
  ] },
  form_data: { groesse: '27 Zoll', hdmi: true },
  beneficiary_mode: 'self', beneficiaries: [],
};
const groupRequest = {
  ...pending, id: 't-2', number: 'SR-2026-0102', title: 'Lizenz für Team', beneficiary_mode: 'persons',
  on_behalf_of: 'Max Leiter',
  beneficiaries: [
    { kind: 'person', name: 'Bea Ben', personnel_no: '61000001', email: 'bea@firma.de', member_count: null, include_future: false, note: null },
    { kind: 'person', name: 'Cem Coe', personnel_no: null, email: null, member_count: null, include_future: false, note: null },
  ],
};
const decided = [{ id: 't-0', number: 'SR-2026-0090', title: 'Alte Anfrage', state: 'rejected', decided_at: '2026-12-01T10:00:00Z', comment: 'zu teuer', requester_name: 'Nora Req' }];

function approvalRoutes(list: () => unknown) {
  return {
    'GET /api/approvals': list,
    'GET /api/approvers/me': { verification: { state: 'approved', department: 'Einkauf', note: null, requested_at: '2026-11-01T08:00:00Z', decided_at: null, decision_comment: null, decided_by_name: null } },
    'GET /api/approvals/delegation': { mine: null, forOthers: [] },
  };
}

const renderApprovals = () => renderRoute('/freigaben', '/freigaben', <Approvals />);

describe('Freigaben', () => {
  it('listet offene Freigaben mit Angaben und zuletzt entschiedene', async () => {
    mockApi(approvalRoutes(() => ({ pending: [pending, groupRequest], decided, verified: true, waiting: 0 })));
    const user = userEvent.setup();
    renderApprovals();

    const card = (await screen.findByRole('heading', { level: 2, name: 'Monitor: 27 Zoll' })).closest('section')!;
    expect(within(card).getByText(/von/)).toHaveTextContent('Monitor · von Nora Req (nora@firma.de)');
    expect(within(card).queryByText('27 Zoll')).toBeNull();

    await user.click(within(card).getByRole('button', { name: 'Angaben anzeigen' }));
    expect(within(card).getByRole('button', { name: 'Angaben ausblenden' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(card).getByText('Bildschirmgröße').nextElementSibling).toHaveTextContent('27 Zoll');
    expect(within(card).getByText('HDMI-Kabel').nextElementSibling).toHaveTextContent('Ja');
    expect(within(card).getByText('Für das Homeoffice')).toBeInTheDocument();

    const group = screen.getByRole('heading', { level: 2, name: 'Lizenz für Team' }).closest('section')!;
    expect(within(group).getByText('Gruppenantrag für 2 Personen')).toBeInTheDocument();
    expect(within(group).getByText('Bea Ben (61000001), Cem Coe')).toBeInTheDocument();
    expect(within(group).getByText('in Vertretung für Max Leiter')).toBeInTheDocument();

    const done = screen.getByRole('heading', { name: 'Zuletzt entschieden' }).closest('section')!;
    expect(within(done).getByRole('row', { name: /SR-2026-0090/ })).toHaveTextContent('abgelehnt');
    expect(screen.getByText(/Sie sind als.*\(Einkauf\) freigeschaltet/)).toBeInTheDocument();
  });

  it('genehmigt eine Anfrage mit optionalem Kommentar und lädt die Liste neu', async () => {
    let open = [pending];
    const { calls } = mockApi({
      ...approvalRoutes(() => ({ pending: open, decided: [], verified: true, waiting: 0 })),
      'POST /api/approvals/t-1/decision': () => { open = []; return {}; },
    });
    const user = userEvent.setup();
    renderApprovals();

    const card = (await screen.findByRole('heading', { level: 2, name: 'Monitor: 27 Zoll' })).closest('section')!;
    await user.click(within(card).getByRole('button', { name: 'Genehmigen' }));

    const dialog = screen.getByRole('dialog', { name: 'Anfrage genehmigen' });
    const confirm = within(dialog).getByRole('button', { name: 'Genehmigen' });
    expect(confirm).toBeEnabled();
    await user.type(within(dialog).getByLabelText('Kommentar (optional)'), ' passt ');
    await user.click(confirm);

    expect(await screen.findByText('Keine offenen Freigaben')).toBeInTheDocument();
    expect(screen.getByText('SR-2026-0101 genehmigt – geht an den Service Desk')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')).toEqual({
      method: 'POST', path: '/api/approvals/t-1/decision', body: { decision: 'approve', comment: 'passt' },
    });
    expect(calls.filter((c) => c.path === '/api/approvals')).toHaveLength(2);
  });

  it('verlangt beim Ablehnen eine Begründung', async () => {
    const { calls } = mockApi({
      ...approvalRoutes(() => ({ pending: [pending], decided: [], verified: true, waiting: 0 })),
      'POST /api/approvals/t-1/decision': {},
    });
    const user = userEvent.setup();
    renderApprovals();

    const card = (await screen.findByRole('heading', { level: 2, name: 'Monitor: 27 Zoll' })).closest('section')!;
    await user.click(within(card).getByRole('button', { name: 'Ablehnen' }));

    const dialog = screen.getByRole('dialog', { name: 'Anfrage ablehnen' });
    const confirm = within(dialog).getByRole('button', { name: 'Ablehnen' });
    const reason = within(dialog).getByLabelText('Begründung (Pflicht)');
    expect(confirm).toBeDisabled();
    await user.type(reason, 'zu');
    expect(confirm).toBeDisabled();
    await user.type(reason, ' teuer');
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    expect(await screen.findByText('SR-2026-0101 abgelehnt')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ decision: 'reject', comment: 'zu teuer' });
  });

  it('zeigt den Fehler im Dialog, wenn die Entscheidung scheitert', async () => {
    mockApi({
      ...approvalRoutes(() => ({ pending: [pending], decided: [], verified: true, waiting: 0 })),
      'POST /api/approvals/t-1/decision': { status: 409, body: { error: 'already_decided', message: 'Bereits entschieden' } },
    });
    const user = userEvent.setup();
    renderApprovals();

    const card = (await screen.findByRole('heading', { level: 2, name: 'Monitor: 27 Zoll' })).closest('section')!;
    await user.click(within(card).getByRole('button', { name: 'Genehmigen' }));
    const dialog = screen.getByRole('dialog', { name: 'Anfrage genehmigen' });
    await user.click(within(dialog).getByRole('button', { name: 'Genehmigen' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bereits entschieden');
    expect(dialog).toBeVisible();
  });

  it('zeigt ohne Freischaltung keine Freigaben, aber den Hinweis auf wartende Anfragen', async () => {
    mockApi({
      'GET /api/approvals': { pending: [], decided: [], verified: false, waiting: 2 },
      'GET /api/approvers/me': { verification: null },
    });
    renderApprovals();

    expect(await screen.findByRole('heading', { name: /Freischaltung als Abteilungsleitung/ })).toBeInTheDocument();
    expect(screen.getByText(/liegen 2 Freigaben/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Freischaltung beantragen/ })).toBeInTheDocument();
    expect(screen.queryByText('Keine offenen Freigaben')).toBeNull();
    expect(screen.queryByRole('heading', { name: /Vertretung bei Abwesenheit/ })).toBeNull();
  });
});
