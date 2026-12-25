import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { CatalogItemDetail, SiteRef } from '../api/types';
import { useApprovers } from '../components/Approvers';
import { DynamicForm, toPayload, validateAll, type FormValues } from '../components/DynamicForm';
import { RequestDurationHint } from '../components/Forecast';
import { Icon } from '../components/Icon';
import { emptyGroup, GroupRecipients, groupPayload, validateGroup, type GroupState } from '../components/GroupRecipients';
import { ErrorBanner, PageLoader, useApi, useSnackbar } from '../components/ui';
import { PRIORITY_LABEL } from '../util/format';
import { useAuth } from '../auth/AuthProvider';
import { may } from '../util/rights';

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

  // Vorbelegung aus dem Assistenten (?text=…) als Hinweis; den Tickettitel bildet der Server
  const [description, setDescription] = useState(() => initialText.trim().slice(0, 4000));
  const [approver, setApprover] = useState('');
  const [values, setValues] = useState<FormValues>({});
  const [group, setGroup] = useState<GroupState>(emptyGroup);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const { me } = useAuth();
  // Dienststelle: bestimmt, welcher UHD das Ticket bekommt. Gibt es nur eine, ist nichts zu wählen.
  const sites = useApi(() => api.get<{ items: SiteRef[] }>('/api/sites'), []);
  const siteList = sites.data?.items ?? [];
  const [siteId, setSiteId] = useState('');
  const siteName = siteList.find((x) => x.id === siteId)?.name;
  // UHD/Administration: Ticket im Auftrag einer anderen Person (z. B. nach einem Anruf)
  const canOnBehalf = !preview && may(me, 'onbehalf', 'write');
  const [person, setPerson] = useState<Person | null>(null);
  // Vorauswahl: die eigene Dienststelle, im Auftrag die der anfragenden Person
  const homeId = (person ? person.home_site_id : me.homeSite?.id) ?? '';
  useEffect(() => { if (sites.data) setSiteId(sites.data.items.some((x) => x.id === homeId) ? homeId : ''); }, [sites.data, person?.sub, homeId]);
  const subject = person ?? { sub: me.sub, name: me.name, email: me.email, username: me.username };

  // Felder mit "prefill" aus dem Profil der anfragenden Person vorbelegen (z. B. E-Mail Antragsteller/in)
  useEffect(() => {
    if (!item) return;
    const pre: FormValues = {};
    for (const f of item.form_schema.fields) {
      if (!f.prefill) continue;
      // Personalnummer = Anmeldename, aber nur wenn er auch so aussieht (alte Namen wie max.mustermann nicht)
      const pn = /^[169][0-9]{7}$/.test(subject.username) ? subject.username : '';
      pre[f.name] = (f.prefill === 'email' ? subject.email : f.prefill === 'name' ? subject.name : f.prefill === 'personnelNo' ? pn : '') ?? '';
    }
    // beim Wechsel der Person die vorbelegten Felder neu setzen, alles andere bleibt
    if (Object.keys(pre).length > 0) setValues((cur) => (person ? { ...cur, ...pre } : { ...pre, ...cur }));
  }, [item, subject.sub]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateAll(item.form_schema, values);
    if (item.requires_approval && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(approver.trim())) {
      errs['__approver'] = 'Bitte die E-Mail-Adresse Ihrer/Ihres Vorgesetzten angeben';
    }
    if (siteList.length > 1 && !siteId) errs['__site'] = 'Bitte die Dienststelle wählen';
    if (item.allow_group) Object.assign(errs, validateGroup(group));
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      const first = errs['__site'] ? '__site' : Object.keys(errs)[0]!;
      const groupTarget = first.startsWith('__p') ? `g-name-${first.slice(3)}` : first === '__dept' ? 'g-dept' : first === '__deptCount' ? 'g-count' : first === '__group' ? 'g-name-0' : null;
      const target = groupTarget ?? (first === '__site' ? 'f-site' : first === '__approver' ? 'f-approver' : first === '__oneOf' ? `f-${item.form_schema.requireOneOf?.[0] ?? ''}` : `f-${first}`);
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
      const res = await api.post<{ id: string; number: string; visible?: boolean }>('/api/tickets', {
        catalogItemId: item.id,
        description: description.trim(),
        formData: toPayload(item.form_schema, values),
        ...(siteId ? { siteId } : {}),
        ...(item.requires_approval ? { approverEmail: approver.trim() } : {}),
        ...(item.allow_group && group.mode !== 'self' ? { beneficiaries: groupPayload(group) } : {}),
        ...(person ? { onBehalfOf: person.sub } : {}),
      });
      // Im Auftrag für eine andere Dienststelle: Das Ticket sieht nur noch der UHD dort
      const away = !!person && res.visible === false;
      snack(!person ? `Anfrage ${res.number} wurde erstellt`
        : away ? `Anfrage ${res.number} für ${person.name} erstellt. Sie liegt jetzt beim UHD ${siteName ?? 'der Dienststelle'}.` : `Anfrage ${res.number} für ${person.name} erstellt`);
      navigate(away ? '/support' : person ? `/support/tickets/${res.id}` : `/tickets/${res.id}`, { replace: true });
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
        if (err.code === 'site_required' || err.code === 'invalid_site') { fieldErrs['__site'] = err.message; setSiteId(''); sites.reload(); }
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
          {canOnBehalf ? <OnBehalfPicker person={person} onChange={setPerson} /> : null}
          {!preview && !person ? <OwnSimilarHint itemId={item.id} text={description} /> : null}
          <ErrorBanner error={submitError} />

          <ErrorBanner error={sites.error} />
          {siteList.length > 1 ? (
            <SiteField sites={siteList} value={siteId} error={errors['__site']}
              onChange={(v) => { setSiteId(v); setErrors((s) => { const c = { ...s }; delete c['__site']; return c; }); }} />
          ) : null}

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
            <ApproverField value={approver} error={errors['__approver']}
              onChange={(v) => { setApprover(v); setErrors((s) => { const c = { ...s }; delete c['__approver']; return c; }); }} />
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
              <li>Nach der Lösung können Sie das Ticket erneut öffnen, falls das Problem weiter besteht.</li>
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

/** Dienststelle des Anliegens: Nur der UHD dieser Dienststelle bekommt das Ticket. */
function SiteField({ sites, value, error, onChange }: { sites: SiteRef[]; value: string; error?: string | undefined; onChange: (v: string) => void }) {
  return (
    <div className={`field ${error ? 'invalid' : ''}`}>
      <label htmlFor="f-site">Dienststelle<span className="req" aria-hidden="true"> *</span></label>
      <select id="f-site" className="select" required aria-required value={value} aria-invalid={error ? true : undefined} aria-describedby="f-site-desc"
        onChange={(e) => onChange(e.target.value)}>
        <option value="">Bitte wählen …</option>
        {sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <span id="f-site-desc" className="supporting">{error ?? 'Um welche Dienststelle geht es? Der Service Desk dort bearbeitet Ihre Anfrage.'}</span>
    </div>
  );
}

/** E-Mail der/des Vorgesetzten – Vorschläge aus den freigeschalteten Abteilungsleitungen. */
function ApproverField({ value, error, onChange }: { value: string; error?: string | undefined; onChange: (v: string) => void }) {
  const approvers = useApprovers();
  const items = approvers.data?.items ?? [];
  const v = value.trim().toLowerCase();
  const match = items.find((a) => a.email === v);
  const looksComplete = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
  return (
    <div className={`field ${error ? 'invalid' : ''}`}>
      <label htmlFor="f-approver">E-Mail der/des Vorgesetzten (Freigabe)<span className="req" aria-hidden="true"> *</span></label>
      <input id="f-approver" className="input" type="email" autoComplete="off" maxLength={254} required aria-required list="f-approver-list"
        value={value} aria-invalid={error ? true : undefined} aria-describedby="f-approver-desc" onChange={(e) => onChange(e.target.value)} />
      <datalist id="f-approver-list">
        {items.map((a) => <option key={a.email} value={a.email}>{`${a.name} – ${a.department}`}</option>)}
      </datalist>
      <span id="f-approver-desc" className="supporting">
        {error ?? (match
          ? `✓ ${match.name}, Abteilungsleitung ${match.department} – erhält die Anfrage unter „Freigaben“.`
          : looksComplete
            ? 'Diese Person ist (noch) nicht als Abteilungsleitung freigeschaltet. Die Anfrage wartet, bis sie freigeschaltet ist oder der Service Desk die Freigabe einholt.'
            : 'Tippen Sie Name oder Adresse – freigeschaltete Abteilungsleitungen werden vorgeschlagen.')}
      </span>
    </div>
  );
}

interface Person { sub: string; name: string; username: string; email: string | null; home_site_id: string | null }

/** UHD/Administration: Für wen wird das Ticket angelegt? Suche nach vorhandenen Portal-Konten. */
function OnBehalfPicker({ person, onChange }: { person: Person | null; onChange: (p: Person | null) => void }) {
  const [mode, setMode] = useState<'me' | 'other'>(person ? 'other' : 'me');
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const h = window.setTimeout(() => setDebounced(q.trim()), 300); return () => window.clearTimeout(h); }, [q]);
  const found = useApi(() => (debounced.length >= 2
    ? api.get<{ items: Person[] }>('/api/support/people', { q: debounced })
    : Promise.resolve({ items: [] as Person[] })), [debounced]);
  return (
    <fieldset className="card outlined stack gap-sm on-behalf">
      <legend className="title-s">Für wen ist das Ticket?</legend>
      <div className="segmented" role="group" aria-label="Für wen">
        <button type="button" aria-pressed={mode === 'me'} onClick={() => { setMode('me'); onChange(null); }}>Für mich</button>
        <button type="button" aria-pressed={mode === 'other'} onClick={() => setMode('other')}><Icon name="call" size={16} />Für eine andere Person</button>
      </div>
      {mode === 'other' ? (person ? (
        <div className="row between wrap">
          <span><strong>{person.name}</strong> <span className="muted body-s">· <span className="mono">{person.username}</span>{person.email ? ` · ${person.email}` : ''}</span></span>
          <button type="button" className="btn text small" onClick={() => onChange(null)}>Andere Person wählen</button>
        </div>
      ) : (
        <div className="stack gap-sm">
          <div className="field">
            <label htmlFor="ob-q">Name, Personalnummer oder E-Mail</label>
            <input id="ob-q" className="input" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder="mind. 2 Zeichen" />
            <span className="supporting">Nur Personen, die sich schon einmal im Portal angemeldet haben. Die Person wird anfragende Person und erhält eine Benachrichtigung.</span>
          </div>
          {(found.data?.items ?? []).length > 0 ? (
            <ul className="plain-list stack gap-xs">
              {found.data!.items.map((p) => (
                <li key={p.sub}><button type="button" className="btn text small" onClick={() => onChange(p)}>
                  {p.name} · <span className="mono">{p.username}</span>{p.email ? ` · ${p.email}` : ''}</button></li>
              ))}
            </ul>
          ) : debounced.length >= 2 && !found.loading ? <span className="body-s muted">Kein Konto gefunden.</span> : null}
        </div>
      )) : null}
    </fieldset>
  );
}
