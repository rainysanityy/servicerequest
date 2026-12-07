import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { CatalogItemDetail } from '../api/types';
import { DynamicForm, toPayload, validateAll, type FormValues } from '../components/DynamicForm';
import { RequestDurationHint } from '../components/Forecast';
import { Icon } from '../components/Icon';
import { emptyGroup, GroupRecipients, groupPayload, validateGroup, type GroupState } from '../components/GroupRecipients';
import { ErrorBanner, PageLoader, useApi, useSnackbar } from '../components/ui';
import { PRIORITY_LABEL } from '../util/format';
import { useAuth } from '../auth/AuthProvider';

export default function RequestForm() {
  const { itemId = '' } = useParams();
  const [params] = useSearchParams();
  const initialText = params.get('text') ?? '';
  const { data: item, error, loading } = useApi(() => api.get<CatalogItemDetail>(`/api/catalog/items/${encodeURIComponent(itemId)}`), [itemId]);
  if (loading) return <PageLoader />;
  if (error || !item) return <ErrorBanner error={error ?? new ApiError(404, 'Katalogeintrag nicht gefunden')} />;
  return <RequestFormBody item={item} initialText={initialText} />;
}

interface SimilarOwn { id: string; number: string; title: string; status_label: string; item_name: string | null; sameItem: boolean }

/** Hinweis auf eigene offene Anfragen zum gleichen Eintrag bzw. mit ähnlichem Text (nicht blockierend). */
function OwnSimilarHint({ itemId, text }: { itemId: string; text: string }) {
  const [q, setQ] = useState(text);
  useEffect(() => { const h = window.setTimeout(() => setQ(text), 600); return () => window.clearTimeout(h); }, [text]);
  const { data } = useApi(() => api.get<{ items: SimilarOwn[] }>('/api/tickets/similar', { itemId, text: q.slice(0, 2000) })
    .catch(() => ({ items: [] as SimilarOwn[] })), [itemId, q]);
  const items = data?.items ?? [];
  if (!items.length) return null;
  return (
    <div className="banner tone-info" role="status"><Icon name="info" />
      <div className="stack gap-sm">
        <span><strong>Sie haben bereits {items.length === 1 ? 'eine offene Anfrage' : 'offene Anfragen'}, die passen {items.length === 1 ? 'könnte' : 'könnten'}:</strong></span>
        <ul className="plain-list">
          {items.map((t) => (
            <li key={t.id}><Link to={`/tickets/${t.id}`}><span className="mono">{t.number}</span> {t.title}</Link> <span className="body-s muted">· {t.status_label}{t.sameItem ? ' · gleicher Antrag' : ''}</span></li>
          ))}
        </ul>
        <span className="body-s">Geht es um dasselbe Anliegen, schreiben Sie besser eine Nachricht im bestehenden Ticket. Sonst stellen Sie die neue Anfrage einfach ab.</span>
      </div>
    </div>
  );
}

/**
 * Antragsformular. Mit `preview` (Administration → Katalog → Vorschau) wird nur geprüft, nichts gesendet.
 */
