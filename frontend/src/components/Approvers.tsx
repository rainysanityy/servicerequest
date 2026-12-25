import { useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { fmtDateTime } from '../util/format';
import { may } from '../util/rights';
import { Icon } from './Icon';
import { Dialog, EmptyState, ErrorBanner, ListSkeleton, useApi, useSnackbar } from './ui';

/*
 * Abteilungsleitung (Freigabeberechtigung): Freischaltung durch UHD oder Administration.
 * Erst danach sieht und entscheidet eine Person Freigaben – so kann sich niemand als Vorgesetzte/r ausgeben.
 */

export type VerificationState = 'requested' | 'approved' | 'rejected' | 'revoked';
export interface Verification {
  state: VerificationState; department: string; note: string | null; requested_at: string;
  decided_at: string | null; decision_comment: string | null; decided_by_name: string | null;
}
export interface ApproverOption { name: string; email: string; department: string }

/** Liste freigeschalteter Abteilungsleitungen (für Vorschläge im Antrag). */
export function useApprovers() {
  return useApi(() => api.get<{ items: ApproverOption[] }>('/api/approvers'), []);
}

/** Eigener Stand: Status anzeigen, Freischaltung beantragen. */
export function VerificationCard({ waiting, onChange }: { waiting: number; onChange: () => void }) {
  const me = useApi(() => api.get<{ verification: Verification | null }>('/api/approvers/me'), []);
  const [dept, setDept] = useState('');
  const [note, setNote] = useState('');
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();
  const v = me.data?.verification ?? null;

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await api.post('/api/approvers/request', { department: dept.trim(), note: note.trim() });
      snack('Freischaltung beantragt – UHD oder Administration prüfen Ihre Angaben'); setEdit(false); me.reload(); onChange();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const startEdit = () => { setDept(v?.department ?? ''); setNote(v?.note ?? ''); setEdit(true); };

  if (me.loading) return null;
  if (v?.state === 'approved') {
    return (
      <div className="banner tone-success" role="status"><Icon name="verified" />
        <div>Sie sind als <strong>Abteilungsleitung</strong> ({v.department}) freigeschaltet
          {v.decided_by_name ? ` – bestätigt von ${v.decided_by_name}` : ''}{v.decided_at ? ` am ${fmtDateTime(v.decided_at)}` : ''}.</div>
      </div>
    );
  }
  return (
    <section className="card stack" aria-labelledby="ver-title">
      <h2 id="ver-title" className="title-m row"><Icon name="verified" /> Freischaltung als Abteilungsleitung</h2>
      {waiting > 0 ? (
        <div className="banner tone-warning" role="status"><Icon name="info" />
          <div>Für Sie {waiting === 1 ? 'liegt eine Freigabe' : `liegen ${waiting} Freigaben`} bereit. Sie sehen und entscheiden sie, sobald UHD oder Administration Sie als Abteilungsleitung freigeschaltet haben.</div>
        </div>
      ) : null}
      {v?.state === 'requested' && !edit ? (
        <div className="row between wrap">
          <span className="body-m">Beantragt am {fmtDateTime(v.requested_at)} für <strong>{v.department}</strong>. UHD oder Administration prüfen Ihre Angaben – Sie werden danach hier freigeschaltet.</span>
          <button className="btn text small" onClick={startEdit}>Angaben ändern</button>
        </div>
      ) : !edit ? (
        <div className="stack">
          {v?.state === 'rejected' || v?.state === 'revoked' ? (
            <div className="banner tone-error" role="status"><Icon name="close" />
              <div>{v.state === 'rejected' ? 'Ihr Antrag wurde abgelehnt' : 'Ihre Freischaltung wurde aufgehoben'}
                {v.decided_by_name ? ` (${v.decided_by_name})` : ''}{v.decision_comment ? `: „${v.decision_comment}“` : '.'}</div>
            </div>
          ) : null}
          <div className="row between wrap">
            <span className="body-m muted">Freigaben für Anträge Ihrer Mitarbeitenden – auch in Vertretung – darf nur entscheiden, wer als Abteilungsleitung freigeschaltet ist. Das verhindert, dass sich jemand als Vorgesetzte/r ausgibt.</span>
            <button className="btn tonal small" onClick={startEdit}><Icon name="verified" size={16} /> Freischaltung beantragen</button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="form-grid">
            <div className="field"><label htmlFor="ver-dept">Abteilung, die Sie leiten<span className="req" aria-hidden="true"> *</span></label>
              <input id="ver-dept" className="input" maxLength={120} required value={dept} onChange={(e) => setDept(e.target.value)} /></div>
            <div className="field span-all"><label htmlFor="ver-note">Hinweis für die Prüfung (optional)</label>
              <textarea id="ver-note" className="textarea" maxLength={500} value={note} placeholder="z. B. seit wann, Kostenstelle, wer das bestätigen kann"
                onChange={(e) => setNote(e.target.value)} /></div>
          </div>
          <span className="body-s muted">UHD oder Administration prüfen die Angaben (z. B. Organigramm oder Rückruf) und schalten Sie frei.</span>
          <div className="row">
            <button className="btn text" onClick={() => setEdit(false)}>Abbrechen</button>
            <button className="btn filled" disabled={busy || dept.trim().length < 2} onClick={() => void submit()}>Beantragen</button>
          </div>
        </div>
      )}
      <ErrorBanner error={error ?? me.error} />
    </section>
  );
}

interface Row extends Verification {
  sub: string; name: string; username: string; email: string | null; roles: string[]; pending_approvals: number;
  /** eigene Dienststelle der Person */
  site_name: string | null;
}
const STATE: Record<VerificationState, { label: string; tone: string }> = {
  requested: { label: 'beantragt', tone: 'tone-warning' },
  approved: { label: 'freigeschaltet', tone: 'tone-success' },
  rejected: { label: 'abgelehnt', tone: 'tone-error' },
  revoked: { label: 'entzogen', tone: 'tone-neutral' },
};
type Filter = 'approved' | 'requested' | 'closed';
type Action = 'approve' | 'reject' | 'revoke' | 'delete';

/**
 * UHD/Administration: aktuelle Abteilungsleitungen ansehen und die Rolle entziehen,
 * Anträge auf Freischaltung prüfen, alte Einträge löschen.
 */
export function ApproverVerifications() {
  const { me, hasRole } = useAuth();
  const isAdmin = hasRole('admin');
  const canEdit = may(me, 'approvers', 'write');
  const [filter, setFilter] = useState<Filter | null>(null);
  const [q, setQ] = useState('');
  const list = useApi(() => api.get<{ items: Row[]; counts: { requested: number; approved: number; closed: number } }>(
    '/api/support/approvers', { state: filter ?? 'all' }), [filter]);
  const counts = list.data?.counts;
  // ohne Auswahl: offene Anträge zuerst, sonst die aktuellen Abteilungsleitungen
  const view: Filter = filter ?? (counts && counts.requested > 0 ? 'requested' : 'approved');
  const [act, setAct] = useState<{ row: Row; action: Action } | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();

  const needle = q.trim().toLowerCase();
  const rows = (list.data?.items ?? [])
    .filter((r) => (view === 'closed' ? r.state === 'rejected' || r.state === 'revoked' : r.state === view))
    .filter((r) => !needle || [r.name, r.email ?? '', r.username, r.department].some((x) => x.toLowerCase().includes(needle)));

  const open = (row: Row, action: Action) => { setComment(''); setError(null); setAct({ row, action }); };
  const submit = async () => {
    if (!act) return;
    setBusy(true); setError(null);
    try {
      const sub = encodeURIComponent(act.row.sub);
      if (act.action === 'delete') await api.post(`/api/support/approvers/${sub}/delete`, {});
      else await api.post(`/api/support/approvers/${sub}/decision`, { decision: act.action, comment: comment.trim() });
      snack({ approve: `${act.row.name} ist als Abteilungsleitung freigeschaltet`, reject: 'Antrag abgelehnt',
        revoke: `Rolle Abteilungsleitung von ${act.row.name} entzogen`, delete: 'Eintrag gelöscht' }[act.action]);
      setAct(null); list.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const TITLE: Record<Action, string> = {
    approve: 'Als Abteilungsleitung freischalten', reject: 'Antrag ablehnen', revoke: 'Rolle Abteilungsleitung entziehen', delete: 'Eintrag löschen',
  };

  return (
    <section id="abteilungsleitungen" className="card stack" aria-labelledby="apv-title">
      <div className="row between wrap">
        <h2 id="apv-title" className="title-l row"><Icon name="verified" /> Abteilungsleitungen</h2>
        <div className="segmented" role="group" aria-label="Ansicht">
          <button type="button" aria-pressed={view === 'approved'} onClick={() => setFilter('approved')}>Aktuell{counts ? ` (${counts.approved})` : ''}</button>
          <button type="button" aria-pressed={view === 'requested'} onClick={() => setFilter('requested')}>Anträge{counts ? ` (${counts.requested})` : ''}</button>
          <button type="button" aria-pressed={view === 'closed'} onClick={() => setFilter('closed')}>Abgelehnt/entzogen</button>
        </div>
      </div>
      <p className="body-m muted">
        {view === 'approved'
          ? 'Diese Personen dürfen Anträge freigeben und eine Vertretung eintragen. „Rolle entziehen“ sperrt sie sofort für Freigaben und beendet ihre Vertretungen; die Person wird benachrichtigt.'
          : view === 'requested'
            ? 'Vor dem Freischalten prüfen, ob die Person die Abteilung wirklich leitet – z. B. Organigramm oder Rückruf über das Telefonverzeichnis. Beim UHD entscheidet über die eigene Freischaltung eine andere Person; die Administration kann alle freischalten, auch sich selbst.'
            : 'Abgelehnte Anträge und entzogene Rollen. „Löschen“ entfernt den Eintrag ganz; die Person kann jederzeit neu beantragen.'}
      </p>
      <div className="field">
        <label htmlFor="apv-q">Suchen</label>
        <input id="apv-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, Personalnummer, E-Mail oder Abteilung" />
      </div>
      <ErrorBanner error={list.error} />
      {list.loading ? <ListSkeleton /> : rows.length > 0 ? (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Person</th><th>Abteilung</th><th>{view === 'requested' ? 'Beantragt' : view === 'approved' ? 'Freigeschaltet' : 'Status'}</th><th>Offene Freigaben</th><th /></tr></thead>
          <tbody>{rows.map((r) => {
            // Administration darf alle freischalten/entziehen, auch sich selbst; der UHD nicht über sich selbst
            const self = r.sub === me.sub && !isAdmin;
            const selfTitle = self ? 'Über die eigene Freischaltung entscheidet eine andere Person' : undefined;
            return (
              <tr key={r.sub}>
                <td><strong>{r.name}</strong><br /><span className="body-s muted">{r.email ?? '–'} · <span className="mono">{r.username}</span></span></td>
                <td>{r.department}{me.multiSite && (me.seesAllSites || me.viewSites.length > 1) && r.site_name ? <div className="body-s muted">{r.site_name}</div> : null}{r.note ? <div className="body-s muted">„{r.note}“</div> : null}</td>
                <td>
                  {r.state === 'requested' ? <span className="body-s">{fmtDateTime(r.requested_at)}</span>
                    : r.state === 'approved' ? <span className="body-s">{r.decided_at ? fmtDateTime(r.decided_at) : '–'}{r.decided_by_name ? <><br /><span className="muted">von {r.decided_by_name}</span></> : null}</span>
                      : <><span className={`chip ${STATE[r.state].tone}`}>{STATE[r.state].label}</span>
                        <div className="body-s muted">{r.decided_by_name ?? ''}{r.decided_at ? ` · ${fmtDateTime(r.decided_at)}` : ''}</div></>}
                  {r.decision_comment && r.state !== 'approved' ? <div className="body-s muted">„{r.decision_comment}“</div> : null}
                </td>
                <td>{r.pending_approvals > 0 ? <span className="chip tone-warning">{r.pending_approvals}</span> : '–'}</td>
                <td>
                  <span className="row">
                    {!canEdit ? null : r.state === 'requested' ? (
                      <>
                        <button className="btn small filled" disabled={self} title={selfTitle} onClick={() => open(r, 'approve')}><Icon name="check" size={16} />Freischalten</button>
                        <button className="btn small outlined" disabled={self} title={selfTitle} onClick={() => open(r, 'reject')}>Ablehnen</button>
                      </>
                    ) : r.state === 'approved' ? (
                      <button className="btn small outlined" disabled={self} title={selfTitle} onClick={() => open(r, 'revoke')}><Icon name="close" size={16} />Rolle entziehen</button>
                    ) : (
                      <button className="btn small text" disabled={self} title={selfTitle} onClick={() => open(r, 'delete')}><Icon name="delete" size={16} />Löschen</button>
                    )}
                  </span>
                </td>
              </tr>
            );
          })}</tbody>
        </table></div>
      ) : <EmptyState icon="verified" title={needle ? 'Keine Treffer' : view === 'approved' ? 'Noch keine Abteilungsleitung freigeschaltet' : view === 'requested' ? 'Keine offenen Anträge' : 'Keine Einträge'} />}

      <Dialog open={!!act} title={act ? TITLE[act.action] : ''} onClose={() => setAct(null)}
        actions={<>
          <button className="btn text" onClick={() => setAct(null)}>Abbrechen</button>
          <button className={`btn ${act?.action === 'approve' ? 'filled' : 'danger'}`} disabled={busy || (act?.action === 'reject' && comment.trim().length < 3)} onClick={() => void submit()}>
            {act ? { approve: 'Freischalten', reject: 'Ablehnen', revoke: 'Rolle entziehen', delete: 'Löschen' }[act.action] : ''}
          </button>
        </>}>
        {act ? (
          <div className="stack">
            <ErrorBanner error={error} />
            <p><strong>{act.row.name}</strong> ({act.row.email ?? act.row.username})<br /><span className="muted">Abteilung: {act.row.department}</span></p>
            <p className="body-m muted">
              {{ approve: 'Die Person kann danach Anträge freigeben und eine Vertretung eintragen. Haben Sie geprüft, dass sie die Abteilung tatsächlich leitet?',
                reject: 'Die Person sieht die Begründung und kann später erneut beantragen.',
                revoke: `Die Person kann sofort keine Freigaben mehr entscheiden, ihre Vertretungsregelungen enden${act.row.pending_approvals > 0 ? `, und ${act.row.pending_approvals} offene Freigabe(n) warten dann auf eine andere Lösung (z. B. durch den Support)` : ''}. Sie wird benachrichtigt und kann später neu beantragen.`,
                delete: 'Der Eintrag wird vollständig entfernt. Die Person kann jederzeit neu beantragen.' }[act.action]}
            </p>
            {act.action !== 'delete' && act.action !== 'approve' ? (
              <div className="field">
                <label htmlFor="apv-comment">{act.action === 'reject' ? 'Begründung (Pflicht)' : 'Begründung (optional, die Person sieht sie)'}</label>
                <textarea id="apv-comment" className="textarea" maxLength={500} value={comment} autoFocus onChange={(e) => setComment(e.target.value)}
                  placeholder={act.action === 'revoke' ? 'z. B. Abteilung gewechselt' : ''} />
              </div>
            ) : act.action === 'approve' ? (
              <div className="field">
                <label htmlFor="apv-comment">Kommentar (optional)</label>
                <textarea id="apv-comment" className="textarea" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
