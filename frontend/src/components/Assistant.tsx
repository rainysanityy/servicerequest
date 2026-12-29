import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { fmtRelative } from '../util/format';
import { Leaving } from '../motion';
import { Icon } from './Icon';

/**
 * Assistent ohne KI-Modell: durchsucht Selbsthilfe-Artikel und Katalog, zeigt den Stand eigener Tickets
 * und öffnet den passenden Antrag vorausgefüllt. Eingaben werden nicht gespeichert (nur im Browser-Speicher
 * dieser Seite, bis sie neu geladen wird).
 */
interface Article { id: string; title: string; body: string; category_name: string | null }
interface TicketStatus {
  id: string; number: string; title: string; status: string; status_label: string; is_final: boolean;
  assignee_name: string | null; created_at: string; updated_at: string; due_at: string | null; overdue: boolean;
  approver: string | null;
  lastMessage: { body: string; author: string | null; at: string } | null;
  eta: { at: string; p80At: string; n: number } | null;
}
interface Answer {
  ticket: TicketStatus | null;
  ticketNotFound: boolean;
  statusIntent: boolean;
  mine: TicketStatus[];
  articles: (Article & { score: number })[];
  items: { id: string; name: string; description: string; category_name: string; score: number }[];
  similar: { id: string; number: string; title: string; status_label: string }[];
  generalItemId: string | null;
  urgent: boolean; many: boolean;
}
type Msg = { id: number; from: 'bot' | 'user'; body: ReactNode };

let seq = 0;
const bot = (body: ReactNode): Msg => ({ id: ++seq, from: 'bot', body });
const user = (body: ReactNode): Msg => ({ id: ++seq, from: 'user', body });

const OPEN_EVENT = 'srp:assistant-open';
/** Kleine Eastereggs – nur bei genau dieser Eingabe, alles andere läuft normal weiter. */
const EGGS: Record<string, string> = {
  '42': 'Die Antwort auf die Frage nach dem Leben, dem Universum und dem ganzen Rest. Für alles andere: einfach Ihr Anliegen beschreiben. 🙂',
  'kaffee': '☕ Fehler 418: Ich bin eine Teekanne. Kaffee kann ich leider (noch) nicht beantragen – aber fast alles andere.',
};
/** Öffnet den Hilfe-Assistenten und setzt den Cursor ins Eingabefeld (Kopfleiste, Strg+K). */
export function openAssistant() { window.dispatchEvent(new Event(OPEN_EVENT)); }

