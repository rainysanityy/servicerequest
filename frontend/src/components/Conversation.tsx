import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Comment, TicketEvent } from '../api/types';
import { fillPlaceholders } from '../util/placeholders';
import { fmtDateTime, initials, PRIORITY_LABEL } from '../util/format';
import { Icon } from './Icon';
import { fmtSnooze } from './TicketExtras';

/**
 * Nachrichten & Verlauf eines Tickets als übersichtlicher Chat:
 * Tagestrenner, Nachrichten mit Absender und Uhrzeit (eigene rechts), Statusereignisse als kompakte Zeilen,
 * interne Notizen deutlich markiert, ältere Einträge eingeklappt, Filter „Nur Nachrichten“.
 * Eingabe unten mit Umschalter Antwort/Interne Notiz (Support), Vorlagen und Strg+Enter.
 */

const EVENT_TEXT: Record<string, (e: TicketEvent, label: (c: string | null) => string) => string> = {
  created: () => 'Ticket erstellt',
  status: (e, l) => `Status: ${l(e.to_value)}`,
  priority: (e) => `Priorität: ${PRIORITY_LABEL[e.to_value ?? ''] ?? e.to_value}`,
  assigned: (e) => (e.to_value ? 'Bearbeitung übernommen' : 'Zuweisung aufgehoben'),
  withdrawn: () => 'Anfrage zurückgezogen',
  solution: (e) => `Standardlösung: ${e.to_value ?? ''}`,
  approval: (e) => (e.to_value === 'requested' ? 'Freigabe angefordert' : e.to_value === 'approved' ? 'Freigabe erteilt' : 'Freigabe abgelehnt'),
  beneficiary: (e) => `Gruppenantrag: ${e.to_value ?? ''} umgesetzt`,
  merged: (e) => (e.from_value ? `Duplikat ${e.from_value} zusammengeführt` : `Zusammengeführt mit ${e.to_value ?? ''}`),
  site: (e) => (e.from_value ? `Weitergegeben: ${e.from_value} → ${e.to_value ?? ''}` : `Dienststelle: ${e.to_value ?? ''}`),
  snoozed: (e) => (e.to_value ? `Wiedervorlage bis ${fmtSnooze(e.to_value)}` : e.from_value === 'due' ? 'Wiedervorlage fällig' : 'Wiedervorlage aufgehoben'),
};
const EVENT_ICON: Record<string, string> = {
  created: 'add', status: 'refresh', priority: 'bolt', assigned: 'person', withdrawn: 'undo', solution: 'lightbulb',
  approval: 'verified', beneficiary: 'group', merged: 'copy', site: 'building', snoozed: 'schedule',
};
const AUTHOR_LABEL: Record<string, string> = { user: '', 'first-level': 'Service Desk', admin: 'Service Desk', system: 'System' };

type Item =
  | { kind: 'c'; at: string; c: Comment }
  | { kind: 'e'; at: string; e: TicketEvent };

function dayKey(iso: string): string { return new Date(iso).toDateString(); }
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date(); const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Heute';
  if (d.toDateString() === y.toDateString()) return 'Gestern';
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}
const hm = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** so viele Einträge sind zu Beginn sichtbar; ältere über „Ältere Einträge anzeigen“ */
const VISIBLE = 12;

export interface ConversationProps {
  comments: Comment[];
  events: TicketEvent[];
  labelOf: (c: string | null) => string;
  canComment: boolean;
  canInternalComment: boolean;
  /** Text über dem Eingabefeld, z. B. „Ihre Antwort“ bei Rückfrage */
  replyHighlight?: boolean;
  closedHint?: string | null;
  requesterFirstName: string;
  busy: boolean;
  onSend: (body: string, internal: boolean) => Promise<boolean>;
  templates?: { id: string; title: string; body: string }[];
  placeholders: Parameters<typeof fillPlaceholders>[1];
}

