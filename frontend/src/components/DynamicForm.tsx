import type { FieldDef, FormSchema, WhenCond } from '../api/types';

export type FormValues = Record<string, string | number | boolean | undefined>;

/** Alle Vergleiche einer when-Bedingung */
export function whenConditions(w: NonNullable<FieldDef['when']>): WhenCond[] {
  return 'anyOf' in w ? w.anyOf : 'allOf' in w ? w.allOf : [w];
}

/** Bedingtes Feld aktiv? when: {field, equals} | {anyOf: [...]} (ODER) | {allOf: [...]} (UND) */
export function isActive(f: FieldDef, values: FormValues): boolean {
  const w = f.when;
  if (!w) return true;
  const hit = (c: WhenCond) => values[c.field] === c.equals;
  if ('anyOf' in w) return w.anyOf.some(hit);
  if ('allOf' in w) return w.allOf.every(hit);
  return hit(w);
}

function isFilled(v: FormValues[string]): boolean {
  if (v === undefined || v === '' || v === false) return false;
  if (typeof v === 'number') return !Number.isNaN(v) && v > 0;
  return true;
}

/** Pflichtfeld – fest (required) oder abhängig davon, ob eines der requiredIfAny-Felder ausgefüllt ist. */
export function isRequired(f: FieldDef, values: FormValues): boolean {
  return !!f.required || (!!f.requiredIfAny && f.requiredIfAny.some((n) => isFilled(values[n])));
}

/** Clientseitige Vorprüfung (Komfort) – maßgeblich ist die serverseitige Validierung. */
export function validateField(f: FieldDef, v: FormValues[string], required = !!f.required): string | null {
  const empty = v === undefined || v === '' || (f.type === 'number' && Number.isNaN(v));
  if (required && f.type === 'checkbox' && v !== true) return 'Bitte bestätigen';
  if (required && f.type !== 'checkbox' && empty) return `${f.label} ist ein Pflichtfeld`;
  if (empty) return null;
  if ((f.type === 'text' || f.type === 'textarea' || f.type === 'email') && typeof v === 'string') {
    if (f.maxLength && v.length > f.maxLength) return `Maximal ${f.maxLength} Zeichen`;
    if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'Bitte eine gültige E-Mail-Adresse eingeben';
    if (f.pattern) {
      try {
        if (!new RegExp(f.pattern, 'u').test(v)) return 'Ungültiges Format';
      } catch {
        /* Muster wird serverseitig geprüft */
      }
    }
  }
  if (f.type === 'number' && typeof v === 'number') {
    if (f.min !== undefined && v < f.min) return `Mindestens ${f.min}`;
    if (f.max !== undefined && v > f.max) return `Höchstens ${f.max}`;
  }
  return null;
}

export function validateAll(schema: FormSchema, values: FormValues): Record<string, string> {
  const errs: Record<string, string> = {};
  for (const f of schema.fields) {
    if (!isActive(f, values)) continue;
    const e = validateField(f, values[f.name], isRequired(f, values));
    if (e) errs[f.name] = e;
  }
  if (schema.requireOneOf && !schema.requireOneOf.some((n) => isFilled(values[n]))) {
    errs['__oneOf'] = schema.requireOneOfHint ?? 'Bitte mindestens eine Position angeben';
  }
  return errs;
}

/** Entfernt leere optionale Werte vor dem Senden. */
export function toPayload(schema: FormSchema, values: FormValues): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of schema.fields) {
    if (!isActive(f, values)) continue;
    const v = values[f.name];
    if (f.type === 'checkbox') out[f.name] = v === true;
    else if (v !== undefined && v !== '' && !(typeof v === 'number' && Number.isNaN(v))) out[f.name] = v;
  }
  return out;
}

export function DynamicForm({
  schema, values, errors, onChange,
}: {
  schema: FormSchema;
  values: FormValues;
  errors: Record<string, string>;
  onChange: (name: string, value: FormValues[string]) => void;
}) {
  // Häkchen, von denen andere Felder abhängen (z. B. "Mail-Postfach"), stehen als Schalter in einer eigenen Zeile
  const toggles = new Set(schema.fields.flatMap((x) => (x.when ? whenConditions(x.when).map((c) => c.field) : [])));
  return (
    <div className="form-grid">
      {schema.fields.filter((f) => isActive(f, values)).map((f, i, active) => {
        const heading = f.section && f.section !== active[i - 1]?.section
          ? <h3 key={`s-${f.name}`} className="form-section span-all title-s">{f.section}</h3> : null;
        return [heading, renderField(f)];
      })}
    </div>
  );

  function renderField(f: FieldDef) {
        const id = `f-${f.name}`;
        const err = errors[f.name];
        const descId = err || f.help ? `${id}-desc` : undefined;
        const req = isRequired(f, values);
        const common = {
          id,
          name: f.name,
          'aria-invalid': err ? true : undefined,
          'aria-describedby': descId,
          'aria-required': req || undefined,
        };
        const wide = f.type === 'textarea' || (f.type === 'checkbox' && (f.required === true || toggles.has(f.name)));
        if (f.type === 'checkbox') {
          // Pflicht-Bestätigungen über die volle Breite, Auswahl-Häkchen kompakt im Raster
          return (
            <div key={f.name} className={`field ${wide ? 'span-all' : ''} ${err ? 'invalid' : ''}`}>
              <label className="checkbox" htmlFor={id}>
                <input type="checkbox" {...common} checked={values[f.name] === true} onChange={(e) => onChange(f.name, e.target.checked)} />
                <span>{f.label}</span>
              </label>
              {descId ? <span id={descId} className="supporting">{err ?? f.help}</span> : null}
            </div>
          );
        }
        return (
          <div key={f.name} className={`field ${wide ? 'span-all' : ''} ${err ? 'invalid' : ''}`}>
            <label htmlFor={id}>{f.label}{req ? <span className="req" aria-hidden="true"> *</span> : null}</label>
            {f.type === 'select' ? (
              <select className="select" {...common} value={String(values[f.name] ?? '')} onChange={(e) => onChange(f.name, e.target.value)}>
                <option value="">Bitte wählen …</option>
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea className="textarea" {...common} maxLength={f.maxLength ?? 2000} value={String(values[f.name] ?? '')}
                onChange={(e) => onChange(f.name, e.target.value)} />
            ) : f.type === 'number' ? (
              <input className="input" type="number" inputMode="numeric" {...common} min={f.min} max={f.max}
                value={values[f.name] === undefined || Number.isNaN(values[f.name]) ? '' : String(values[f.name])}
                onChange={(e) => onChange(f.name, e.target.value === '' ? undefined : Number(e.target.value))} />
            ) : (
              <input className="input" type={f.type === 'email' ? 'email' : f.type === 'date' ? 'date' : 'text'} {...common}
                maxLength={f.maxLength ?? (f.type === 'date' ? 10 : 200)}
                autoComplete={f.type === 'email' ? 'email' : 'off'}
                value={String(values[f.name] ?? '')} onChange={(e) => onChange(f.name, e.target.value)} />
            )}
            {descId ? <span id={descId} className="supporting">{err ?? f.help}</span> : null}
          </div>
        );
  }
}
