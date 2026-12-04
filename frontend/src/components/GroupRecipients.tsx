import { useState } from 'react';
import type { BeneficiariesPayload, PersonInput } from '../api/types';
import { Icon } from './Icon';
import { Dialog, Segmented } from './ui';

/**
 * "Für wen ist die Anfrage?" – nur bei Katalogeinträgen mit Gruppenantrag.
 * Für mich / für mehrere Personen (Liste, auch per Einfügen aus Excel) / für eine ganze Abteilung.
 */
export type GroupMode = 'self' | 'persons' | 'department';
export interface GroupState {
  mode: GroupMode;
  persons: PersonInput[];
  department: { name: string; memberCount: string; includeFuture: boolean; note: string };
}
export const MAX_PERSONS = 200;
export const emptyGroup = (): GroupState => ({
  mode: 'self',
  persons: [{ name: '', personnelNo: '', email: '' }],
  department: { name: '', memberCount: '', includeFuture: false, note: '' },
});

const PNO = /^[169][0-9]{7}$/; // Personalnummer: 8 Ziffern, beginnt mit 1, 6 oder 9
const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const isEmptyRow = (p: PersonInput) => !p.name.trim() && !p.personnelNo.trim() && !p.email.trim();

/** Prüft die Angaben; Schlüssel "__group" für allgemeine Fehler, "__p{i}" je Zeile. */
export function validateGroup(g: GroupState): Record<string, string> {
  const errs: Record<string, string> = {};
  if (g.mode === 'department') {
    if (g.department.name.trim().length < 2) errs['__dept'] = 'Bitte die Abteilung angeben';
    const n = g.department.memberCount.trim();
    if (n && (!/^\d{1,6}$/.test(n) || Number(n) < 1)) errs['__deptCount'] = 'Bitte eine ganze Zahl angeben';
    return errs;
  }
  if (g.mode !== 'persons') return errs;
  const rows = g.persons.filter((p) => !isEmptyRow(p));
  if (rows.length === 0) errs['__group'] = 'Bitte mindestens eine Person eintragen';
  if (rows.length > MAX_PERSONS) errs['__group'] = `Höchstens ${MAX_PERSONS} Personen je Antrag – bitte aufteilen oder als Abteilung beantragen`;
  const seenNo = new Set<string>();
  const seenMail = new Set<string>();
  g.persons.forEach((p, i) => {
    if (isEmptyRow(p)) return;
    const name = p.name.trim(); const no = p.personnelNo.trim(); const mail = p.email.trim().toLowerCase();
    let msg = '';
    if (name.length < 2) msg = 'Name fehlt';
    else if (!no && !mail) msg = 'Personalnummer oder E-Mail angeben';
    else if (no && !PNO.test(no)) msg = 'Personalnummer: 8 Ziffern, beginnt mit 1, 6 oder 9';
    else if (mail && !MAIL.test(mail)) msg = 'Ungültige E-Mail-Adresse';
    else if (no && seenNo.has(no.toLowerCase())) msg = 'Personalnummer doppelt';
    else if (mail && seenMail.has(mail)) msg = 'E-Mail doppelt';
    if (no) seenNo.add(no.toLowerCase());
    if (mail) seenMail.add(mail);
    if (msg) errs[`__p${i}`] = msg;
  });
  return errs;
}

export function groupPayload(g: GroupState): BeneficiariesPayload | undefined {
  if (g.mode === 'persons') {
    return {
      mode: 'persons',
      persons: g.persons.filter((p) => !isEmptyRow(p)).map((p) => ({
        name: p.name.trim(), personnelNo: p.personnelNo.trim(), email: p.email.trim().toLowerCase(),
      })),
    };
  }
  if (g.mode === 'department') {
    const n = g.department.memberCount.trim();
    return {
      mode: 'department',
      department: {
        name: g.department.name.trim(),
        ...(n ? { memberCount: Number(n) } : {}),
        includeFuture: g.department.includeFuture,
        note: g.department.note.trim(),
      },
    };
  }
  return undefined;
}

/**
 * Personen aus Excel oder Outlook einfügen. Je Zeile eine Person: Name, Personalnummer, E-Mail in
 * beliebiger Reihenfolge, getrennt durch Tabulator oder Semikolon. Eine Outlook-Empfängerzeile
 * ("Anna Müller <anna@firma.de>; Ben Schulz <ben@firma.de>") wird in einzelne Personen zerlegt.
 * "Müller, Anna" bleibt als Name erhalten (Komma trennt nur zwischen E-Mail-Empfängern).
 */
