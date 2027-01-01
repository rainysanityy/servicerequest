import {
  Component, createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';
import type { ColorRole, TicketListItem } from '../api/types';
import { Leaving } from '../motion';
import { leave, still } from '../motion/motion';
import { categoryColor, fmtRelative, PRIORITY_LABEL } from '../util/format';
import { Icon } from './Icon';
import { Success, type Win } from './Success';
import { UnreadDot } from './Notifications';

/* ---------------------------------------------------------------- Status-Chip */
export function StatusChip({ label, color }: { label: string; color: ColorRole }) {
  return <span className={`chip status tone-${color}`}>{label}</span>;
}

export function PriorityLabel({ priority }: { priority: string }) {
  return (
    <span className={`prio ${priority}`}>
      {priority === 'critical' || priority === 'high' ? <Icon name="bolt" size={16} /> : null}
      {PRIORITY_LABEL[priority] ?? priority}
    </span>
  );
}

/* ---------------------------------------------------------------- SLA-Ampel */
function fmtDuration(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} T ${h % 24} h` : `${d} T`;
}

/** Minütlicher Takt, damit Restzeiten ohne Neuladen aktuell bleiben. */
const minuteListeners = new Set<(n: number) => void>();
let minuteTimer: number | undefined;
function useMinuteTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    minuteListeners.add(setNow);
    if (minuteTimer === undefined) {
      minuteTimer = window.setInterval(() => { const n = Date.now(); minuteListeners.forEach((l) => l(n)); }, 60_000);
    }
    return () => {
      minuteListeners.delete(setNow);
      if (!minuteListeners.size && minuteTimer !== undefined) { window.clearInterval(minuteTimer); minuteTimer = undefined; }
    };
  }, []);
  return now;
}

export type SlaState = { level: 'ok' | 'warn' | 'late'; text: string; title: string } | null;

/** Ampel: rot ab 80 % verbrauchter Zeit oder überfällig, gelb ab 50 %, sonst grün. */
export function slaState(t: Pick<TicketListItem, 'is_final' | 'status' | 'created_at' | 'response_due_at' | 'due_at' | 'first_response_at'>, now: number): SlaState {
  if (t.is_final || t.status === 'resolved') return null;
  const reaction = !t.first_response_at && t.response_due_at;
  const target = reaction ? t.response_due_at : t.due_at;
  if (!target) return null;
  const kind = reaction ? 'Reaktion' : 'Lösung';
  const due = new Date(target).getTime();
  const start = new Date(t.created_at).getTime();
  const left = due - now;
  const dueText = new Date(target).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  if (left <= 0) return { level: 'late', text: `${kind} überfällig seit ${fmtDuration(-left)}`, title: `${kind} fällig war ${dueText}` };
  const used = due > start ? (now - start) / (due - start) : 1;
  return { level: used >= 0.8 ? 'late' : used >= 0.5 ? 'warn' : 'ok', text: `${kind} noch ${fmtDuration(left)}`, title: `${kind} fällig ${dueText} (${Math.round(used * 100)} % der Zeit verbraucht)` };
}

/** Prognose aus /api/support/sla-risk: Wahrscheinlichkeit, die laufende Frist zu reißen. */
export interface SlaRisk { risk: number; phase: 'response' | 'resolution'; basis: string; n: number }
const BASIS_TEXT: Record<string, string> = {
  item: 'gleicher Katalogeintrag', category: 'gleiche Kategorie', priority: 'gleiche Priorität', all: 'alle Tickets',
};
/** Ab diesem Risiko erscheint der Hinweis „Frist gefährdet“. */
export const RISK_THRESHOLD = 0.6;

export function SlaChip({ t, risk }: { t: Parameters<typeof slaState>[0]; risk?: SlaRisk }) {
  const now = useMinuteTick();
  const s = slaState(t, now);
  if (!s) return null;
  const icon = s.level === 'late' ? 'warning' : s.level === 'warn' ? 'schedule' : 'check';
  const pct = risk ? Math.round(risk.risk * 100) : 0;
  return (
    <>
      <span className={`sla-chip sla-${s.level}`} title={s.title}>
        <Icon name={icon} size={14} />{s.text}
      </span>
      {risk && risk.risk >= RISK_THRESHOLD && s.level !== 'late' ? (
        <span className="sla-chip sla-risk" title={`Prognose: Von ${risk.n} vergleichbaren erledigten Tickets (${BASIS_TEXT[risk.basis] ?? risk.basis}) hätten in dieser Lage etwa ${pct} % die ${risk.phase === 'response' ? 'Reaktionsfrist' : 'Lösungsfrist'} gerissen.`}>
          <Icon name="trending" size={14} />Frist gefährdet ({pct} %)
        </span>
      ) : null}
    </>
  );
}

/* ---------------------------------------------------------------- Skeleton */
export function Skeleton({ height = 20, width = '100%', radius }: { height?: number; width?: number | string; radius?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Maße per CSSOM setzen (CSP-konform)
    if (!ref.current) return;
    ref.current.style.height = `${height}px`;
    ref.current.style.width = typeof width === 'number' ? `${width}px` : width;
    if (radius !== undefined) ref.current.style.borderRadius = `${radius}px`;
  }, [height, width, radius]);
  return <div ref={ref} className="skeleton" aria-hidden="true" />;
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="stack" role="status" aria-label="Wird geladen">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={76} radius={20} />
      ))}
    </div>
  );
}

export function PageLoader({ label = 'Wird geladen …' }: { label?: string }) {
  return (
    <div className="loader-wavy" role="status" aria-live="polite">
      <div className="stack">
        <div className="progress-linear" />
        <span className="muted">{label}</span>
      </div>
    </div>
  );
}

export function EmptyState({ icon = 'inbox', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={48} />
      <p className="title-l">{title}</p>
      {children}
    </div>
  );
}

export function ErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ApiError ? error.message : 'Unerwarteter Fehler. Bitte erneut versuchen.';
  return (
    <div className="banner tone-error" role="alert">
      <Icon name="warning" />
      <div>
        <strong>{msg}</strong>
        {error instanceof ApiError && error.issues.length > 0 ? (
          <ul className="body-m">{error.issues.map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul>
        ) : null}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Ticketzeile */
const PROGRESS_STEP: Record<string, number> = {
  new: 1, in_progress: 2, waiting_for_user: 2, waiting_for_approval: 2, resolved: 3, closed: 4, rejected: 4,
};
const PROGRESS_LABELS = ['Eingegangen', 'In Bearbeitung', 'Gelöst', 'Geschlossen'];
/** Fortschritt in vier Schritten (Status steht zusätzlich als Text daneben). */
export function TicketProgress({ status }: { status: string }) {
  const step = PROGRESS_STEP[status] ?? 1;
  const waiting = status === 'waiting_for_user' || status === 'waiting_for_approval';
  return (
    <span className={`t-progress${waiting ? ' waiting' : ''}`} role="img"
      aria-label={`Fortschritt: Schritt ${step} von 4 (${PROGRESS_LABELS[step - 1]})`}>
      {PROGRESS_LABELS.map((l, i) => <span key={l} className={i < step - 1 ? 'done' : i === step - 1 ? 'done current' : ''} />)}
    </span>
  );
}

/** Fortschritt mit Beschriftung für die Ticketseite. */
export function TicketSteps({ status }: { status: string }) {
  const step = PROGRESS_STEP[status] ?? 1;
  const waiting = status === 'waiting_for_user' || status === 'waiting_for_approval';
  return (
    <ol className={`t-steps${waiting ? ' waiting' : ''}`} aria-label="Fortschritt">
      {PROGRESS_LABELS.map((l, i) => {
        const state = i < step - 1 ? 'done' : i === step - 1 ? 'current' : 'todo';
        return (
          <li key={l} className={state} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="t-steps-bar" aria-hidden="true" />
            <span className="t-steps-label">{state === 'current' && waiting ? (status === 'waiting_for_user' ? 'Wartet auf Sie' : 'Wartet auf Freigabe') : l}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function TicketRow({ t, to, showRequester, risk }: { t: TicketListItem; to: string; showRequester?: boolean; risk?: SlaRisk }) {
  return (
    <Link className="list-item" to={to}>
      <span className={`avatar ${t.overdue ? 'tone-error' : categoryColor(t.category_id)}`} aria-hidden="true">
        <Icon name={t.icon} size={20} />
      </span>
      <span className="stack">
        <span className="title-m row gap-sm"><UnreadDot ticketId={t.id} />{t.title}</span>
        <span className="meta">
          <span className="mono">{t.number}</span>
          <span>{t.item_name ?? t.category_name}</span>
          {showRequester ? <span>von {t.requester_name}</span> : null}
          <span>aktualisiert {fmtRelative(t.updated_at)}</span>
          {showRequester ? <span>{t.assignee_name ? `→ ${t.assignee_name}` : 'nicht zugewiesen'}</span> : null}
          {t.beneficiary_mode === 'department' ? <span className="row gap-sm"><Icon name="group" size={16} />Abteilung</span>
            : t.beneficiary_mode === 'persons' ? <span className="row gap-sm"><Icon name="group" size={16} />{t.beneficiary_count} {t.beneficiary_count === 1 ? 'Person' : 'Personen'}</span> : null}
          {showRequester && t.snoozed_until && new Date(t.snoozed_until).getTime() > Date.now()
            ? <span className="sla-chip snooze-chip" title={t.snooze_note ?? undefined}><Icon name="history" size={14} />zurückgestellt bis {new Date(t.snoozed_until).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span> : null}
          {t.found_in ? <span className="row gap-sm"><Icon name="search" size={16} />{t.found_in === 'message' ? 'Treffer in einer Nachricht' : 'Treffer in den Angaben'}</span> : null}
          {showRequester ? <SlaChip t={t} risk={risk} /> : t.overdue ? <span className="overdue">SLA überschritten</span> : null}
        </span>
        <TicketProgress status={t.status} />
      </span>
      <span className="row">
        {showRequester ? <PriorityLabel priority={t.priority} /> : null}
        <StatusChip label={t.status_label} color={t.status_color} />
        <Icon name="chevron" />
      </span>
    </Link>
  );
}

/* ---------------------------------------------------------------- Segmented */
export function Segmented<T extends string>({
  value, onChange, options, label,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: string }[]; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.icon ? <Icon name={o.icon} size={18} /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="row between" aria-label="Seitennavigation">
      <span className="muted body-m">{total} Einträge · Seite {page} von {pages}</span>
      <span className="row">
        <button className="btn outlined small" disabled={page <= 1} onClick={() => onPage(page - 1)}>Zurück</button>
        <button className="btn outlined small" disabled={page >= pages} onClick={() => onPage(page + 1)}>Weiter</button>
      </span>
    </nav>
  );
}

/* ---------------------------------------------------------------- Dialog */
const closing = (d: HTMLElement) => leave(d, 'translateY(12px) scale(.95)', { modal: true });
/** Nimmt das Abbild zum Ausblenden, bevor der Inhalt wechselt: sonst steht dort kurz der Text des schon zurückgesetzten Fensters. */
class BeforeClose extends Component<{ open: boolean; run: () => void }> {
  override getSnapshotBeforeUpdate(prev: { open: boolean }) { if (prev.open && !this.props.open) this.props.run(); return null; }
  override componentDidUpdate() { /* React verlangt sie zu getSnapshotBeforeUpdate */ }
  override render() { return null; }
}
export function Dialog({ open, title, children, onClose, actions, closeOnBackdrop = false }: {
  open: boolean; title: string; children: ReactNode; onClose: () => void; actions: ReactNode;
  /** Klick neben das Fenster schließt es (nur für reine Infofenster – Formulare verlieren sonst Eingaben) */
  closeOnBackdrop?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Eigene ID je Dialog: mehrere Dialoge (oder eine gleichnamige Überschrift) auf einer Seite sonst mit falschem Namen
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      // Ein Fenster löst ein anderes ab: der abgedunkelte Hintergrund bleibt stehen, statt kurz aufzuhellen
      const before = document.querySelector('dialog.motion-ghost');
      before?.classList.add('swap');
      d.classList.toggle('swap', !!before);
      d.showModal();
      // Der Browser fokussiert das erste bedienbare Element – ohne eigenes Eingabefeld ist das oft ein Knopf
      // ganz unten (z. B. „Schließen“), und lange Inhalte stehen dann am Ende. Dann oben beginnen.
      const f = document.activeElement;
      if (!f || f === d || f.closest('.dialog-actions')) {
        d.focus();
        d.scrollTop = 0;
        d.querySelector<HTMLElement>('.dialog-body')?.scrollTo({ top: 0 });
      }
    }
    if (!open && d.open) d.close();
  }, [open]);
  // Fenster, die mit ihrem Bauteil verschwinden, blenden ebenso aus
  useLayoutEffect(() => { const d = ref.current; return () => { if (d?.open) closing(d); }; }, []);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} tabIndex={-1} onClose={onClose} onCancel={onClose}
      onClick={closeOnBackdrop ? (e) => { if (e.target === e.currentTarget) onClose(); } : undefined}>
      <BeforeClose open={open} run={() => { if (ref.current?.open) closing(ref.current); }} />
      <div className="dialog-head">
        <h2 id={titleId} className="headline-s">{title}</h2>
        <button type="button" className="icon-btn dialog-close" onClick={onClose} aria-label="Schließen" title="Schließen (Esc)">
          <Icon name="close" size={20} />
        </button>
      </div>
      <div className="stack">{children}</div>
      <div className="dialog-actions">{actions}</div>
    </dialog>
  );
}

/* ---------------------------------------------------------------- Snackbar */
interface Snack { id: number; text: string; error?: boolean }
/** Meldung unten; mit `true` als Fehler, mit einem Win als Erfolgsanimation in der Bildmitte. */
export type Snackbar = (text: string, as?: boolean | Win) => void;
const SnackCtx = createContext<Snackbar>(() => undefined);

export function SnackbarProvider({ children }: { children: ReactNode }) {
  const [snacks, setSnacks] = useState<Snack[]>([]);
  const [win, setWin] = useState<{ id: number; win: Win } | null>(null);
  const show = useCallback<Snackbar>((text, as = false) => {
    const id = Date.now() + Math.random(), error = as === true;
    if (typeof as === 'object' && !still()) { setWin({ id, win: as }); return; }
    setSnacks((s) => [...s.slice(-2), { id, text, error }]);
    window.setTimeout(() => setSnacks((s) => s.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <SnackCtx.Provider value={show}>
      {children}
      <div className="snackbar-host" role="status" aria-live="polite">
        {snacks.map((s) => (
          <Leaving key={s.id} className={`snackbar ${s.error ? 'error' : ''}`} to="translateY(16px) scale(.94)">
            <Icon name={s.error ? 'warning' : 'check'} size={20} />
            <span>{s.text}</span>
          </Leaving>
        ))}
      </div>
      <div aria-live="polite">{win ? <Success key={win.id} win={win.win} onDone={() => setWin((w) => (w?.id === win.id ? null : w))} /> : null}</div>
    </SnackCtx.Provider>
  );
}
export const useSnackbar = () => useContext(SnackCtx);

/* ---------------------------------------------------------------- Datenhook */
export function useApi<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    loader()
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1), setData };
}

/** Speichern mit Ladezustand, Fehler und Erfolgsmeldung (Admin-Formulare). */
export function useSaver() {
  const snack = useSnackbar();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = async (fn: () => Promise<unknown>, msg: string, after?: () => void) => {
    setBusy(true); setError(null);
    try { await fn(); snack(msg); after?.(); return true; } catch (e) { setError(e); return false; } finally { setBusy(false); }
  };
  return { busy, error, save, setError };
}
