import { useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { fmtDateTime } from '../util/format';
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
}
const STATE: Record<VerificationState, { label: string; tone: string }> = {
  requested: { label: 'beantragt', tone: 'tone-warning' },
  approved: { label: 'freigeschaltet', tone: 'tone-success' },
  rejected: { label: 'abgelehnt', tone: 'tone-error' },
  revoked: { label: 'entzogen', tone: 'tone-neutral' },
};
const FILTERS: { value: 'requested' | 'approved' | 'all'; label: string }[] = [
  { value: 'requested', label: 'Offen' },
  { value: 'approved', label: 'Freigeschaltet' },
  { value: 'all', label: 'Alle' },
];

/** UHD/Administration: Anträge auf Freischaltung prüfen, Freischaltungen entziehen. */
export function ApproverVerifications() {
  const { me, hasRole } = useAuth();
  const isAdmin = hasRole('admin');
  const [filter, setFilter] = useState<'requested' | 'approved' | 'all'>('requested');
  const list = useApi(() => api.get<{ items: Row[] }>('/api/support/approvers', { state: filter }), [filter]);
  const [act, setAct] = useState<{ row: Row; decision: 'approve' | 'reject' | 'revoke' } | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();

  const submit = async () => {
    if (!act) return;
    setBusy(true); setError(null);
    try {
      await api.post(`/api/support/approvers/${encodeURIComponent(act.row.sub)}/decision`, { decision: act.decision, comment: comment.trim() });
      snack(act.decision === 'approve' ? `${act.row.name} ist als Abteilungsleitung freigeschaltet` : act.decision === 'reject' ? 'Antrag abgelehnt' : 'Freischaltung entzogen');
      setAct(null); setComment(''); list.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const needsReason = act?.decision !== 'approve';
  const title = act?.decision === 'approve' ? 'Als Abteilungsleitung freischalten' : act?.decision === 'reject' ? 'Antrag ablehnen' : 'Freischaltung entziehen';

  return (
    <section className="card stack" aria-labelledby="apv-title">
      <div className="row between wrap">
        <h2 id="apv-title" className="title-l row"><Icon name="verified" /> Abteilungsleitung – Freischaltungen</h2>
        <div className="segmented" role="group" aria-label="Filter">
          {FILTERS.map((f) => <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>{f.label}</button>)}
        </div>
      </div>
      <p className="body-m muted">Nur freigeschaltete Abteilungsleitungen dürfen Anträge freigeben. Vor dem Freischalten prüfen, ob die Person die angegebene Abteilung wirklich leitet – z. B. Organigramm oder Rückruf über das Telefonverzeichnis. Über die eigene Freischaltung entscheidet beim UHD eine andere Person; die Administration kann alle freischalten, auch sich selbst.</p>
      <ErrorBanner error={list.error} />
      {list.loading ? <ListSkeleton /> : list.data && list.data.items.length > 0 ? (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Person</th><th>Abteilung</th><th>Status</th><th>Offene Freigaben</th><th /></tr></thead>
          <tbody>{list.data.items.map((r) => {
            // Administration darf alle freischalten, auch sich selbst; der UHD nicht über sich selbst
            const self = r.sub === me.sub && !isAdmin;
            return (
              <tr key={r.sub}>
                <td><strong>{r.name}</strong><br /><span className="body-s muted">{r.email ?? '–'} · <span className="mono">{r.username}</span></span></td>
                <td>{r.department}{r.note ? <div className="body-s muted">„{r.note}“</div> : null}</td>
                <td><span className={`chip ${STATE[r.state].tone}`}>{STATE[r.state].label}</span>
                  <div className="body-s muted">{r.state === 'requested' ? `am ${fmtDateTime(r.requested_at)}` : r.decided_at ? `${r.decided_by_name ?? ''} · ${fmtDateTime(r.decided_at)}` : ''}</div>
                  {r.decision_comment ? <div className="body-s muted">„{r.decision_comment}“</div> : null}</td>
                <td>{r.pending_approvals > 0 ? <span className="chip tone-warning">{r.pending_approvals}</span> : '–'}</td>
                <td>
                  <span className="row">
                    {r.state === 'requested' ? (
                      <>
                        <button className="btn small filled" disabled={self} title={self ? 'Über die eigene Freischaltung entscheidet eine andere Person' : undefined}
                          onClick={() => { setComment(''); setError(null); setAct({ row: r, decision: 'approve' }); }}><Icon name="check" size={16} />Freischalten</button>
                        <button className="btn small outlined" disabled={self}
                          onClick={() => { setComment(''); setError(null); setAct({ row: r, decision: 'reject' }); }}>Ablehnen</button>
                      </>
                    ) : r.state === 'approved' ? (
                      <button className="btn small outlined" disabled={self}
                        onClick={() => { setComment(''); setError(null); setAct({ row: r, decision: 'revoke' }); }}>Entziehen</button>
                    ) : null}
                  </span>
                </td>
              </tr>
            );
          })}</tbody>
        </table></div>
      ) : <EmptyState icon="verified" title={filter === 'requested' ? 'Keine offenen Anträge' : 'Keine Einträge'} />}

      <Dialog open={!!act} title={title} onClose={() => setAct(null)}
        actions={<>
          <button className="btn text" onClick={() => setAct(null)}>Abbrechen</button>
          <button className={`btn ${act?.decision === 'approve' ? 'filled' : 'danger'}`} disabled={busy || (needsReason && comment.trim().length < 3)} onClick={() => void submit()}>
            {act?.decision === 'approve' ? 'Freischalten' : act?.decision === 'reject' ? 'Ablehnen' : 'Entziehen'}
          </button>
        </>}>
        {act ? (
          <div className="stack">
            <ErrorBanner error={error} />
            <p><strong>{act.row.name}</strong> ({act.row.email ?? act.row.username})<br /><span className="muted">Abteilung: {act.row.department}</span></p>
            <p className="body-m muted">
              {act.decision === 'approve'
                ? 'Die Person kann danach Anträge freigeben und eine Vertretung eintragen. Haben Sie geprüft, dass sie die Abteilung tatsächlich leitet?'
                : act.decision === 'reject'
                  ? 'Die Person sieht die Begründung und kann später erneut beantragen.'
                  : 'Die Person kann danach keine Freigaben mehr entscheiden; ihre Vertretungsregelungen enden sofort.'}
            </p>
            <div className="field">
              <label htmlFor="apv-comment">{needsReason ? 'Begründung (Pflicht)' : 'Kommentar (optional)'}</label>
              <textarea id="apv-comment" className="textarea" maxLength={500} value={comment} autoFocus onChange={(e) => setComment(e.target.value)} />
            </div>
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
