import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { FormSchema, Priority } from '../api/types';
import { VerificationCard } from '../components/Approvers';
import { Icon } from '../components/Icon';
import { Dialog, EmptyState, ErrorBanner, ListSkeleton, useApi, useSnackbar } from '../components/ui';
import { fmtDateTime, PRIORITY_LABEL } from '../util/format';
import { renderValue } from './TicketDetail';

interface Pending {
  id: string; number: string; title: string; description: string; priority: Priority; created_at: string;
  form_data: Record<string, unknown>; form_schema: FormSchema | null;
  item_name: string | null; category_name: string; requester_name: string; requester_email: string | null;
  beneficiary_mode: 'self' | 'persons' | 'department';
  on_behalf_of?: string | null;
  beneficiaries: { kind: 'person' | 'department'; name: string; personnel_no: string | null; email: string | null;
    member_count: number | null; include_future: boolean; note: string | null }[];
}
interface Decided { id: string; number: string; title: string; state: 'approved' | 'rejected'; decided_at: string; comment: string | null; requester_name: string; decided_for?: string | null }
interface DelegationInfo {
  mine: { delegate_email: string; from_date: string; until_date: string | null; active: boolean; delegate_name: string | null } | null;
  forOthers: { approver_email: string; from_date: string; until_date: string | null; active: boolean; approver_name: string | null }[];
}
const fmtD = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('de-DE');

