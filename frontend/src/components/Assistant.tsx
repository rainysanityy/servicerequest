import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { Icon } from './Icon';

/**
 * Assistent ohne KI-Modell: durchsucht Selbsthilfe-Artikel und Katalog, zeigt den Stand eigener Tickets
 * und öffnet den passenden Antrag vorausgefüllt. Eingaben werden nicht gespeichert (nur im Browser-Speicher
 * dieser Seite, bis sie neu geladen wird).
 */
interface Article { id: string; title: string; body: string; category_name: string | null }
interface Answer {
  ticket: { id: string; number: string; title: string; status_label: string; is_final: boolean; assignee_name: string | null; updated_at: string } | null;
  ticketNotFound: boolean;
  statusIntent: boolean;
  mine: { id: string; number: string; title: string; status_label: string; updated_at: string }[];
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
        <section id="assistant" className="assist-panel no-print" role="dialog" aria-label="Hilfe-Assistent">
          <header className="assist-head">
            <span className="stack gap-xs">
              <span className="title-m row gap-sm"><Icon name="assistant" /> Hilfe-Assistent</span>
              <span className="body-s muted">Automatische Antworten – kein Chat mit dem Service Desk</span>
            </span>
            <button className="icon-btn" aria-label="Hilfe-Assistent schließen" onClick={() => setOpen(false)}><Icon name="close" /></button>
          </header>
          <div className="assist-list" ref={listRef} aria-live="polite">
            {msgs.map((m) => <div key={m.id} className={`assist-msg ${m.from}`}>{m.body}</div>)}
            {busy ? <div className="assist-msg bot muted">…</div> : null}
          </div>
          <form className="assist-input" onSubmit={submit}>
            <input ref={inputRef} className="input" value={input} maxLength={500} onChange={(e) => setInput(e.target.value)}
              placeholder="Ihr Anliegen in eigenen Worten …" aria-label="Ihr Anliegen" />
            <button className="icon-btn" type="submit" aria-label="Senden" disabled={!input.trim() || busy}><Icon name="send" /></button>
          </form>
          <span className="assist-foot body-s muted">Automatische Vorschläge ohne KI – Ihre Eingaben werden nicht gespeichert. Den Service Desk erreichen Sie über eine Anfrage.</span>
        </section>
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

  if (r.ticket) {
    const t = r.ticket;
    parts.push(
      <div key="t" className="stack gap-xs">
        <span><strong>{t.number}</strong> „{t.title}“</span>
        <span>Status: <strong>{t.status_label}</strong>{t.assignee_name ? ` · bearbeitet von ${t.assignee_name}` : t.is_final ? '' : ' · noch nicht zugewiesen'}</span>
        <span className="body-s muted">zuletzt aktualisiert {new Date(t.updated_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span>
        <button className="chip-btn" onClick={() => onGo(`/tickets/${t.id}`)}>Ticket öffnen</button>
      </div>,
    );
    return <div className="stack gap-sm">{parts}</div>;
  }
  if (r.ticketNotFound) {
    return (
      <div className="stack gap-xs">
        <span>Unter Ihren Anfragen finde ich kein Ticket mit dieser Nummer.</span>
        <button className="chip-btn" onClick={() => onGo('/tickets')}>Meine Tickets öffnen</button>
      </div>
    );
  }

  if (r.statusIntent) {
    parts.push(r.mine.length ? (
      <div key="mine" className="stack gap-xs">
        <span>Ihre offenen Anfragen:</span>
        {r.mine.map((t) => <button key={t.id} className="assist-link" onClick={() => onGo(`/tickets/${t.id}`)}><span className="mono">{t.number}</span> {t.title} – <strong>{t.status_label}</strong></button>)}
      </div>
    ) : <span key="mine">Sie haben derzeit keine offenen Anfragen.</span>);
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
