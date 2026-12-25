import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { Icon } from '../components/Icon';
import { ErrorBanner, ListSkeleton, useApi } from '../components/ui';
import { fmtDateTime } from '../util/format';

/* Sicherheits-Audit: Live-Prüfungen des Portals und der stündliche Bericht des Servers. Nur lesend. */

type Status = 'ok' | 'warn' | 'fail' | 'info';
interface Check { id: string; category: string; title: string; status: Status; detail?: string; hint?: string }
interface Audit {
  generatedAt: string;
  summary: Record<Status, number>;
  checks: Check[];
  host: { available: boolean; generatedAt: string | null; hostname: string | null; stale: boolean };
}

const META: Record<Status, { label: string; tone: string; icon: string; order: number }> = {
  fail: { label: 'Abweichung', tone: 'tone-error', icon: 'warning', order: 0 },
  warn: { label: 'Hinweis', tone: 'tone-warning', icon: 'info', order: 1 },
  ok: { label: 'in Ordnung', tone: 'tone-success', icon: 'check', order: 2 },
  info: { label: 'Information', tone: 'tone-neutral', icon: 'info', order: 3 },
};

export function SecurityAdmin() {
  const audit = useApi(() => api.get<Audit>('/api/admin/security-audit'), []);
  const [onlyIssues, setOnlyIssues] = useState(false);

  const groups = useMemo(() => {
    const m = new Map<string, Check[]>();
    for (const c of audit.data?.checks ?? []) {
      if (onlyIssues && (c.status === 'ok' || c.status === 'info')) continue;
      m.set(c.category, [...(m.get(c.category) ?? []), c]);
    }
    for (const list of m.values()) list.sort((a, b) => META[a.status].order - META[b.status].order);
    // Bereiche mit Abweichungen zuerst, Server-Bereiche am Ende
    return [...m.entries()].sort((a, b) => {
      const worst = (l: Check[]) => Math.min(...l.map((c) => META[c.status].order));
      const srv = (n: string) => (n.startsWith('Server') ? 1 : 0);
      return srv(a[0]) - srv(b[0]) || worst(a[1]) - worst(b[1]);
    });
  }, [audit.data, onlyIssues]);

  const s = audit.data?.summary;
  return (
    <div className="stack security-audit">
      <div className="row between wrap">
        <div className="stack gap-sm">
          <h2 className="headline-s">Sicherheits-Audit</h2>
          <span className="body-m muted">
            {audit.data ? <>Portal geprüft {fmtDateTime(audit.data.generatedAt)}</> : 'Prüfung läuft …'}
            {audit.data ? (audit.data.host.available
              ? <> · Server {audit.data.host.hostname ?? ''} geprüft {fmtDateTime(audit.data.host.generatedAt)}{audit.data.host.stale ? ' (veraltet)' : ''}</>
              : <> · Server-Prüfung nicht eingerichtet</>) : null}
          </span>
        </div>
        <div className="row no-print">
          <label className="row body-m"><input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> nur Abweichungen</label>
          <button className="btn outlined" onClick={() => window.print()}><Icon name="print" size={18} />Drucken / PDF</button>
          <button className="btn tonal" disabled={audit.loading} onClick={audit.reload}><Icon name="refresh" size={18} />Erneut prüfen</button>
        </div>
      </div>

      <ErrorBanner error={audit.error} />
      {s ? (
        <div className="row wrap">
          {(['fail', 'warn', 'ok', 'info'] as Status[]).map((k) => (
            <span key={k} className={`chip ${META[k].tone}`}><Icon name={META[k].icon} size={16} /><strong>{s[k]}</strong>&nbsp;{META[k].label}</span>
          ))}
        </div>
      ) : null}
      {s && s.fail > 0 ? (
        <div className="banner tone-error" role="alert"><Icon name="warning" />
          <div><strong>{s.fail} Abweichung(en).</strong> Die Hinweise unter den Prüfungen zeigen, was zu tun ist. Die Prüfung ändert selbst nichts.</div>
        </div>
      ) : null}

      {audit.loading && !audit.data ? <ListSkeleton rows={6} /> : <div className="audit-groups">{groups.map(([cat, list]) => (
        <section key={cat} className="card stack" aria-label={cat}>
          <h3 className="title-l">{cat}</h3>
          <ul className="audit-list">
            {list.map((c) => (
              <li key={c.id} className={`audit-item status-${c.status}`}>
                <span className={`chip ${META[c.status].tone}`} title={META[c.status].label}><Icon name={META[c.status].icon} size={16} /></span>
                <div>
                  <div className="title-s">{c.title}</div>
                  {c.detail ? <div className="body-s muted">{c.detail}</div> : null}
                  {c.hint && c.status !== 'ok' ? <div className="body-s"><Icon name="lightbulb" size={14} /> {c.hint}</div> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}</div>}
      {audit.data && groups.length === 0 ? <div className="card"><p>Keine Abweichungen.</p></div> : null}

      <p className="body-s muted">
        Server-Prüfungen (SELinux, Firewall, SSH, Kernel, Updates, Container) stammen aus dem stündlichen Bericht des Servers
        (<span className="mono">srp-security-report.timer</span>); das Portal selbst hat bewusst keinen Zugriff auf den Server.
        Sofort neu erzeugen: <span className="mono">sudo systemctl start srp-security-report</span>.
      </p>
    </div>
  );
}
