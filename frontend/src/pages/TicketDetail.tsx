import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { Agent, Beneficiary, FieldDef, Priority, SiteRef, Solution, TicketDetail as TD, Approval } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { DuplicatesPanel } from '../components/Duplicates';
import { FeedbackCard, SnoozeControl, useReplyTemplates } from '../components/TicketExtras';
import { Conversation } from '../components/Conversation';
import { TicketEta } from '../components/Forecast';
import { Icon } from '../components/Icon';
import { StockAlert, StockIssueCard, TicketStockCard, useStock } from '../components/WerkbankStock';
import { useNotifications } from '../components/Notifications';
import { Dialog, ErrorBanner, PageLoader, PriorityLabel, SlaChip, StatusChip, TicketSteps, useApi, useSaver, useSnackbar } from '../components/ui';
import { fmtDate, fmtDateTime, PRIORITY_LABEL } from '../util/format';

const USER_ACTION_LABEL: Record<string, { label: string; icon: string; style: string }> = {
  withdrawn: { label: 'Anfrage zurückziehen', icon: 'undo', style: 'outlined' },
  in_progress: { label: 'Nicht gelöst – erneut öffnen', icon: 'refresh', style: 'tonal' },
};

export function renderValue(f: FieldDef, v: unknown): string {
  if (v === undefined || v === null || v === '') return '–';
  if (f.type === 'checkbox') return v ? 'Ja' : 'Nein';
  if (f.type === 'select') return f.options?.find((o) => o.value === v)?.label ?? String(v);
  if (f.type === 'date') return fmtDate(String(v));
  return String(v);
}