export function Conversation(p: ConversationProps) {
  const [onlyMessages, setOnlyMessages] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const items: Item[] = useMemo(() => [
    ...p.comments.map((c) => ({ kind: 'c' as const, at: c.created_at, c })),
    ...p.events.filter((e) => e.event_type !== 'comment').map((e) => ({ kind: 'e' as const, at: e.created_at, e })),
  ].sort((a, b) => a.at.localeCompare(b.at)), [p.comments, p.events]);

  const filtered = onlyMessages ? items.filter((i) => i.kind === 'c') : items;
  const hidden = showAll ? 0 : Math.max(0, filtered.length - VISIBLE);
  const visible = filtered.slice(hidden);
  const msgCount = p.comments.length;

  return (
    <section className="card conv" aria-labelledby="conv-title">
      <header className="conv-head">
        <h2 id="conv-title" className="title-l">Nachrichten</h2>
        <span className="chip tone-neutral">{msgCount} {msgCount === 1 ? 'Nachricht' : 'Nachrichten'}</span>
        <span className="grow" />
        <div className="segmented small" role="group" aria-label="Anzeige">
          <button type="button" aria-pressed={!onlyMessages} onClick={() => setOnlyMessages(false)}>Mit Verlauf</button>
          <button type="button" aria-pressed={onlyMessages} onClick={() => setOnlyMessages(true)}>Nur Nachrichten</button>
        </div>
      </header>

      {hidden > 0 ? (
        <button type="button" className="conv-more" onClick={() => setShowAll(true)}>
          <Icon name="history" size={18} /> {hidden} ältere {hidden === 1 ? 'Eintrag' : 'Einträge'} anzeigen
        </button>
      ) : null}

      {visible.length === 0 ? (
        <p className="conv-empty muted">{onlyMessages ? 'Noch keine Nachrichten.' : 'Noch keine Einträge.'}</p>
      ) : (
        <ol className="conv-list" aria-live="polite">
          {visible.map((item, idx) => {
            const prev = visible[idx - 1];
            const newDay = !prev || dayKey(prev.at) !== dayKey(item.at);
            // aufeinanderfolgende Nachrichten derselben Person innerhalb von 10 Minuten zusammenfassen
            const grouped = !newDay && prev?.kind === 'c' && item.kind === 'c' && prev.c.author_name === item.c.author_name
              && prev.c.internal === item.c.internal && new Date(item.at).getTime() - new Date(prev.at).getTime() < 600_000;
            return (
              <li key={item.kind === 'c' ? `c${item.c.id}` : `e${idx}${item.at}`} className="conv-li">
                {newDay ? <div className="conv-day" role="separator"><span>{dayLabel(item.at)}</span></div> : null}
                {item.kind === 'c' ? <Message c={item.c} grouped={grouped} /> : (
                  <div className="conv-event">
                    <Icon name={EVENT_ICON[item.e.event_type] ?? 'info'} size={16} />
                    <span>{(EVENT_TEXT[item.e.event_type] ?? (() => item.e.event_type))(item.e, p.labelOf)}</span>
                    {item.e.actor_name ? <span className="muted">· {item.e.actor_name}</span> : null}
                    <time className="muted" dateTime={item.at} title={fmtDateTime(item.at)}>{hm(item.at)}</time>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {p.canComment ? <Composer {...p} /> : p.closedHint ? <p className="conv-closed muted"><Icon name="lock" size={18} /> {p.closedHint}</p> : null}
    </section>
  );
}

function Message({ c, grouped }: { c: Comment; grouped: boolean }) {
  const role = AUTHOR_LABEL[c.author_role] ?? '';
  return (
    <article className={`msg${c.mine ? ' mine' : ''}${c.internal ? ' internal' : ''}${grouped ? ' grouped' : ''}`}
      aria-label={`${c.internal ? 'Interne Notiz' : 'Nachricht'} von ${c.author_name}, ${fmtDateTime(c.created_at)}`}>
      {grouped ? <span className="msg-avatar spacer" aria-hidden="true" /> : (
        <span className={`msg-avatar${c.author_role === 'user' ? '' : ' desk'}`} aria-hidden="true">{initials(c.author_name)}</span>
      )}
      <div className="msg-col">
        {grouped ? null : (
          <div className="msg-meta">
            <strong>{c.mine ? 'Sie' : c.author_name}</strong>
            {role ? <span className="msg-role">{role}</span> : null}
            {c.internal ? <span className="msg-tag"><Icon name="lock" size={14} /> Interne Notiz – nur für den Support</span> : null}
            <time dateTime={c.created_at} title={fmtDateTime(c.created_at)}>{hm(c.created_at)}</time>
          </div>
        )}
        <div className="msg-bubble">{c.body}</div>
      </div>
    </article>
  );
}

function Composer(p: ConversationProps) {
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const lastTemplate = useRef<string | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  // Feld wächst mit dem Text (bis 12 Zeilen), CSP-konform über CSSOM
  useEffect(() => {
    const el = ta.current; if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, 320)}px`;
  }, [text]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || p.busy) return;
    if (await p.onSend(text.trim(), internal)) { setText(''); lastTemplate.current = null; setInternal(false); }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); }
  };
  const pickTemplate = (id: string) => {
    const tpl = p.templates?.find((x) => x.id === id);
    if (!tpl) return;
    const filled = fillPlaceholders(tpl.body, p.placeholders);
    const prev = lastTemplate.current;
    const replace = !text.trim() || (prev !== null && text.trim() === prev.trim());
    setText(replace ? filled : `${text.trimEnd()}\n\n${filled}`);
    lastTemplate.current = filled;
    setInternal(false);
    ta.current?.focus();
  };
  const isTemplateOnly = !!text && lastTemplate.current !== null && text.trim() === lastTemplate.current.trim();

  return (
    <form className={`composer${internal ? ' internal' : ''}${p.replyHighlight ? ' highlight' : ''}`} onSubmit={send}>
      {p.canInternalComment ? (
        <div className="composer-bar">
          <div className="segmented small" role="group" aria-label="Art der Nachricht">
            <button type="button" aria-pressed={!internal} onClick={() => setInternal(false)}><Icon name="send" size={16} /> Antwort an {p.requesterFirstName}</button>
            <button type="button" aria-pressed={internal} onClick={() => setInternal(true)}><Icon name="lock" size={16} /> Interne Notiz</button>
          </div>
          {p.templates && p.templates.length > 0 && !internal ? (
            <select className="select small" aria-label="Antwortvorlage einfügen" value="" onChange={(e) => pickTemplate(e.target.value)}>
              <option value="">Vorlage einfügen …</option>
              {p.templates.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          ) : null}
          {isTemplateOnly ? <button type="button" className="btn text small" onClick={() => { setText(''); lastTemplate.current = null; }}>Vorlage entfernen</button> : null}
        </div>
      ) : null}
      <label htmlFor="comment" className="sr-only">{internal ? 'Interne Notiz' : 'Nachricht'}</label>
      <textarea id="comment" ref={ta} className="composer-input" rows={3} maxLength={5000} value={text}
        onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
        placeholder={internal ? 'Interne Notiz – nur für den Support sichtbar …'
          : p.replyHighlight ? 'Ihre Antwort auf die Rückfrage …' : p.canInternalComment ? `Nachricht an ${p.requesterFirstName} …` : 'Nachricht an den Service Desk …'} />
      <div className="composer-foot">
        <span className="body-s muted">{internal ? 'Nur für UHD und Administration sichtbar.' : `${mac ? '⌘' : 'Strg'}+Enter zum Senden`}</span>
        <button className="btn filled" type="submit" disabled={p.busy || !text.trim()}>
          <Icon name={internal ? 'lock' : 'send'} size={18} /> {internal ? 'Notiz speichern' : 'Senden'}
        </button>
      </div>
    </form>
  );
}