export function RequestFormBody({ item, preview, onClose, initialText = '' }: { item: CatalogItemDetail; preview?: boolean; onClose?: () => void; initialText?: string }) {
  const navigate = useNavigate();
  const snack = useSnackbar();

  // Vorbelegung aus dem Assistenten (?text=…): erste Zeile als Kurzbeschreibung, alles als Beschreibung
  const [title, setTitle] = useState(() => initialText.split('\n')[0]!.trim().slice(0, 160));
  const [description, setDescription] = useState(() => initialText.trim().slice(0, 4000));
  const [approver, setApprover] = useState('');
  const [values, setValues] = useState<FormValues>({});
  const [group, setGroup] = useState<GroupState>(emptyGroup);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const { me } = useAuth();

  // Felder mit "prefill" aus dem eigenen Profil vorbelegen (z. B. E-Mail Antragsteller/in)
  useEffect(() => {
    if (!item) return;
    const pre: FormValues = {};
    for (const f of item.form_schema.fields) {
      // Personalnummer = Anmeldename, aber nur wenn er auch so aussieht (alte Namen wie max.mustermann nicht)
      const pn = /^[169][0-9]{7}$/.test(me.username) ? me.username : null;
      const v = f.prefill === 'email' ? me.email : f.prefill === 'name' ? me.name : f.prefill === 'personnelNo' ? pn : null;
      if (v) pre[f.name] = v;
    }
    if (Object.keys(pre).length > 0) setValues((cur) => ({ ...pre, ...cur }));
  }, [item, me.email, me.name, me.username]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateAll(item.form_schema, values);
    if (title.trim().length < 3) errs['__title'] = 'Bitte eine Kurzbeschreibung mit mindestens 3 Zeichen angeben';
    if (item.requires_approval && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(approver.trim())) {
      errs['__approver'] = 'Bitte die E-Mail-Adresse Ihrer/Ihres Vorgesetzten angeben';
    }
    if (item.allow_group) Object.assign(errs, validateGroup(group));
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      const first = Object.keys(errs)[0]!;
      const groupTarget = first.startsWith('__p') ? `g-name-${first.slice(3)}` : first === '__dept' ? 'g-dept' : first === '__deptCount' ? 'g-count' : first === '__group' ? 'g-name-0' : null;
      const target = groupTarget ?? (first === '__title' ? 'f-title' : first === '__approver' ? 'f-approver' : first === '__oneOf' ? `f-${item.form_schema.requireOneOf?.[0] ?? ''}` : `f-${first}`);
      document.getElementById(target)?.focus();
      return;
    }
    if (preview) { snack('Vorschau: alle Angaben sind gültig – es wurde nichts gesendet.'); return; }
    // Leere Zeilen entfernen, damit Fehlermeldungen des Servers (Index) zur Anzeige passen
    if (group.mode === 'persons') {
      const compact = group.persons.filter((p) => p.name.trim() || p.personnelNo.trim() || p.email.trim());
      if (compact.length !== group.persons.length) setGroup({ ...group, persons: compact });
    }
    setBusy(true);
    setSubmitError(null);
    try {
      const res = await api.post<{ id: string; number: string }>('/api/tickets', {
        catalogItemId: item.id,
        title: title.trim(),
        description: description.trim(),
        formData: toPayload(item.form_schema, values),
        ...(item.requires_approval ? { approverEmail: approver.trim() } : {}),
        ...(item.allow_group && group.mode !== 'self' ? { beneficiaries: groupPayload(group) } : {}),
      });
      snack(`Anfrage ${res.number} wurde erstellt`);
      navigate(`/tickets/${res.id}`, { replace: true });
    } catch (err) {
      setSubmitError(err);
      if (err instanceof ApiError) {
        const fieldErrs: Record<string, string> = {};
        for (const i of err.issues) {
          const pm = /^beneficiaries\.persons\.(\d+)/.exec(i.path);
          const key = pm ? `__p${pm[1]}`
            : i.path.startsWith('beneficiaries.department') ? '__dept'
              : i.path.startsWith('beneficiaries') ? '__group'
                : i.path === 'approverEmail' ? '__approver' : i.path.replace(/^formData\./, '') || '__oneOf';
          fieldErrs[key] = i.message;
        }
        if (err.code?.startsWith('approver_')) fieldErrs['__approver'] = err.message;
        if (err.code?.startsWith('beneficiary_') || err.code === 'group_not_allowed') fieldErrs['__group'] = err.message;
        setErrors(fieldErrs);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {preview ? (
        <div className="banner tone-info"><Icon name="info" />
          <div>So sehen Mitarbeitende diesen Antrag (mit Ihren Profildaten vorbelegt). „Prüfen“ testet die Pflichtfelder – es wird kein Ticket erstellt.</div>
        </div>
      ) : (
        <nav className="breadcrumb" aria-label="Brotkrumen">
          <Link to="/katalog">Katalog</Link><Icon name="chevron" size={18} />
          <Link to={`/katalog/${item.category_id}`}>{item.category_name}</Link><Icon name="chevron" size={18} />
          <span aria-current="page">{item.name}</span>
        </nav>
      )}
      <div className={`split${preview ? ' request-preview' : ''}`}>
        <form className="card stack" onSubmit={onSubmit} noValidate aria-labelledby="form-title">
          {preview ? <h3 id="form-title" className="headline-l">{item.name}</h3> : <h1 id="form-title" className="headline-l">{item.name}</h1>}
          <p className="muted">{item.description}</p>
          {!preview ? <OwnSimilarHint itemId={item.id} text={`${title} ${description}`} /> : null}
          <ErrorBanner error={submitError} />

          <div className="form-grid">
            <div className={`field span-all ${errors['__title'] ? 'invalid' : ''}`}>
              <label htmlFor="f-title">Kurzbeschreibung<span className="req" aria-hidden="true"> *</span></label>
              <input id="f-title" className="input" value={title} maxLength={160} required aria-required
                aria-invalid={errors['__title'] ? true : undefined} aria-describedby="f-title-desc"
                placeholder="z. B. Ersatz-Notebook für defektes Gerät" onChange={(e) => setTitle(e.target.value)} />
              <span id="f-title-desc" className="supporting">{errors['__title'] ?? 'Erscheint als Titel Ihres Tickets'}</span>
            </div>
          </div>

          {errors['__oneOf'] ? (
            <div className="banner tone-error" role="alert"><Icon name="warning" />{errors['__oneOf']}</div>
          ) : item.form_schema.requireOneOf ? (
            <div className="banner tone-neutral"><Icon name="info" />{item.form_schema.requireOneOfHint ?? 'Bitte mindestens eine Position angeben.'}</div>
          ) : null}
          <DynamicForm schema={item.form_schema} values={values} errors={errors}
            onChange={(n, v) => { setValues((s) => ({ ...s, [n]: v })); setErrors((s) => { const c = { ...s }; delete c[n]; delete c['__oneOf']; return c; }); }} />

          {item.allow_group ? (
            <GroupRecipients value={group} errors={errors}
              onChange={(g) => { setGroup(g); setErrors((s) => { const c: Record<string, string> = {}; for (const [k, v] of Object.entries(s)) if (!/^__(p\d+|group|dept|deptCount)$/.test(k)) c[k] = v; return c; }); }} />
          ) : null}

          {item.requires_approval ? (
            <div className={`field ${errors['__approver'] ? 'invalid' : ''}`}>
              <label htmlFor="f-approver">E-Mail der/des Vorgesetzten (Freigabe)<span className="req" aria-hidden="true"> *</span></label>
              <input id="f-approver" className="input" type="email" autoComplete="off" maxLength={254} required aria-required
                value={approver} aria-invalid={errors['__approver'] ? true : undefined} aria-describedby="f-approver-desc"
                onChange={(e) => { setApprover(e.target.value); setErrors((s) => { const c = { ...s }; delete c['__approver']; return c; }); }} />
              <span id="f-approver-desc" className="supporting">
                {errors['__approver'] ?? 'Hat die Person ein Portal-Konto, erhält sie die Anfrage dort unter „Freigaben“. Sonst holt der Service Desk die Freigabe ein.'}
              </span>
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="f-desc">Weitere Hinweise (optional)</label>
            <textarea id="f-desc" className="textarea" maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
            <span className="supporting">Bitte keine Passwörter oder sonstigen Zugangsdaten angeben.</span>
          </div>

          <div className="row between">
            {preview ? <button type="button" className="btn text" onClick={onClose}>Vorschau schließen</button> : <Link to="/katalog" className="btn text">Abbrechen</Link>}
            <button type="submit" className="btn filled large" disabled={busy}>
              <Icon name={preview ? 'check' : 'send'} /> {preview ? 'Prüfen (wird nicht gesendet)' : busy ? 'Wird gesendet …' : 'Anfrage absenden'}
            </button>
          </div>
        </form>

        <aside className="stack sticky-side" aria-label="Hinweise zur Anfrage">
          <div className="card filled stack">
            <span className="title-m row"><Icon name="info" /> So geht es weiter</span>
            <ol className="body-m">
              <li>Ihre Anfrage erhält eine Ticketnummer (SR-…).</li>
              {item.allow_group ? <li>Brauchen mehrere Personen oder eine ganze Abteilung dasselbe? Ein Antrag genügt – wählen Sie oben „Mehrere Personen“ oder „Ganze Abteilung“.</li> : null}
              {item.requires_approval ? <li>Ihre Vorgesetzte bzw. Ihr Vorgesetzter genehmigt die Anfrage im Portal – erst danach beginnt die Bearbeitung.</li> : null}
              <li>Der Service Desk bearbeitet das Ticket – Rückfragen sehen Sie unter „Meine Tickets“.</li>
              <li>Nach der Lösung bestätigen Sie den Abschluss oder öffnen das Ticket erneut.</li>
            </ol>
          </div>
          <div className="card outlined stack">
            <span className="row"><span className="label-l">Standardpriorität</span><span className={`prio ${item.default_priority}`}>{PRIORITY_LABEL[item.default_priority]}</span></span>
            {item.requires_approval ? <span className="chip tone-warning"><Icon name="verified" size={16} /> Freigabe erforderlich</span> : null}
            {item.allow_group ? <span className="chip tone-secondary"><Icon name="group" size={16} /> Gruppenantrag möglich</span> : null}
          </div>
          {item.id !== 'vorschau' ? <RequestDurationHint itemId={item.id} /> : null}
        </aside>
      </div>
    </>
  );
}