export default function TicketDetail({ supportView = false }: { supportView?: boolean }) {
  const { id = '' } = useParams();
  const { me } = useAuth();
  const snack = useSnackbar();
  const navigate = useNavigate();
  const detail = useApi(() => api.get<TD>(`/api/tickets/${encodeURIComponent(id)}`), [id]);
  // Bearbeiten darf nur der UHD der Ticket-Dienststelle bzw. die Administration; das entscheidet der Server je Ticket
  const support = detail.data?.support ?? null;
  const isSupport = !!support;
  const statuses = useApi(() => api.get<{ code: string; label: string }[]>('/api/statuses'), []);
  const agents = useApi(() => (isSupport ? api.get<Agent[]>('/api/support/agents') : Promise.resolve([])), [isSupport]);
  const catId = detail.data?.ticket.category_id;
  const solutions = useApi(
    () => (isSupport && catId ? api.get<Solution[]>('/api/support/solutions', { category: catId }) : Promise.resolve([])),
    [isSupport, catId],
  );

  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [pending, setPending] = useState<{ code: string; label: string } | null>(null);
  const [pendingComment, setPendingComment] = useState('');
  const [solutionId, setSolutionId] = useState('');
  const templates = useReplyTemplates(isSupport);
  // Lösungen und Vorlagen: gemeinsame und die der Dienststelle des Tickets
  const forSite = (x: { site_id: string | null }) => !x.site_id || x.site_id === detail.data?.ticket.site_id;
  // Lager der Admin-Werkbank (nur wenn gekoppelt; sonst enabled=false und nichts wird angezeigt)
  const siteId = detail.data?.ticket.site_id;
  const stock = useStock(!!support && support.stock !== 'none' && (!me.multiSite || !!siteId), me.multiSite ? siteId : undefined);
  const [stockVersion, setStockVersion] = useState(0);

  // Benachrichtigungen zu diesem Ticket als gelesen markieren; kommt während der Anzeige
  // etwas Neues hinzu (z. B. Antwort des Supports), wird das Ticket neu geladen.
  const { unreadTickets, markTicketRead } = useNotifications();
  const hasUnread = unreadTickets.has(id);
  const firstLoad = useRef(true);
  useEffect(() => {
    if (!detail.data) return;
    if (hasUnread) {
      markTicketRead(id);
      if (!firstLoad.current) detail.reload();
    }
    firstLoad.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasUnread, id, !!detail.data]);

  const labelOf = useMemo(() => {
    const m = new Map((statuses.data ?? []).map((s) => [s.code, s.label]));
    return (c: string | null) => (c ? m.get(c) ?? c : '–');
  }, [statuses.data]);

  if (detail.loading && !detail.data) return <PageLoader />;
  if (detail.error || !detail.data) return <ErrorBanner error={detail.error ?? new ApiError(404, 'Ticket nicht gefunden')} />;

  const { ticket: t, comments, events, allowedTransitions, canComment, canInternalComment, beneficiaries, viewer } = detail.data;
  const isRequester = t.requester_sub === me.sub;
  const isBeneficiaryView = viewer === 'beneficiary';
  const showSupportPanel = isSupport && (supportView || !isRequester);

  const run = async (fn: () => Promise<unknown>, okMsg: string): Promise<boolean> => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      snack(okMsg);
      detail.reload();
      return true;
    } catch (e) {
      setActionError(e);
      if (e instanceof ApiError && e.status === 409) detail.reload();
      return false;
    } finally {
      setBusy(false);
    }
  };

  const sendComment = (body: string, internal: boolean) =>
    run(() => api.post(`/api/tickets/${t.id}/comments`, { body, internal }), internal ? 'Interne Notiz gespeichert' : 'Nachricht gesendet');

  const doTransition = (code: string, withComment?: string) =>
    run(() => api.post(`/api/tickets/${t.id}/transition`, { to: code, version: t.version, ...(withComment ? { comment: withComment } : {}) }),
      `Status geändert: ${labelOf(code)}`);

  /** Angaben aus dem Formular – beim Support offen, für Anfragende eingeklappt unter dem Verlauf */
  const detailsCard = (open: boolean) => isBeneficiaryView ? null : (
    <details className="card details-card" open={open || comments.length === 0}>
      <summary><h2 className="title-l">Angaben zur Anfrage</h2><Icon name="chevron" size={20} /></summary>
      {t.anonymized ? <p className="muted">Dieses Ticket wurde gemäß Löschkonzept anonymisiert.</p> : (
        <dl className="kv">
          {(t.form_schema?.fields ?? []).filter((f) => !f.when || t.form_data[f.name] !== undefined).filter((f) => !(t.form_schema?.requireOneOf?.includes(f.name) && !t.form_data[f.name])).map((f) => (
            <div key={f.name} className="kv-row"><dt>{f.label}</dt><dd>{renderValue(f, t.form_data[f.name])}</dd></div>
          ))}
          {t.description ? <div className="kv-row"><dt>Weitere Hinweise</dt><dd className="pre">{t.description}</dd></div> : null}
        </dl>
      )}
    </details>
  );

  // „Nicht gelöst – erneut öffnen“ nur nach einer Lösung durch den UHD; bei einer Rückfrage antwortet die Person
  // über die Nachrichten (das Ticket geht dann automatisch zurück in die Bearbeitung).
  const userActions = allowedTransitions.filter((a) => isRequester && USER_ACTION_LABEL[a.code]
    && (a.code !== 'in_progress' || t.status === 'resolved'));
  const backTo = supportView ? '/support' : '/tickets';

  return (
    <>
      <nav className="breadcrumb" aria-label="Brotkrumen">
        <Link to={backTo} className="row gap-sm"><Icon name="back" size={18} /> {supportView ? 'Support-Queue' : 'Meine Tickets'}</Link>
      </nav>

      <header className="page-head">
        <div className="stack gap-sm">
          <span className="row">
            <span className="mono muted">{t.number}</span>
            <StatusChip label={t.status_label} color={t.status_color} />
            <PriorityLabel priority={t.priority} />
            {supportView ? <SlaChip t={t} /> : t.overdue ? <span className="chip tone-error"><Icon name="schedule" size={16} /> SLA überschritten</span> : null}
          </span>
          <h1 className="headline-l">{t.title}</h1>
          <span className="muted body-m">{t.category_name}{t.item_name ? ` · ${t.item_name}` : ''} · erstellt {fmtDateTime(t.created_at)}</span>
        </div>
      </header>
      {t.merged_into || t.status === 'withdrawn' || t.status === 'rejected' ? null : <TicketSteps status={t.status} />}

      {t.merged_into_number ? (
        <div className="banner tone-info" role="status"><Icon name="info" />
          <div>Dieses Ticket wurde mit <strong>{showSupportPanel && t.merged_into ? <Link to={`/support/tickets/${t.merged_into}`}>{t.merged_into_number}</Link> : t.merged_into_number}</strong> zusammengeführt und wird dort weiterbearbeitet.</div>
        </div>
      ) : null}
      {t.created_by_name ? (
        <div className="banner tone-neutral" role="status"><Icon name="support" />
          <div>{isRequester ? `${t.created_by_name} (Service Desk) hat dieses Ticket für Sie angelegt.` : `Im Auftrag angelegt von ${t.created_by_name}.`}</div>
        </div>
      ) : null}
      {t.status === 'waiting_for_user' && isRequester ? (
        <div className="banner tone-warning" role="status"><Icon name="chat" /><div><strong>Der Support hat eine Rückfrage.</strong> Bitte antworten Sie unten – das Ticket geht danach automatisch zurück in die Bearbeitung.</div></div>
      ) : null}
      {t.status === 'resolved' && isRequester ? (
        <div className="banner tone-success" role="status"><Icon name="check" /><div><strong>Ihr Anliegen wurde gelöst.</strong> Besteht das Problem weiter, öffnen Sie das Ticket bitte erneut – sonst wird es nach einigen Tagen automatisch abgeschlossen.</div></div>
      ) : null}
      {(t.status === 'resolved' || t.status === 'closed') && !t.merged_into && (isRequester || showSupportPanel) ? <FeedbackCard ticketId={t.id} status={t.status} /> : null}
      <ErrorBanner error={actionError} />

      {isBeneficiaryView ? (
        <div className="banner tone-secondary" role="status"><Icon name="group" />
          <div><strong>{t.requester_name} hat diese Anfrage für Sie gestellt.</strong> Sie sehen hier den Stand der Umsetzung.
            Rückfragen beantwortet die antragstellende Person.</div>
        </div>
      ) : null}
      {detail.data?.approval ? <ApprovalBox a={detail.data.approval} isSupport={isSupport} /> : null}

      <div className="split">
        <div className="stack">
          {userActions.length > 0 ? (
            <div className="row">
              {userActions.map((a) => {
                const ua = USER_ACTION_LABEL[a.code]!;
                return (
                  <button key={a.code} className={`btn ${ua.style}`} disabled={busy}
                    onClick={() => (a.code === 'withdrawn' ? setPending(a) : void doTransition(a.code))}>
                    <Icon name={ua.icon} size={18} /> {ua.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {beneficiaries.length > 0 ? (
            <BeneficiariesCard ticketId={t.id} list={beneficiaries} mode={t.beneficiary_mode}
              canEdit={showSupportPanel && !t.is_final && t.status !== 'waiting_for_approval'}
              ownView={isBeneficiaryView} onChanged={detail.reload} />
          ) : null}

          {showSupportPanel ? <StockAlert state={stock.data} compact /> : null}
          {showSupportPanel ? detailsCard(true) : null}
          {/* am Handy unter den Nachrichten (CSS order): Antworten ist der häufigere Schritt */}
          {showSupportPanel ? (
            <div className="stack stock-cards">
              {support?.stock === 'write' && !t.is_final ? <StockIssueCard key={`${t.id}:${siteId}`} ticketId={t.id} requesterName={t.requester_name} stock={stock.data?.sites[0]} onIssued={() => { stock.reload(); detail.reload(); setStockVersion((v) => v + 1); }} /> : null}
              {showSupportPanel && stock.data?.enabled ? <TicketStockCard ticketId={t.id} ticketNumber={t.number ?? ""} requesterName={t.requester_name} version={stockVersion} /> : null}
            </div>
          ) : null}
          <Conversation comments={comments} events={events} labelOf={labelOf}
            canComment={canComment} canInternalComment={canInternalComment}
            replyHighlight={isRequester && t.status === 'waiting_for_user'}
            closedHint={isBeneficiaryView ? null : 'Das Ticket ist abgeschlossen. Für ein neues Anliegen stellen Sie bitte eine neue Anfrage.'}
            requesterFirstName={t.requester_name.split(' ')[0] ?? t.requester_name}
            busy={busy} onSend={sendComment}
            templates={canInternalComment ? templates.data?.items.filter(forSite) : undefined}
            placeholders={{ name: t.requester_name, number: t.number, title: t.title, dueAt: t.due_at, status: t.status_label, agent: me.name, item: t.item_name }} />
          {showSupportPanel ? null : detailsCard(false)}
        </div>

        <aside className="stack sticky-side" aria-label="Ticketinformationen">
          {showSupportPanel ? (
            <section className="card stack" aria-labelledby="sp-title">
              <h2 id="sp-title" className="title-l row"><Icon name="support" /> Bearbeitung</h2>
              <div className="field">
                <label htmlFor="assignee">Zugewiesen an</label>
                <select id="assignee" className="select" value={t.assignee_sub ?? ''} disabled={busy}
                  onChange={(e) => void run(() => api.post(`/api/support/tickets/${t.id}/assign`, { assigneeSub: e.target.value || null, version: t.version }), 'Zuweisung gespeichert')}>
                  <option value="">– nicht zugewiesen –</option>
                  {(agents.data ?? []).filter((a) => !t.site_id || !a.site_ids || a.site_ids.includes(t.site_id) || a.sub === t.assignee_sub).map((a) => <option key={a.sub} value={a.sub}>{a.display_name}</option>)}
                </select>
                {t.assignee_sub !== me.sub ? (
                  <button className="btn text small" disabled={busy}
                    onClick={() => void run(() => api.post(`/api/support/tickets/${t.id}/assign`, { assigneeSub: me.sub, version: t.version }), 'Ticket übernommen')}>
                    <Icon name="person" size={18} /> Mir zuweisen
                  </button>
                ) : null}
              </div>
              <div className="field">
                <label htmlFor="prio">Priorität</label>
                <select id="prio" className="select" value={t.priority} disabled={busy}
                  onChange={(e) => void run(() => api.post(`/api/support/tickets/${t.id}/priority`, { priority: e.target.value as Priority, version: t.version }), 'Priorität geändert')}>
                  {(['critical', 'high', 'medium', 'low'] as const).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                </select>
              </div>
              <div className="stack gap-sm">
                <span className="label-l">Status ändern</span>
                <div className="row">
                  {allowedTransitions.length === 0 ? <span className="muted body-m">Keine Übergänge verfügbar</span> : allowedTransitions.map((a) => (
                    <button key={a.code} className={`btn small ${a.code === 'resolved' ? 'filled' : a.code === 'rejected' ? 'outlined' : 'tonal'}`}
                      disabled={busy} onClick={() => { setPending(a); setPendingComment(''); }}>
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
              {support?.transfer === 'write' && !t.is_final ? (
                <SiteTransfer ticketId={t.id} version={t.version} siteId={t.site_id ?? null} siteName={t.site_name ?? null}
                  onDone={(visible, name) => { if (visible) detail.reload(); else { snack(`${t.number} liegt jetzt beim UHD ${name}`); navigate('/support', { replace: true }); } }} />
              ) : null}
              {(solutions.data ?? []).some(forSite) && allowedTransitions.some((a) => a.code === 'resolved') ? (
                <div className="field">
                  <label htmlFor="sol">Standardlösung anwenden</label>
                  <div className="row">
                    <select id="sol" className="select" value={solutionId} onChange={(e) => setSolutionId(e.target.value)}>
                      <option value="">Bitte wählen …</option>
                      {solutions.data!.filter(forSite).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                    </select>
                    <button className="btn tonal" disabled={!solutionId || busy}
                      onClick={() => void run(() => api.post(`/api/support/tickets/${t.id}/apply-solution`, { solutionId, version: t.version }), 'Lösung gesendet, Ticket gelöst')}>
                      <Icon name="lightbulb" size={18} /> Anwenden
                    </button>
                  </div>
                </div>
              ) : null}
              {!t.is_final && t.status !== 'resolved' ? (
                <SnoozeControl ticketId={t.id} version={t.version} snoozedUntil={t.snoozed_until} note={t.snooze_note} onDone={detail.reload} />
              ) : null}
            </section>
          ) : null}
          {showSupportPanel && !t.is_final ? <DuplicatesPanel ticketId={t.id} version={t.version} onMerged={detail.reload} /> : null}

          <section className="card outlined stack" aria-labelledby="info-title">
            <h2 id="info-title" className="title-m">Übersicht</h2>
            <dl className="kv">
              <div className="kv-row"><dt>Status</dt><dd>{t.status_label}</dd></div>
              <div className="kv-row"><dt>Priorität</dt><dd>{PRIORITY_LABEL[t.priority]}</dd></div>
              {me.multiSite && (t.site_name || showSupportPanel) ? <div className="kv-row"><dt>Dienststelle</dt><dd>{t.site_name ?? 'noch nicht zugeordnet'}</dd></div> : null}
              <div className="kv-row"><dt>Angefragt von</dt><dd>{t.requester_name}{t.requester_email ? <><br /><span className="body-s muted">{t.requester_email}</span></> : null}</dd></div>
              <div className="kv-row"><dt>Bearbeitung</dt><dd>{t.assignee_name ?? 'Noch nicht zugewiesen'}</dd></div>
              {showSupportPanel ? <div className="kv-row"><dt>Reaktion bis</dt><dd>{fmtDateTime(t.response_due_at)}{t.first_response_at ? ' ✓' : ''}</dd></div> : null}
              {t.is_final || t.status === 'resolved' ? null : <div className="kv-row"><dt>{showSupportPanel ? 'Lösung bis' : 'Zieltermin'}</dt><dd className={t.overdue ? 'overdue' : ''}>{fmtDateTime(t.due_at)}</dd></div>}
              {!t.is_final && t.status !== 'resolved' ? <TicketEta itemId={t.catalog_item_id} createdAt={t.created_at} /> : null}
              {t.resolved_at ? <div className="kv-row"><dt>Gelöst am</dt><dd>{fmtDateTime(t.resolved_at)}</dd></div> : null}
              {t.closed_at ? <div className="kv-row"><dt>Abgeschlossen</dt><dd>{fmtDateTime(t.closed_at)}</dd></div> : null}
            </dl>
          </section>
        </aside>
      </div>

      <Dialog open={!!pending} title={pending ? (pending.code === 'withdrawn' ? 'Anfrage zurückziehen?' : `Status: ${pending.label}`) : ''}
        onClose={() => setPending(null)}
        actions={<>
          <button className="btn text" onClick={() => setPending(null)}>Abbrechen</button>
          <button className={`btn ${pending?.code === 'withdrawn' || pending?.code === 'rejected' ? 'danger' : 'filled'}`} disabled={busy || (pending?.code === 'waiting_for_user' && !pendingComment.trim())}
            onClick={() => { const p = pending!; setPending(null); void doTransition(p.code, pendingComment.trim() || undefined); }}>
            Bestätigen
          </button>
        </>}>
        {pending?.code === 'withdrawn' ? <p>Die Anfrage wird geschlossen und nicht weiter bearbeitet.</p> : (
          <div className="field">
            <label htmlFor="pc">{pending?.code === 'waiting_for_user' ? 'Rückfrage an die anfragende Person (Pflicht)' : 'Kommentar an die anfragende Person (optional)'}</label>
            <textarea id="pc" className="textarea" maxLength={5000} value={pendingComment} onChange={(e) => setPendingComment(e.target.value)} />
          </div>
        )}
      </Dialog>
    </>
  );
}

/** Ticket einer Dienststelle zuordnen oder an eine andere weitergeben (mit Rückfrage, weil es dann aus der eigenen Queue verschwinden kann). */
function SiteTransfer({ ticketId, version, siteId, siteName, onDone }: {
  ticketId: string; version: number; siteId: string | null; siteName: string | null; onDone: (visible: boolean, name: string) => void;
}) {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const sites = useApi(() => api.get<{ items: SiteRef[] }>('/api/sites'), []);
  const s = useSaver();
  const targets = (sites.data?.items ?? []).filter((x) => x.id !== siteId);
  if (!me.multiSite || !targets.length) return null;
  const target = targets.find((x) => x.id === to);
  const keeps = me.seesAllSites || me.viewSites.some((x) => x.id === to);
  const submit = () => {
    if (!target) return;
    let visible = true;
    void s.save(async () => { visible = (await api.post<{ visible: boolean }>(`/api/support/tickets/${ticketId}/site`, { siteId: to, version })).visible; },
      siteId ? 'Ticket weitergegeben' : 'Dienststelle zugeordnet', () => { setOpen(false); onDone(visible, target.name); });
  };
  return (
    <div className="stack gap-sm">
      <span className="label-l">Dienststelle</span>
      <div className="row between wrap">
        <span>{siteName ?? 'noch nicht zugeordnet'}</span>
        <button className="btn tonal small" onClick={() => { setTo(targets.length === 1 ? targets[0]!.id : ''); s.setError(null); setOpen(true); }}>
          <Icon name="building" size={18} /> {siteId ? 'Weitergeben' : 'Zuordnen'}
        </button>
      </div>
      <Dialog open={open} title={siteId ? 'An andere Dienststelle weitergeben' : 'Dienststelle zuordnen'} onClose={() => setOpen(false)}
        actions={<>
          <button className="btn text" onClick={() => setOpen(false)}>Abbrechen</button>
          <button className="btn filled" disabled={s.busy || !target} onClick={submit}>{siteId ? 'Weitergeben' : 'Zuordnen'}</button>
        </>}>
        <ErrorBanner error={s.error} />
        <div className="field">
          <label htmlFor="site-to">Neue Dienststelle</label>
          <select id="site-to" className="select" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Bitte wählen …</option>
            {targets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </div>
        <p className="body-m muted">{target && !keeps
          ? `Danach sieht nur noch der UHD ${target.name} das Ticket. Sie verlieren den Zugriff, die Zuweisung wird aufgehoben.`
          : 'Wer das Ticket an der neuen Dienststelle nicht mehr sehen darf, verliert Zugriff und Zuweisung.'} Der Verlauf und interne Notizen gehen mit.</p>
      </Dialog>
    </div>
  );
}

/** Stand der Freigabe durch Vorgesetzte – für Antragsteller/in und Support. */
function ApprovalBox({ a, isSupport }: { a: Approval; isSupport: boolean }) {
  if (a.state === 'pending') {
    return (
      <div className={`banner ${isSupport && a.approver_verification !== 'approved' ? 'tone-warning' : 'tone-secondary'}`} role="status"><Icon name="verified" />
        <div>
          <strong>Wartet auf Freigabe durch {a.approver_name ? `${a.approver_name} (${a.approver_email})` : a.approver_email}.</strong>{' '}
          {!a.approver_has_account
            ? 'Die Person war noch nicht im Portal angemeldet – sobald sie sich anmeldet, sieht sie die Anfrage.'
            : a.approver_verification === 'approved'
              ? 'Die Anfrage liegt dort im Portal unter „Freigaben“.'
              : isSupport
                ? ({
                    requested: 'Die Person hat die Freischaltung als Abteilungsleitung beantragt, ist aber noch nicht freigeschaltet – sie kann noch nicht entscheiden. Bitte unter „Konten“ prüfen.',
                    rejected: 'Die Freischaltung als Abteilungsleitung wurde abgelehnt – die Person kann nicht entscheiden.',
                    revoked: 'Die Freischaltung als Abteilungsleitung wurde entzogen – die Person kann nicht entscheiden.',
                  } as Record<string, string>)[a.approver_verification ?? ''] ?? 'Die Person ist nicht als Abteilungsleitung freigeschaltet und kann noch nicht entscheiden – sie muss die Freischaltung unter „Freigaben“ beantragen.'
                : 'Die Anfrage liegt dort im Portal; entscheiden kann die Person, sobald sie als Abteilungsleitung freigeschaltet ist.'}
          {isSupport ? ' Alternativ Freigabe telefonisch/schriftlich einholen und den Status setzen (wird als „durch Support“ vermerkt).' : ''}
          {isSupport && a.approver_has_account && a.approver_verification !== 'approved'
            ? <> <Link to="/konten">Zu den Freischaltungen</Link></> : null}
        </div>
      </div>
    );
  }
  const ok = a.state === 'approved';
  const recent = a.decided_by_first_seen && a.decided_at
    && new Date(a.decided_at).getTime() - new Date(a.decided_by_first_seen).getTime() < 14 * 86_400_000;
  return (
    <div className={`banner ${ok ? 'tone-success' : 'tone-error'}`} role="status"><Icon name={ok ? 'check' : 'close'} />
      <div>
        <strong>Freigabe {ok ? 'erteilt' : 'abgelehnt'}</strong>{' '}
        {a.decided_via === 'support'
          ? `– durch den Support gesetzt (Freigabe von ${a.approver_email} außerhalb des Portals eingeholt)`
          : `von ${a.decided_by_name ?? a.approver_email}`}
        {a.decided_at ? `, ${fmtDateTime(a.decided_at)}` : ''}.
        {a.comment ? <div className="body-m">„{a.comment}“</div> : null}
        {isSupport && a.decided_via === 'approver' ? (
          <div className="body-s">
            Konto <span className="mono">{a.decided_by_username}</span> ({a.approver_email})
            {recent ? <span className="chip tone-warning chip-inline">Konto erst kurz vor der Freigabe erstmals angemeldet – ggf. Rückruf</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Gruppenantrag: Liste der Personen bzw. die Abteilung mit Umsetzungsstand. Der Support hakt ab. */
function BeneficiariesCard({ ticketId, list, mode, canEdit, ownView, onChanged }: {
  ticketId: string; list: Beneficiary[]; mode: string; canEdit: boolean; ownView: boolean; onChanged: () => void;
}) {
  const snack = useSnackbar();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const done = list.filter((b) => b.done_at).length;
  const pct = list.length ? Math.round((done / list.length) * 100) : 0;

  const mark = async (body: { ids?: string[]; all?: true; done: boolean }, msg: string) => {
    setBusy(true); setError(null);
    try {
      await api.post(`/api/support/tickets/${ticketId}/beneficiaries`, body);
      snack(msg);
      onChanged();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  const title = ownView ? 'Ihr Eintrag' : mode === 'department' ? 'Gruppenantrag: ganze Abteilung' : `Gruppenantrag: ${list.length} ${list.length === 1 ? 'Person' : 'Personen'}`;
  return (
    <section className="card stack" aria-labelledby="ben-title">
      <div className="row between">
        <h2 id="ben-title" className="title-l row gap-sm"><Icon name="group" /> {title}</h2>
        {!ownView && list.length > 1 ? <span className="body-m muted">{done} von {list.length} umgesetzt</span> : null}
      </div>
      {!ownView && list.length > 1 ? (
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={list.length} aria-valuenow={done}
          aria-label="Fortschritt der Umsetzung"><span style={{ width: `${pct}%` }} /></div>
      ) : null}
      <ErrorBanner error={error} />
      <ul className="ben-list">
        {list.map((b) => (
          <li key={b.id} className={`ben-row ${b.done_at ? 'done' : ''}`}>
            {canEdit ? (
              <input type="checkbox" checked={!!b.done_at} disabled={busy} aria-label={`${b.name} als umgesetzt markieren`}
                onChange={(e) => void mark({ ids: [b.id], done: e.target.checked }, e.target.checked ? `${b.name}: umgesetzt` : `${b.name}: wieder offen`)} />
            ) : (
              <Icon name={b.done_at ? 'check' : 'schedule'} size={20} />
            )}
            <span className="stack gap-xs">
              <span className="ben-name body-l">{b.name}</span>
              <span className="body-s muted">
                {b.kind === 'department' ? (
                  <>Abteilung{b.member_count ? ` · ca. ${b.member_count} Personen` : ''}{b.include_future ? ' · inkl. künftiger Mitglieder (Abteilungsgruppe)' : ''}{b.note ? ` · ${b.note}` : ''}</>
                ) : (
                  <>{[b.personnel_no ? `PNr. ${b.personnel_no}` : null, b.email].filter(Boolean).join(' · ')}
                    {!ownView && b.email && !b.has_account ? ' · noch kein Portal-Konto' : ''}</>
                )}
              </span>
            </span>
            <span className="body-s muted">{b.done_at ? `umgesetzt ${fmtDate(b.done_at)}${b.done_by_name && !ownView ? ` · ${b.done_by_name}` : ''}` : 'offen'}</span>
          </li>
        ))}
      </ul>
      {canEdit && list.length > 1 ? (
        <div className="row">
          <button className="btn tonal small" disabled={busy || done === list.length} onClick={() => void mark({ all: true, done: true }, 'Alle Einträge umgesetzt')}>
            <Icon name="done_all" size={18} /> Alle als umgesetzt markieren
          </button>
          {done > 0 ? (
            <button className="btn text small" disabled={busy} onClick={() => void mark({ all: true, done: false }, 'Alle Einträge wieder offen')}>
              <Icon name="undo" size={18} /> Alle zurücksetzen
            </button>
          ) : null}
        </div>
      ) : null}
      {canEdit && done === list.length && list.length > 0 ? (
        <div className="banner tone-success" role="status"><Icon name="check" />Alles umgesetzt – das Ticket kann jetzt auf „Gelöst“ gesetzt werden.</div>
      ) : null}
    </section>
  );
}
