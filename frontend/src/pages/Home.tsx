import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Category, Paged, TicketListItem } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { getRuntimeConfig } from '../auth/keycloak';
import { Icon } from '../components/Icon';
import { useAreas } from '../components/Modules';
import { EmptyState, ErrorBanner, ListSkeleton, Skeleton, TicketRow, useApi } from '../components/ui';
import { useTheme } from '../theme/ThemeProvider';
import { CATEGORY_HUE, CATEGORY_TONE } from '../util/format';
import { BOOKINGS } from '../util/modules';

interface Summary { open: string; waiting_for_me: string; to_confirm: string; closed: string; approvals_pending?: string }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function greeting(): string {
  const h = new Date().getHours();
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Guten Tag';
  return 'Guten Abend';
}

export default function Home() {
  const { me } = useAuth();
  const { look } = useTheme();
  const cfg = getRuntimeConfig();
  const hasBookings = useAreas().length > 0;
  const catalog = useApi(() => api.get<{ categories: Category[] }>('/api/catalog'), []);
  const summary = useApi(() => api.get<Summary>('/api/tickets/summary'), []);
  const isAdmin = me.roles.includes('admin');
  const otpMissing = useApi(
    () => (isAdmin ? api.get<{ enabled: boolean; items: { id: string }[] }>('/api/admin/users/otp-missing') : Promise.resolve(null)),
    [isAdmin],
  );
  const hours = useApi(() => api.get<{
    summary: string; note: string; openNow: boolean; closedToday?: string | null; upcoming?: { date: string; label: string }[];
  }>('/api/service-hours'), []);
  const soon = (hours.data?.upcoming ?? []).filter((c) => new Date(`${c.date}T00:00:00`).getTime() - Date.now() < 14 * 86_400_000);
  const recent = useApi(() => api.get<Paged<TicketListItem>>('/api/tickets', { state: 'open', pageSize: 8 }), []);

  const firstName = me.name.split(' ')[0];
  const approvals = Number(summary.data?.approvals_pending ?? 0);
  const waitingTickets = (recent.data?.items ?? []).filter((t) => t.status === 'waiting_for_user').slice(0, 3);
  const popular = (catalog.data?.categories ?? []).flatMap((c) => c.items.map((i) => ({ ...i, category: c }))).filter((i) => i.popular).slice(0, 5);

  return (
    <>
      <section className="home-hero" aria-labelledby="hero-title">
        <p className="body-m muted mt-0">{greeting()}, {firstName}</p>
        <h1 id="hero-title" className="headline-l">Wobei können wir helfen?</h1>
      </section>

      {otpMissing.data && otpMissing.data.items.length > 0 ? (
        <div className="banner tone-error" role="alert">
          <Icon name="warning" />
          <div><strong>{otpMissing.data.items.length}</strong> {otpMissing.data.items.length === 1 ? 'Konto' : 'Konten'} mit UHD-/Admin-Rechten ohne Zwei-Faktor-Authentisierung.</div>
          <Link to="/admin/rollen" className="btn tonal small">Zur Kontoverwaltung</Link>
        </div>
      ) : null}

      {waitingTickets.length > 0 || Number(summary.data?.waiting_for_me ?? 0) > 0 || approvals > 0 ? (
        <section className="todo" aria-labelledby="todo-title">
          <h2 id="todo-title" className="sr-only">Wartet auf Sie</h2>
          {waitingTickets.map((t) => (
            <div key={t.id} className="todo-card">
              <Icon name="message_question" />
              <div className="todo-text"><strong>Rückfrage zu {t.number} · {t.title}</strong><span className="body-s muted">Der Service Desk braucht noch eine Angabe von Ihnen.</span></div>
              <Link to={`/tickets/${t.id}`} className="btn filled small">Antworten</Link>
            </div>
          ))}
          {waitingTickets.length === 0 && Number(summary.data?.waiting_for_me ?? 0) > 0 ? (
            <div className="todo-card">
              <Icon name="message_question" />
              <div className="todo-text"><strong>{plural(Number(summary.data!.waiting_for_me), 'Ticket wartet', 'Tickets warten')} auf Ihre Antwort</strong></div>
              <Link to="/tickets?filter=open" className="btn filled small">Ansehen</Link>
            </div>
          ) : null}
          {approvals > 0 ? (
            <div className="todo-card">
              <Icon name="approvals" />
              <div className="todo-text"><strong>{plural(approvals, 'Anfrage wartet', 'Anfragen warten')} auf Ihre Freigabe</strong><span className="body-s muted">Von Ihren Mitarbeitenden – mit einem Klick genehmigen oder ablehnen.</span></div>
              <Link to="/freigaben" className="btn filled small">Entscheiden</Link>
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="home-grid">
        <section aria-labelledby="recent-title" className="home-main">
          <div className="section-title compact">
            <h2 id="recent-title" className="title-l">Meine offenen Tickets{summary.data ? <span className="count">{summary.data.open}</span> : null}</h2>
            <Link to="/tickets" className="btn text small">Alle Tickets <Icon name="chevron" size={18} /></Link>
          </div>
          <ErrorBanner error={recent.error} />
          {recent.loading ? <ListSkeleton rows={3} /> : recent.data && recent.data.items.length > 0 ? (
            <div className="list compact">{recent.data.items.map((t) => <TicketRow key={t.id} t={t} to={`/tickets/${t.id}`} />)}</div>
          ) : (
            <div className="card"><EmptyState icon="check" title="Keine offenen Tickets">
              <p className="muted">Alles erledigt. Neue Anfragen stellen Sie über „Neue Anfrage“.</p>
            </EmptyState></div>
          )}
        </section>

        <aside className="home-side" aria-label="Anfrage stellen und Kontakt">
          <section className="card home-cats" aria-labelledby="cats-title">
            <div className="section-title compact">
              <h2 id="cats-title" className="title-l">Anfrage stellen</h2>
              <Link to="/katalog" className="btn text small">Katalog <Icon name="chevron" size={18} /></Link>
            </div>
            <ErrorBanner error={catalog.error} />
            {catalog.loading ? <Skeleton height={220} radius={14} /> : (
              <ul className="home-cat-list">
                {[...(catalog.data?.categories ?? []), ...(hasBookings ? [BOOKINGS] : [])].map((c) => (
                  <li key={c.id}>
                    <Link to={`/katalog/${c.id}`} className="home-cat">
                      <span className={`tile-icon small ${CATEGORY_TONE[c.id] ?? 'tone-primary'}`} data-hue={CATEGORY_HUE[c.id]}><Icon name={c.icon} size={18} /></span>
                      <span>{c.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {popular.length && look !== 'apple' ? (
              <div className="quick-links" aria-label="Häufig gebraucht">
                <span className="body-s muted">Häufig gebraucht:</span>
                {popular.map((i) => <Link key={i.id} to={`/anfrage/${i.id}`} className="quick-link">{i.name}</Link>)}
              </div>
            ) : null}
          </section>

          {/* Design Apple: Kategorien über die ganze Breite, die häufigen Anträge daneben als eigene Liste */}
          {popular.length && look === 'apple' ? (
            <section className="home-popular" aria-labelledby="popular-title">
              <h2 id="popular-title" className="title-l">Häufig gebraucht</h2>
              <div className="list">
                {popular.map((i) => (
                  <Link key={i.id} to={`/anfrage/${i.id}`} className="list-item">
                    <span className="tile-icon small" data-hue={CATEGORY_HUE[i.category.id]}><Icon name={i.category.icon} size={18} /></span>
                    <span>{i.name}</span>
                    <span className="row"><Icon name="chevron" /></span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          <section className="card filled stack quick-help" aria-labelledby="help-title">
            <h2 id="help-title" className="title-m row"><Icon name="call" size={20} /> Dringende Störung?</h2>
            <span className="body-m">Service Desk: <strong>{cfg?.supportPhone ?? '—'}</strong></span>
            <span className="row body-s">{hours.data?.summary ?? cfg?.supportHours ?? 'Servicezeiten'}
              {hours.data ? <span className={`chip chip-inline ${hours.data.openNow ? 'tone-success' : 'tone-neutral'}`}>{hours.data.openNow ? 'jetzt erreichbar' : hours.data.closedToday ? `heute geschlossen – ${hours.data.closedToday}` : 'derzeit geschlossen'}</span> : null}</span>
            {soon.length ? (
              <span className="body-s">Geschlossen: {soon.map((c) => `${new Date(`${c.date}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })} (${c.label})`).join(', ')}</span>
            ) : null}
            {hours.data?.note ? <span className="body-s muted">{hours.data.note}</span> : null}
          </section>
        </aside>
      </div>

      <SystemFooter />
    </>
  );
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86_400), h = Math.floor((sec % 86_400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} ${d === 1 ? 'Tag' : 'Tagen'} ${h} Std.`;
  if (h) return `${h} Std. ${m} Min.`;
  return `${m} Min.`;
}

/** Klein und unauffällig: Version, Code-Stand, Laufzeit des Portals. */
function SystemFooter() {
  const { data } = useApi(() => api.get<{ version: string; commit: string | null; commitDate: string | null; startedAt: string; uptimeSeconds: number }>('/api/system/info')
    .catch(() => null), []);
  if (!data) return null;
  const fmt = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  return (
    <footer className="system-footer body-s" aria-label="Systeminformationen">
      <span>Servicerequest-Portal {data.version}</span>
      {data.commit ? <span title={data.commitDate ? `Code-Stand vom ${fmt(data.commitDate)}` : undefined}>Stand <span className="mono">{data.commit}</span>{data.commitDate ? ` vom ${new Date(data.commitDate).toLocaleDateString('de-DE')}` : ''}</span> : null}
      <span title={`gestartet ${fmt(data.startedAt)}`}>läuft seit {fmtUptime(data.uptimeSeconds)}</span>
      <Link to="/datenschutz">Datenschutzerklärung</Link>
    </footer>
  );
}