/** Vertretung bei Abwesenheit: Freigaben gehen im Zeitraum (auch) an die Vertretung. */
function DelegationCard() {
  const info = useApi(() => api.get<DelegationInfo>('/api/approvals/delegation'), []);
  const [edit, setEdit] = useState(false);
  const [email, setEmail] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snack = useSnackbar();
  const mine = info.data?.mine;
  const save = async () => {
    setBusy(true); setError(null);
    try {
      await api.put('/api/approvals/delegation', { delegateEmail: email.trim(), ...(from ? { fromDate: from } : {}), untilDate: until || null });
      snack('Vertretung eingetragen'); setEdit(false); info.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const clear = async () => {
    setBusy(true); setError(null);
    try { await api.post('/api/approvals/delegation/delete'); snack('Vertretung beendet'); info.reload(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <section className="card stack" aria-labelledby="deleg-title">
      <h2 id="deleg-title" className="title-m row"><Icon name="group" /> Vertretung bei Abwesenheit</h2>
      {info.data?.forOthers.length ? (
        <div className="banner tone-info"><Icon name="info" />
          <div>Sie vertreten {info.data.forOthers.map((o) => `${o.approver_name ?? o.approver_email} (${o.active ? 'aktiv' : `ab ${fmtD(o.from_date)}`}${o.until_date ? ` bis ${fmtD(o.until_date)}` : ''})`).join(', ')} – deren Freigaben erscheinen unten mit Hinweis.</div>
        </div>
      ) : null}
      {mine && !edit ? (
        <div className="row between wrap">
          <span className="body-m">Ihre Freigaben übernimmt <strong>{mine.delegate_name ?? mine.delegate_email}</strong>
            {mine.active ? '' : ` ab ${fmtD(mine.from_date)}`}{mine.until_date ? ` bis einschließlich ${fmtD(mine.until_date)}` : ' bis auf Weiteres'}.
            {mine.active ? <span className="chip chip-inline tone-success">aktiv</span> : <span className="chip chip-inline tone-neutral">geplant</span>}</span>
          <span className="row">
            <button className="btn text small" onClick={() => { setEmail(mine.delegate_email); setFrom(mine.from_date); setUntil(mine.until_date ?? ''); setEdit(true); }}>Ändern</button>
            <button className="btn outlined small" disabled={busy} onClick={() => void clear()}>Vertretung beenden</button>
          </span>
        </div>
      ) : !edit ? (
        <div className="row between wrap">
          <span className="body-m muted">Sind Sie im Urlaub oder abwesend, kann eine Vertretung Ihre Freigaben übernehmen. Sie können in der Zeit weiterhin selbst entscheiden.</span>
          <button className="btn tonal small" onClick={() => { setEmail(''); setFrom(''); setUntil(''); setEdit(true); }}><Icon name="add" size={16} /> Vertretung eintragen</button>
        </div>
      ) : (
        <div className="stack">
          <div className="form-grid">
            <div className="field span-all"><label htmlFor="dl-mail">Dienstliche E-Mail der Vertretung</label>
              <input id="dl-mail" className="input" type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="field"><label htmlFor="dl-from">Ab (leer = heute)</label>
              <input id="dl-from" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="field"><label htmlFor="dl-until">Bis einschließlich (leer = bis auf Weiteres)</label>
              <input id="dl-until" className="input" type="date" value={until} min={from || undefined} onChange={(e) => setUntil(e.target.value)} /></div>
          </div>
          <span className="body-s muted">Bereits offene Freigaben werden der Vertretung sofort angezeigt. Nach dem Ende-Datum wird die Vertretung automatisch entfernt.</span>
          <div className="row">
            <button className="btn text" onClick={() => setEdit(false)}>Abbrechen</button>
            <button className="btn filled" disabled={busy || !email.trim()} onClick={() => void save()}>Speichern</button>
          </div>
        </div>
      )}
      <ErrorBanner error={error ?? info.error} />
    </section>
  );
}

/** Freigaben: Anfragen von Mitarbeitenden, die auf die Zustimmung der/des Vorgesetzten warten. */
export default function Approvals() {
  const snack = useSnackbar();
  const list = useApi(() => api.get<{ pending: Pending[]; decided: Decided[]; verified: boolean; waiting: number }>('/api/approvals'), []);
  const [open, setOpen] = useState<string | null>(null);
  const [decide, setDecide] = useState<{ t: Pending; approve: boolean } | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async () => {
    if (!decide) return;
    setBusy(true); setError(null);
    try {
      await api.post(`/api/approvals/${decide.t.id}/decision`, { decision: decide.approve ? 'approve' : 'reject', comment: comment.trim() });
      snack(decide.approve ? `${decide.t.number} genehmigt – geht an den Service Desk` : `${decide.t.number} abgelehnt`,
        decide.approve ? { title: 'Genehmigt', sub: `${decide.t.number} geht an den Service Desk`, quick: true } : undefined);
      setDecide(null); setComment(''); list.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  const pending = list.data?.pending ?? [];
  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="display-s">Freigaben</h1>
          <p className="muted body-l">Anfragen Ihrer Mitarbeitenden, die Ihre Zustimmung brauchen. Erst nach der Freigabe beginnt der Service Desk mit der Bearbeitung.</p>
        </div>
        <button className="btn tonal" onClick={list.reload}><Icon name="refresh" /> Aktualisieren</button>
      </div>
      <ErrorBanner error={list.error} />
      {list.data ? <VerificationCard waiting={list.data.verified ? 0 : list.data.waiting} onChange={list.reload} /> : null}
      {list.data?.verified ? <DelegationCard /> : null}

      {list.loading ? <ListSkeleton /> : !list.data?.verified ? null : pending.length === 0 ? (
        <EmptyState icon="verified" title="Keine offenen Freigaben" />
      ) : (
        <div className="approval-list">
          {pending.map((t) => {
            const fields = (t.form_schema?.fields ?? []).filter((f) => t.form_data[f.name] !== undefined && t.form_data[f.name] !== '' && t.form_data[f.name] !== null);
            const expanded = open === t.id;
            return (
              <section key={t.id} className="card stack" aria-labelledby={`ap-${t.id}`}>
                <div className="row between">
                  <div className="stack gap-sm">
                    <span className="row"><span className="mono muted">{t.number}</span><span className="chip tone-neutral">{PRIORITY_LABEL[t.priority] ?? t.priority}</span>
                      {t.on_behalf_of ? <span className="chip tone-tertiary">in Vertretung für {t.on_behalf_of}</span> : null}</span>
                    <h2 id={`ap-${t.id}`} className="title-l">{t.title}</h2>
                    <span className="muted body-m">{t.item_name ?? t.category_name} · von <strong>{t.requester_name}</strong>{t.requester_email ? ` (${t.requester_email})` : ''} · {fmtDateTime(t.created_at)}</span>
                  </div>
                </div>
                {t.beneficiaries.length > 0 ? (
                  <div className="banner tone-secondary"><Icon name="group" />
                    <div className="stack gap-sm">
                      <strong>{t.beneficiary_mode === 'department'
                        ? `Gruppenantrag für die ganze Abteilung ${t.beneficiaries[0]!.name}`
                        : `Gruppenantrag für ${t.beneficiaries.length} ${t.beneficiaries.length === 1 ? 'Person' : 'Personen'}`}</strong>
                      {t.beneficiary_mode === 'department' ? (
                        <span className="body-m">
                          {t.beneficiaries[0]!.member_count ? `ca. ${t.beneficiaries[0]!.member_count} Personen` : 'Anzahl nicht angegeben'}
                          {t.beneficiaries[0]!.include_future ? ' · auch künftige Mitglieder erhalten den Zugriff' : ''}
                          {t.beneficiaries[0]!.note ? ` · ${t.beneficiaries[0]!.note}` : ''}
                        </span>
                      ) : (
                        <span className="body-m">{t.beneficiaries.map((b) => b.name + (b.personnel_no ? ` (${b.personnel_no})` : '')).join(', ')}</span>
                      )}
                      <span className="body-s">Ihre Freigabe gilt für alle aufgeführten Personen.</span>
                    </div>
                  </div>
                ) : null}
                <button className="btn text small" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : t.id)}>
                  <Icon name="list" size={16} />{expanded ? 'Angaben ausblenden' : 'Angaben anzeigen'}
                </button>
                {expanded ? (
                  <dl className="kv">
                    {fields.map((f) => <div key={f.name} className="kv-row"><dt>{f.label}</dt><dd>{renderValue(f, t.form_data[f.name])}</dd></div>)}
                    {t.description ? <div className="kv-row"><dt>Weitere Hinweise</dt><dd className="pre">{t.description}</dd></div> : null}
                  </dl>
                ) : null}
                <div className="row">
                  <button className="btn filled" onClick={() => { setComment(''); setError(null); setDecide({ t, approve: true }); }}><Icon name="check" size={18} />Genehmigen</button>
                  <button className="btn outlined" onClick={() => { setComment(''); setError(null); setDecide({ t, approve: false }); }}><Icon name="close" size={18} />Ablehnen</button>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {list.data && list.data.decided.length > 0 ? (
        <section className="card stack" aria-labelledby="ap-done">
          <h2 id="ap-done" className="title-l">Zuletzt entschieden</h2>
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Ticket</th><th>Antragsteller/in</th><th>Entscheidung</th><th>Datum</th></tr></thead>
            <tbody>{list.data.decided.map((d) => (
              <tr key={d.id}>
                <td><span className="mono">{d.number}</span> {d.title}</td>
                <td>{d.requester_name}</td>
                <td>{d.state === 'approved' ? <span className="chip tone-success">genehmigt</span> : <span className="chip tone-error">abgelehnt</span>}{d.decided_for ? <div className="body-s muted">in Vertretung für {d.decided_for}</div> : null}{d.comment ? <div className="body-s muted">„{d.comment}“</div> : null}</td>
                <td>{fmtDateTime(d.decided_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      ) : null}

      <Dialog open={!!decide} title={decide?.approve ? 'Anfrage genehmigen' : 'Anfrage ablehnen'} onClose={() => setDecide(null)}
        actions={<>
          <button className="btn text" onClick={() => setDecide(null)}>Abbrechen</button>
          <button className={`btn ${decide?.approve ? 'filled' : 'danger'}`} disabled={busy || (!decide?.approve && comment.trim().length < 3)} onClick={() => void submit()}>
            {decide?.approve ? 'Genehmigen' : 'Ablehnen'}
          </button>
        </>}>
        {decide ? (
          <div className="stack">
            <ErrorBanner error={error} />
            <p><span className="mono">{decide.t.number}</span> · {decide.t.title}<br /><span className="muted">von {decide.t.requester_name}</span></p>
            <p className="body-m muted">
              {decide.approve
                ? 'Die Anfrage geht danach an den Service Desk. Ihr Kommentar ist für die antragstellende Person und den Support sichtbar.'
                : 'Die Anfrage wird abgelehnt und geschlossen. Die Begründung sieht die antragstellende Person.'}
            </p>
            <div className="field">
              <label htmlFor="ap-comment">{decide.approve ? 'Kommentar (optional)' : 'Begründung (Pflicht)'}</label>
              <textarea id="ap-comment" className="textarea" maxLength={1000} value={comment} autoFocus onChange={(e) => setComment(e.target.value)} />
            </div>
          </div>
        ) : null}
      </Dialog>
      <p className="body-s muted"><Link to="/tickets">Zu Ihren eigenen Tickets</Link></p>
    </>
  );
}