export function parsePasted(text: string): PersonInput[] {
  const chunks: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const mails = line.match(/[^@\s<>;,]+@[^@\s<>;,]+/g) ?? [];
    if (mails.length > 1) {
      // mehrere Empfänger in einer Zeile: an ; oder , trennen, aber nur zwischen Einträgen mit E-Mail
      chunks.push(...line.split(/;|(?<=>)\s*,|(?<=@[^\s,;<>]+)\s*,/).map((c) => c.trim()).filter(Boolean));
    } else {
      chunks.push(line);
    }
  }
  const out: PersonInput[] = [];
  for (const chunk of chunks) {
    let personnelNo = '';
    let email = '';
    const rest: string[] = [];
    for (const part of chunk.split(/\t|;/).map((x) => x.trim()).filter(Boolean)) {
      const angle = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>$/.exec(part);
      if (angle) {
        if (!email) email = angle[2]!;
        const n = angle[1]!.trim().replace(/^"|"$/g, '').trim();
        if (n) rest.push(n);
      } else if (!email && MAIL.test(part)) {
        email = part;
      } else if (!personnelNo && PNO.test(part)) {
        personnelNo = part;
      } else {
        rest.push(part);
      }
    }
    let name = rest.join(' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    // Nur E-Mail angegeben: Namen aus der Adresse vorschlagen (anna.mueller@ -> Anna Mueller)
    if (!name && email) {
      name = (email.split('@')[0] ?? '').split(/[._-]+/).filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ').slice(0, 120);
    }
    if (name || personnelNo || email) out.push({ name, personnelNo, email: email.toLowerCase() });
  }
  return out.slice(0, MAX_PERSONS);
}