export function Assistant() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [hours, setHours] = useState<{ summary: string; openNow: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Refs statt State in Rückruffunktionen, die in älteren Nachrichten stecken (sonst veraltete Werte)
  const busyRef = useRef(false);
  const hoursRef = useRef<{ summary: string; openNow: boolean } | null>(null);
  const lastQuery = useRef('');
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const push = (...m: Msg[]) => setMsgs((cur) => [...cur, ...m].slice(-60));

  useEffect(() => {
    if (!open) return;
    if (!msgs.length) push(bot(<Greeting onPick={pick} />));
    if (!hours) api.get<{ summary: string; openNow: boolean }>('/api/service-hours').then((h) => { hoursRef.current = h; setHours(h); }).catch(() => undefined);
    window.setTimeout(() => inputRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  useEffect(() => {
    const onOpen = () => { setOpen(true); window.setTimeout(() => inputRef.current?.focus(), 60); };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [msgs]);

  const go = (to: string) => { setOpen(false); navigate(to); };
  const request = (itemId: string, text: string) => go(`/anfrage/${itemId}?text=${encodeURIComponent(text)}`);

  function pick(choice: 'broken' | 'need' | 'status' | 'help') {
    if (choice === 'status') { void ask('Status meiner Anfragen', true); return; }
    if (choice === 'help') { void showArticles(); return; }
    push(
      user(choice === 'broken' ? 'Etwas funktioniert nicht' : 'Ich brauche etwas'),
      bot(choice === 'broken'
        ? <>Was genau funktioniert nicht? Beschreiben Sie es in einem Satz, z. B. <em>„Drucker im 2. OG druckt nicht“</em> oder <em>„VPN verbindet nicht“</em>.</>
        : <>Was benötigen Sie? Zum Beispiel <em>„neue Maus“</em>, <em>„Zugriff auf Laufwerk S:“</em> oder <em>„Software installieren“</em>.</>),
    );
    inputRef.current?.focus();
  }

  async function showArticles() {
    push(user('Selbsthilfe-Artikel anzeigen'));
    try {
      const r = await api.get<{ items: Article[] }>('/api/assistant/articles');
      push(bot(r.items.length ? (
        <div className="stack gap-sm">
          <span>Diese Anleitungen gibt es zum Selbermachen:</span>
          <div className="assist-chips">{r.items.map((a) => <button key={a.id} className="chip-btn" onClick={() => push(user(a.title), bot(<ArticleView a={a} onHelpful={helpful} />))}>{a.title}</button>)}</div>
        </div>
      ) : 'Es sind noch keine Selbsthilfe-Artikel freigegeben.'));
    } catch { push(bot('Die Artikel konnten gerade nicht geladen werden.')); }
  }

  function helpful(ok: boolean, a: Article) {
    push(user(ok ? 'Ja, hat geholfen' : 'Nein, hat nicht geholfen'));
    if (ok) { push(bot('Prima, das freut mich! Wenn noch etwas ist, schreiben Sie einfach.')); return; }
    void ask(lastQuery.current || a.title, false, true);
  }

  async function ask(text: string, silent = false, afterArticle = false) {
    const q = text.trim();
    if (!q || busyRef.current) return;
    if (!silent && !afterArticle) { push(user(q)); lastQuery.current = q; }
    const egg = EGGS[q.toLowerCase().replace(/[!?.\s]+$/u, '')];
    if (egg && !silent && !afterArticle) { push(bot(egg)); return; }
    busyRef.current = true; setBusy(true);
    try {
      const r = await api.get<Answer>('/api/assistant', { q: q.slice(0, 500) });
      push(bot(<AnswerView q={q} r={r} hours={hoursRef.current} afterArticle={afterArticle} onRequest={request} onGo={go} onHelpful={helpful} />));
    } catch {
      push(bot('Das hat gerade nicht geklappt. Bitte versuchen Sie es noch einmal oder öffnen Sie den Katalog.'));
    } finally { busyRef.current = false; setBusy(false); }
  }

  const submit = (e: FormEvent) => { e.preventDefault(); const t = input; setInput(''); void ask(t); };

  return (
    <>
      <button type="button" className={`assist-launcher no-print${open ? ' open' : ''}`} onClick={() => setOpen((o) => !o)}
        aria-expanded={open} aria-controls="assistant" aria-label="Hilfe-Assistent öffnen"
        title="Hilfe-Assistent: automatische Anleitungen und passende Anträge – kein Chat mit dem Service Desk">
        <Icon name={open ? 'close' : 'assistant'} /><span className="assist-launcher-label">Hilfe-Assistent</span>
      </button>
      {open ? (
        <Leaving as="section" id="assistant" className="assist-panel no-print" role="dialog" aria-label="Hilfe-Assistent" to="translateY(20px) scale(.9)">
          <header className="assist-head">
            <span className="stack gap-xs">
              <span className="title-m row gap-sm"><Icon name="assistant" /> Hilfe-Assistent</span>
              <span className="body-s muted">Automatische Antworten – kein Chat mit dem Service Desk</span>
            </span>
            <button className="icon-btn" aria-label="Hilfe-Assistent schließen" onClick={() => setOpen(false)}><Icon name="close" /></button>
          </header>
          <div className="assist-list" ref={listRef} aria-live="polite">
            {msgs.map((m) => <div key={m.id} className={`assist-msg ${m.from}`}>{m.body}</div>)}
            {busy ? <div className="assist-msg bot muted typing" role="img" aria-label="Antwort wird gesucht"><i /><i /><i /></div> : null}
          </div>
          <form className="assist-input" onSubmit={submit}>
            <input ref={inputRef} className="input" value={input} maxLength={500} onChange={(e) => setInput(e.target.value)}
              placeholder="Ihr Anliegen in eigenen Worten …" aria-label="Ihr Anliegen" />
            <button className="icon-btn" type="submit" aria-label="Senden" disabled={!input.trim() || busy}><Icon name="send" /></button>
          </form>
          <span className="assist-foot body-s muted">Automatische Vorschläge ohne KI – Ihre Eingaben werden nicht gespeichert. Den Service Desk erreichen Sie über eine Anfrage.</span>
        </Leaving>
      ) : null}
    </>
  );
}

function Greeting({ onPick }: { onPick: (c: 'broken' | 'need' | 'status' | 'help') => void }) {
  return (
    <div className="stack gap-sm">
      <span>Hallo, ich bin der Hilfe-Assistent des Portals. Ich bin kein Mensch, sondern suche automatisch passende Anleitungen und den richtigen Antrag. Beschreiben Sie Ihr Anliegen in eigenen Worten oder geben Sie eine Ticketnummer ein.</span>
      <div className="assist-chips">
        <button className="chip-btn" onClick={() => onPick('broken')}>Etwas funktioniert nicht</button>
        <button className="chip-btn" onClick={() => onPick('need')}>Ich brauche etwas</button>
        <button className="chip-btn" onClick={() => onPick('status')}>Status meiner Anfragen</button>
        <button className="chip-btn" onClick={() => onPick('help')}>Selbsthilfe-Artikel</button>
      </div>
    </div>
  );
}

function ArticleView({ a, onHelpful }: { a: Article; onHelpful: (ok: boolean, a: Article) => void }) {
  const [answered, setAnswered] = useState(false);
  return (
    <div className="assist-article stack gap-sm">
      <strong>{a.title}</strong>
      <div className="pre body-m">{a.body}</div>
      {!answered ? (
        <div className="row wrap">
          <span className="body-s">Hat das geholfen?</span>
          <button className="chip-btn" onClick={() => { setAnswered(true); onHelpful(true, a); }}>Ja</button>
          <button className="chip-btn" onClick={() => { setAnswered(true); onHelpful(false, a); }}>Nein</button>
        </div>
      ) : null}
    </div>
  );
}

function AnswerView({ q, r, hours, afterArticle, onRequest, onGo, onHelpful }: {
  q: string; r: Answer; hours: { summary: string; openNow: boolean } | null; afterArticle: boolean;
  onRequest: (itemId: string, text: string) => void; onGo: (to: string) => void; onHelpful: (ok: boolean, a: Article) => void;
}) {
  const [more, setMore] = useState<string | null>(null);
  const parts: ReactNode[] = [];

  if (r.ticket) return <TicketStatusCard t={r.ticket} onGo={onGo} />;
  if (r.ticketNotFound) {
    return (
      <div className="stack gap-xs">
        <span>Unter Ihren Anfragen finde ich kein Ticket mit dieser Nummer.</span>
        <button className="chip-btn" onClick={() => onGo('/tickets')}>Meine Tickets öffnen</button>
      </div>
    );
  }

  if (r.statusIntent) {
    const action = r.mine.filter((t) => t.status === 'waiting_for_user' || t.status === 'resolved').length;
    parts.push(r.mine.length ? (
      <div key="mine" className="stack gap-sm">
        <span>
          {r.mine.length === 1 ? 'Sie haben eine offene Anfrage' : `Sie haben ${r.mine.length} offene Anfragen`}
          {action ? <> – <strong>{action === 1 ? 'eine wartet' : `${action} warten`} auf Sie</strong></> : ''}:
        </span>
        {r.mine.map((t) => <TicketStatusCard key={t.id} t={t} onGo={onGo} />)}
        <button className="chip-btn" onClick={() => onGo('/tickets')}>Alle meine Tickets</button>
      </div>
    ) : (
      <div key="mine" className="stack gap-xs">
        <span>Sie haben derzeit keine offenen Anfragen.</span>
        <button className="chip-btn" onClick={() => onGo('/tickets')}>Abgeschlossene Tickets ansehen</button>
      </div>
    ));
  }
  if (r.urgent || r.many) {
    parts.push(
      <div key="urgent" className="assist-alert">
        <Icon name="warning" size={18} />
        <span>{r.many ? 'Betrifft es mehrere Personen, handelt es sich vermutlich um eine Störung.' : 'Für dringende Störungen'} Rufen Sie bitte den Service Desk an
          {hours ? (hours.openNow ? ' – er ist gerade erreichbar.' : ` (Servicezeiten: ${hours.summary}).`) : '.'}</span>
      </div>,
    );
  }
  if (r.similar.length) {
    parts.push(
      <div key="sim" className="stack gap-xs">
        <span>Sie haben bereits eine offene Anfrage, die passen könnte:</span>
        {r.similar.map((t) => <button key={t.id} className="assist-link" onClick={() => onGo(`/tickets/${t.id}`)}><span className="mono">{t.number}</span> {t.title} – {t.status_label}</button>)}
      </div>,
    );
  }
  const [first, ...others] = afterArticle ? [] : r.articles;
  if (first) {
    parts.push(<ArticleView key={`a${first.id}`} a={first} onHelpful={onHelpful} />);
    if (others.length) {
      parts.push(
        <div key="others" className="stack gap-xs">
          <span className="body-s">Weitere Anleitungen:</span>
          <div className="assist-chips">{others.map((a) => <button key={a.id} className="chip-btn" onClick={() => setMore(a.id)}>{a.title}</button>)}</div>
          {more ? (() => { const a = others.find((x) => x.id === more); return a ? <ArticleView a={a} onHelpful={onHelpful} /> : null; })() : null}
        </div>,
      );
    }
  }
  if (r.items.length) {
    parts.push(
      <div key="items" className="stack gap-xs">
        <span>{first ? 'Falls Sie etwas beantragen möchten:' : afterArticle ? 'Dann stellen Sie am besten eine Anfrage:' : 'Dafür gibt es diesen Antrag:'}</span>
        {r.items.map((i) => (
          <button key={i.id} className="assist-item" onClick={() => onRequest(i.id, q)}>
            <strong>{i.name}</strong><span className="body-s muted">{i.category_name}{i.description ? ` · ${i.description}` : ''}</span>
          </button>
        ))}
        <span className="body-s muted">Ihr Text wird in den Antrag übernommen.</span>
      </div>,
    );
  }
  if (!first && !r.items.length && !r.statusIntent) {
    parts.push(
      <div key="none" className="stack gap-xs">
        <span>{afterArticle ? 'Dann melden Sie es am besten dem Service Desk:' : 'Dazu habe ich leider nichts Passendes gefunden. Versuchen Sie es mit anderen Worten, oder:'}</span>
        <div className="assist-chips">
          {r.generalItemId ? <button className="chip-btn" onClick={() => onRequest(r.generalItemId!, q)}>Allgemeine Anfrage stellen</button> : null}
          <button className="chip-btn" onClick={() => onGo('/katalog')}>Katalog öffnen</button>
        </div>
      </div>,
    );
  } else if ((first || afterArticle) && !r.items.length && r.generalItemId) {
    parts.push(
      <div key="general" className="assist-chips">
        <button className="chip-btn" onClick={() => onRequest(r.generalItemId!, q)}>Problem dem Service Desk melden</button>
      </div>,
    );
  }
  return <div className="stack gap-sm">{parts}</div>;
}

const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `heute ${time} Uhr`;
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return `morgen ${time} Uhr`;
  return `${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${time} Uhr`;
};

/** Was ist gerade los? – ein Satz je Status, dazu was die Person tun kann. */
function nextStep(t: TicketStatus): { text: string; tone: 'info' | 'action' | 'done' } {
  switch (t.status) {
    case 'new': return { text: 'Eingegangen – der Service Desk sichtet Ihre Anfrage.', tone: 'info' };
    case 'in_progress': return { text: t.assignee_name ? `${t.assignee_name} bearbeitet Ihre Anfrage.` : 'Ihre Anfrage wird bearbeitet.', tone: 'info' };
    case 'waiting_for_user': return { text: 'Der Service Desk hat eine Rückfrage – bitte im Ticket antworten. Danach geht es weiter.', tone: 'action' };
    case 'waiting_for_approval': return { text: `Wartet auf die Freigabe${t.approver ? ` durch ${t.approver}` : ''}. Erst danach beginnt die Bearbeitung.`, tone: 'info' };
    case 'resolved': return { text: 'Gelöst. Besteht das Problem weiter, öffnen Sie das Ticket erneut – sonst wird es automatisch abgeschlossen.', tone: 'action' };
    default: return { text: `Abgeschlossen (${t.status_label}).`, tone: 'done' };
  }
}

function TicketStatusCard({ t, onGo }: { t: TicketStatus; onGo: (to: string) => void }) {
  const step = nextStep(t);
  return (
    <div className={`assist-ticket ${step.tone}`}>
      <div className="row between wrap gap-sm">
        <span className="mono body-s">{t.number}</span>
        <span className={`assist-status ${step.tone}`}>{t.status_label}</span>
      </div>
      <strong className="assist-ticket-title">{t.title}</strong>
      <span className="body-m">{step.text}</span>
      {t.lastMessage ? (
        <div className="assist-quote">
          <span className="body-s muted">Letzte Nachricht{t.lastMessage.author ? ` von ${t.lastMessage.author}` : ''} · {fmtRelative(t.lastMessage.at)}</span>
          <span className="body-s">„{t.lastMessage.body}“</span>
        </div>
      ) : null}
      <dl className="assist-facts body-s">
        {!t.is_final && t.status !== 'waiting_for_approval' && t.status !== 'resolved' && !t.assignee_name ? <><dt>Bearbeitung</dt><dd>noch nicht zugewiesen</dd></> : null}
        {t.eta ? <><dt>Voraussichtlich erledigt</dt><dd title={`Schätzung aus ${t.eta.n} vergleichbaren erledigten Tickets – keine Zusage`}>{fmtWhen(t.eta.at)}</dd></> : null}
        {t.due_at ? <><dt>Zieltermin</dt><dd className={t.overdue ? 'text-error' : undefined}>{fmtWhen(t.due_at)}{t.overdue ? ' – überschritten' : ''}</dd></> : null}
        <dt>Letzte Änderung</dt><dd>{fmtRelative(t.updated_at)}</dd>
        <dt>Erstellt</dt><dd>{new Date(t.created_at).toLocaleDateString('de-DE')}</dd>
      </dl>
      <button className={step.tone === 'action' ? 'chip-btn primary' : 'chip-btn'} onClick={() => onGo(`/tickets/${t.id}`)}>
        {t.status === 'waiting_for_user' ? 'Jetzt antworten' : t.status === 'resolved' ? 'Lösung prüfen' : 'Ticket öffnen'}
      </button>
    </div>
  );
}
