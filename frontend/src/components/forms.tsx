import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { api, ApiError } from '../api/client';
import { Icon } from './Icon';
import { Dialog, ErrorBanner } from './ui';

/** Eingaben eines Formulars, Text ohne Leerzeichen am Rand; angehakte Kästchen haben den Wert „1“. */
export type FieldValues = Record<string, string>;
export const must = (ok: unknown, message: string): void => { if (!ok) throw new ApiError(400, message); };

/** Fenster mit Formular: Absenden mit Ladezustand, Fehler bleiben im Fenster stehen. */
export function FormDialog({ title, submit, danger, wide, extra, onSubmit, onClose, children }: {
  title: string; submit?: string; danger?: boolean; wide?: boolean; extra?: ReactNode; children?: ReactNode;
  onSubmit?: (values: FieldValues, files: File[]) => Promise<unknown>; onClose: () => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const send = async (form: HTMLFormElement) => {
    if (busy || !onSubmit) return;
    setBusy(true); setError(null);
    const all = [...new FormData(form)];
    try {
      await onSubmit(
        Object.fromEntries(all.flatMap(([k, v]) => (typeof v === 'string' ? [[k, v.trim()]] : []))),
        all.flatMap(([, v]) => (typeof v !== 'string' && v.size > 0 ? [v] : [])),
      );
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open title={title} onClose={onClose} actions={<>
      {extra}{extra ? <span className="grow" /> : null}
      <button type="button" className="btn text" onClick={onClose}>{submit ? 'Abbrechen' : 'Schließen'}</button>
      {submit ? <button type="submit" form={id} className={`btn filled${danger ? ' danger' : ''}`} disabled={busy}>{submit}</button> : null}
    </>}>
      <form id={id} className={`stack${wide ? ' dialog-wide' : ''}`} onSubmit={(e) => { e.preventDefault(); void send(e.currentTarget); }}>
        {children}
        <ErrorBanner error={error} />
      </form>
    </Dialog>
  );
}

type Option = string | readonly [string, string];
/** Beschriftetes Feld; ohne „onValue“ behält der Browser den Wert, das Formular liest ihn beim Absenden. */
export function Field({ name, label, hint, all, options, area, defaultValue, value, onValue, ...rest }: {
  name: string; label: string; hint?: string; all?: boolean; options?: readonly Option[]; area?: boolean;
  defaultValue?: string | number; value?: string; onValue?: (v: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'defaultValue'>) {
  const id = useId();
  const bind = value === undefined ? { defaultValue: defaultValue ?? '' } : { value };
  return (
    <div className={`field${all ? ' span-all' : ''}`}>
      <label htmlFor={id}>{label}{rest.required ? <span className="req" aria-hidden="true"> *</span> : null}</label>
      {options ? (
        <select id={id} name={name} className="select" required={rest.required} {...bind} onChange={(e) => onValue?.(e.target.value)}>
          {options.map((o) => { const [v, l] = typeof o === 'string' ? [o, o] : o; return <option key={v} value={v}>{l}</option>; })}
        </select>
      ) : area ? (
        <textarea id={id} name={name} className="textarea" rows={3} maxLength={rest.maxLength ?? 500} required={rest.required} {...bind} onChange={(e) => onValue?.(e.target.value)} />
      ) : (
        <input id={id} name={name} className="input" type="text" maxLength={120} {...rest} {...bind} onChange={(e) => onValue?.(e.target.value)} />
      )}
      {hint ? <span className="supporting">{hint}</span> : null}
    </div>
  );
}

export function Check({ name, label, defaultChecked, required }: { name: string; label: string; defaultChecked?: boolean; required?: boolean }) {
  return <label className="checkbox"><input type="checkbox" name={name} value="1" defaultChecked={defaultChecked} required={required} /><span>{label}</span></label>;
}

/** Rückfrage vor einer Aktion, die sich nicht einfach zurücknehmen lässt. */
export function Confirm({ title, text, label, onYes, onClose }: { title: string; text: string; label: string; onYes: () => Promise<unknown>; onClose: () => void }) {
  return <FormDialog title={title} submit={label} danger onClose={onClose} onSubmit={onYes}><p className="body-m mt-0 mb-0">{text}</p></FormDialog>;
}

/* ---------------------------------------------------------------- Dateien */
export type FileKind = 'pdf' | 'photo' | 'both';
const ACCEPT: Record<FileKind, string> = { pdf: 'application/pdf,.pdf', photo: 'image/jpeg,image/png,image/webp', both: 'image/jpeg,image/png,image/webp,application/pdf' };
const KIND_TEXT: Record<FileKind, string> = { pdf: 'Nur PDF', photo: 'JPG, PNG oder WebP', both: 'JPG, PNG, WebP oder PDF' };
const MAX_FILE = 8 * 1024 * 1024;

/** Ablagefeld: mit „onFiles“ wird sofort übernommen, sonst gehen die Dateien mit dem Formular ab. */
export function DropZone({ label, kind, onFiles, busy }: { label: string; kind: FileKind; onFiles?: (f: File[]) => void; busy?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState('');
  const [over, setOver] = useState(false);
  const taken = (input: HTMLInputElement) => {
    const list = [...(input.files ?? [])];
    if (!onFiles) { setNames(list.map((f) => f.name).join(', ')); return; }
    if (list.length) onFiles(list);
    input.value = '';
  };
  return (
    <label className={`drop${over ? ' over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (ref.current && e.dataTransfer.files.length && !busy) { ref.current.files = e.dataTransfer.files; taken(ref.current); } }}>
      <Icon name="upload" size={28} />
      <span>{busy ? 'Wird hochgeladen …' : names || label}<small>{KIND_TEXT[kind]}, bis 8 MB</small></span>
      <input ref={ref} type="file" name="files" multiple className="sr-only" accept={ACCEPT[kind]} disabled={busy} onChange={(e) => taken(e.target)} />
    </label>
  );
}

/** Erkennt den Inhalt, nicht die Dateiendung (der Server prüft genauso). */
async function kindOf(f: File): Promise<'pdf' | 'image' | null> {
  const b = new Uint8Array(await f.slice(0, 12).arrayBuffer());
  const s = String.fromCharCode(...b);
  if (s.startsWith('%PDF-')) return 'pdf';
  return (b[0] === 0xff && b[1] === 0xd8) || s.startsWith('\x89PNG') || (s.startsWith('RIFF') && s.slice(8) === 'WEBP') ? 'image' : null;
}
/** Verkleinert auf 1600 px und schreibt das Bild neu; dabei entfallen auch Aufnahmeort und andere Metadaten. */
async function shrink(f: File): Promise<Blob> {
  const img = await createImageBitmap(f).catch(() => { throw new ApiError(400, `„${f.name}“ konnte nicht als Bild gelesen werden.`); });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); img.close();
  const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
  if (!out) throw new ApiError(400, `„${f.name}“ konnte nicht verarbeitet werden.`);
  return out;
}
const base64 = (b: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] ?? '');
  r.onerror = () => no(r.error);
  r.readAsDataURL(b);
});
export interface ReadyFile { name: string; data: string }
/** Prüft und verkleinert alle Dateien, bevor irgendetwas gespeichert wird. */
export async function prepareFiles(files: File[], kind: FileKind): Promise<ReadyFile[]> {
  const out: ReadyFile[] = [];
  for (const f of files) {
    const is = await kindOf(f);
    must(is && (kind === 'both' || (kind === 'pdf') === (is === 'pdf')), kind === 'pdf' ? `„${f.name}“ ist keine PDF-Datei.` : `„${f.name}“ hat das falsche Format (${KIND_TEXT[kind]}).`);
    const blob = is === 'image' ? await shrink(f) : f;
    must(blob.size <= MAX_FILE, `„${f.name}“ ist größer als 8 MB.`);
    const name = is === 'image' ? `${f.name.replace(/\.[^.]+$/, '')}.jpg` : f.name;
    out.push({ name: name.slice(-120), data: await base64(blob) });
  }
  return out;
}

/* ---------------------------------------------------------------- Bilder mit Anmeldung */
const cache = new Map<string, Promise<string>>();
export function imageUrl(id: string): Promise<string> {
  let p = cache.get(id);
  if (!p) {
    p = api.blob(`/api/fleet/files/${id}`).then((b) => URL.createObjectURL(b));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
/** Bild aus dem Portal; bis es da ist (oder ohne Bild) steht ein Symbol an der Stelle. */
export function Photo({ id, icon, className, alt = '' }: { id?: string | null; icon: string; className: string; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (id) imageUrl(id).then((u) => { if (alive) setUrl(u); }).catch(() => undefined);
    return () => { alive = false; };
  }, [id]);
  return url ? <img className={className} src={url} alt={alt} />
    : <span className={`${className} tone-neutral`} role={alt ? 'img' : undefined} aria-label={alt || undefined}><Icon name={icon} size={className.includes('v-thumb') ? 20 : 56} /></span>;
}