export function GroupRecipients({ value, onChange, errors }: {
  value: GroupState; onChange: (g: GroupState) => void; errors: Record<string, string>;
}) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const set = (patch: Partial<GroupState>) => onChange({ ...value, ...patch });
  const setPerson = (i: number, patch: Partial<PersonInput>) =>
    set({ persons: value.persons.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const filled = value.persons.filter((p) => !isEmptyRow(p)).length;

  const importPasted = () => {
    const rows = parsePasted(pasteText);
    const keep = value.persons.filter((p) => !isEmptyRow(p));
    set({ persons: [...keep, ...rows].slice(0, MAX_PERSONS) });
    setPasteText('');
    setPasteOpen(false);
  };

  return (
    <fieldset className="stack group-box">
      <legend className="title-m">Für wen ist die Anfrage?</legend>
      <Segmented<GroupMode> label="Für wen ist die Anfrage?" value={value.mode} onChange={(mode) => set({ mode })}
        options={[
          { value: 'self', label: 'Für mich' },
          { value: 'persons', label: 'Mehrere Personen' },
          { value: 'department', label: 'Ganze Abteilung' },
        ]} />

      {value.mode === 'persons' ? (
        <div className="stack">
          <p className="body-m muted">
            Ein Antrag für alle – der Service Desk richtet den Zugriff für jede Person ein und hakt sie einzeln ab.
            Je Person Name sowie Personalnummer und/oder dienstliche E-Mail. Personen mit Portal-Konto werden benachrichtigt.
          </p>
          {errors['__group'] ? <div className="banner tone-error" role="alert"><Icon name="warning" />{errors['__group']}</div> : null}
          <div className="table-wrap">
            <table className="data group-table">
              <caption className="sr-only">Personen, für die der Antrag gilt</caption>
              <thead><tr><th>#</th><th>Name *</th><th>Personalnummer</th><th>E-Mail (dienstlich)</th><th className="col-actions"><span className="sr-only">Aktionen</span></th></tr></thead>
              <tbody>
                {value.persons.map((p, i) => {
                  const err = errors[`__p${i}`];
                  return (
                    <tr key={i}>
                      <td className="muted">{i + 1}</td>
                      <td>
                        <input id={`g-name-${i}`} className="input" value={p.name} maxLength={120} aria-label={`Name Person ${i + 1}`}
                          aria-invalid={err ? true : undefined} aria-describedby={err ? `g-err-${i}` : undefined}
                          onChange={(e) => setPerson(i, { name: e.target.value })} />
                        {err ? <span id={`g-err-${i}`} className="supporting error-text">{err}</span> : null}
                      </td>
                      <td><input className="input mono" value={p.personnelNo} maxLength={8} inputMode="numeric" aria-label={`Personalnummer Person ${i + 1}`}
                        onChange={(e) => setPerson(i, { personnelNo: e.target.value })} /></td>
                      <td><input className="input" type="email" value={p.email} maxLength={254} autoComplete="off" aria-label={`E-Mail Person ${i + 1}`}
                        onChange={(e) => setPerson(i, { email: e.target.value })} /></td>
                      <td className="col-actions">
                        <button type="button" className="icon-btn" aria-label={`Person ${i + 1} entfernen`} title="Entfernen"
                          disabled={value.persons.length === 1 && isEmptyRow(p)}
                          onClick={() => set({ persons: value.persons.length === 1 ? [{ name: '', personnelNo: '', email: '' }] : value.persons.filter((_, j) => j !== i) })}>
                          <Icon name="delete" size={20} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row between">
            <div className="row">
              <button type="button" className="btn tonal small" disabled={value.persons.length >= MAX_PERSONS}
                onClick={() => { set({ persons: [...value.persons, { name: '', personnelNo: '', email: '' }] }); setTimeout(() => document.getElementById(`g-name-${value.persons.length}`)?.focus(), 0); }}>
                <Icon name="person_add" size={18} /> Person hinzufügen
              </button>
              <button type="button" className="btn text small" onClick={() => setPasteOpen(true)}>
                <Icon name="upload" size={18} /> Liste einfügen
              </button>
            </div>
            <span className="body-s muted" aria-live="polite">{filled} {filled === 1 ? 'Person' : 'Personen'}</span>
          </div>
        </div>
      ) : null}

      {value.mode === 'department' ? (
        <div className="form-grid">
          <div className={`field ${errors['__dept'] ? 'invalid' : ''}`}>
            <label htmlFor="g-dept">Abteilung / Team<span className="req" aria-hidden="true"> *</span></label>
            <input id="g-dept" className="input" value={value.department.name} maxLength={120} required aria-required
              aria-invalid={errors['__dept'] ? true : undefined} aria-describedby="g-dept-desc"
              onChange={(e) => set({ department: { ...value.department, name: e.target.value } })} />
            <span id="g-dept-desc" className="supporting">{errors['__dept'] ?? 'z. B. Vertrieb Nord oder Kostenstelle 4711'}</span>
          </div>
          <div className={`field ${errors['__deptCount'] ? 'invalid' : ''}`}>
            <label htmlFor="g-count">Ungefähre Anzahl Personen</label>
            <input id="g-count" className="input" inputMode="numeric" value={value.department.memberCount} maxLength={6}
              aria-invalid={errors['__deptCount'] ? true : undefined} aria-describedby="g-count-desc"
              onChange={(e) => set({ department: { ...value.department, memberCount: e.target.value } })} />
            <span id="g-count-desc" className="supporting">{errors['__deptCount'] ?? 'Optional, hilft bei der Prüfung'}</span>
          </div>
          <label className="checkbox span-all">
            <input type="checkbox" checked={value.department.includeFuture}
              onChange={(e) => set({ department: { ...value.department, includeFuture: e.target.checked } })} />
            Auch künftige Mitglieder der Abteilung sollen den Zugriff automatisch erhalten (über die Abteilungsgruppe)
          </label>
          <div className="field span-all">
            <label htmlFor="g-note">Hinweis zur Abteilung (optional)</label>
            <input id="g-note" className="input" value={value.department.note} maxLength={500}
              placeholder="z. B. ohne Auszubildende" onChange={(e) => set({ department: { ...value.department, note: e.target.value } })} />
          </div>
        </div>
      ) : null}

      <Dialog open={pasteOpen} title="Liste einfügen" onClose={() => setPasteOpen(false)}
        actions={<>
          <button type="button" className="btn text" onClick={() => setPasteOpen(false)}>Abbrechen</button>
          <button type="button" className="btn filled" disabled={!pasteText.trim()} onClick={importPasted}>
            {(() => { const n = parsePasted(pasteText).length; return n ? `${n} ${n === 1 ? 'Person' : 'Personen'} übernehmen` : 'Übernehmen'; })()}
          </button>
        </>}>
        <div className="stack">
          <p className="body-m">Eine Person pro Zeile – z. B. aus Excel kopiert oder aus der Empfängerzeile in Outlook.
            Erkannt werden Name, Personalnummer und E-Mail, getrennt durch Tabulator oder Semikolon.</p>
          <textarea className="textarea mono" rows={8} value={pasteText} aria-label="Liste der Personen" autoFocus
            placeholder={'Anna Müller; 104711; anna.mueller@firma.de\nBen Schulz; 104712\nCarla Weber <carla.weber@firma.de>'}
            onChange={(e) => setPasteText(e.target.value)} />
        </div>
      </Dialog>
    </fieldset>
  );
}
