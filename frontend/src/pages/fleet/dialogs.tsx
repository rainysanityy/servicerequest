import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { Check, Confirm, DropZone, Field, FormDialog, must, prepareFiles } from '../../components/forms';
import { Icon } from '../../components/Icon';
import { useSnackbar } from '../../components/ui';
import { DAY, fRange, fromInput, fWhen, HOUR, ms, nextHour, toInput } from '../../util/when';
import {
  BLOCK_STATE, blockState, DAMAGE_STATE, daysTo, FUEL, km, needsKm, PLACES, REASONS, SEVERITY, TANK, TYPE_OPTIONS, TYPES, type FileInfo, type Vehicle,
} from './model';
import { Chip, FileRow, ImageDialog, Kv, sendFiles, Shots, useFleet, type DialogKind } from './shared';

/** Alle Fenster der KFZ-Stelle; welches offen ist, steht im FleetCtx. */
export function FleetDialogs({ d }: { d: DialogKind }) {
  switch (d.kind) {
    case 'trip': return <TripDialog id={d.id} vehicle={d.vehicle} />;
    case 'issue': return <IssueDialog id={d.id} />;
    case 'return': return <ReturnDialog id={d.id} />;
    case 'extend': return <ExtendDialog id={d.id} />;
    case 'reject': case 'cancel': return <StopDialog id={d.id} kind={d.kind} />;
    case 'vehicle': return <VehicleDialog id={d.id} />;
    case 'newDamage': return <NewDamageDialog vehicle={d.vehicle} trip={d.trip} />;
    case 'damage': return <DamageDialog id={d.id} />;
    case 'newBlock': return <BlockDialog vehicle={d.vehicle} />;
    case 'editBlock': return <BlockDialog id={d.id} />;
    case 'block': return <BlockInfo id={d.id} />;
    case 'view': return <ViewDialog d={d} />;
  }
}
function ViewDialog({ d }: { d: Extract<DialogKind, { kind: 'view' }> }) {
  const { open } = useFleet();
  return <ImageDialog file={d.file} onClose={() => open(null)} />;
}
/** Schließen, neu laden, melden – der gemeinsame Abschluss jedes Fensters */
function useDone() {
  const { open, reload } = useFleet();
  const snack = useSnackbar();
  return { close: () => open(null), done: (msg: string) => { open(null); reload(); snack(msg); }, snack };
}
/** Dateien erst nach dem Vorgang: Scheitert nur das Hochladen, bleibt der Vorgang und eine Meldung sagt es. */
const attach = (send: Promise<void>, snack: (t: string, e?: boolean) => void) => send.catch(() => snack('Die Dateien konnten nicht hochgeladen werden. Bitte dort noch einmal versuchen.', true));
const affectedNote = (list: string[]) => (list.length ? ` Betroffen: ${list.join(', ')}` : '');
const vehicleLabel = (v: Vehicle) => `${v.plate} · ${v.name} (${TYPES[v.type]?.[0]})`;

function TripDialog({ id, vehicle }: { id?: string; vehicle?: string }) {
  const { fleet } = useFleet();
  const { close, done, snack } = useDone();
  const navigate = useNavigate();
  const t = id ? fleet.trips.find((x) => x.id === id) : undefined;
  const [from, setFrom] = useState(toInput(t?.starts_at ?? nextHour()));
  const [to, setTo] = useState(toInput(t?.ends_at ?? nextHour() + 8 * HOUR));
  const [v, setV] = useState(t?.vehicle_id ?? vehicle ?? '');
  const ok = !!from && to > from;
  const rows = fleet.active.map((x) => ({ x, hit: ok ? fleet.conflicts(x.id, ms(from), ms(to), id)[0] : undefined })).sort((a, b) => Number(!!a.hit) - Number(!!b.hit));
  const chosen = rows.find((r) => r.x.id === v);
  return (
    <FormDialog wide title={t ? `${t.number} bearbeiten` : 'Neuer Fahrauftrag'} submit={t ? 'Speichern' : 'Anlegen'} onClose={close}
      onSubmit={async (f, files) => {
        must(ok, 'Die Rückgabe muss nach der Abfahrt liegen.');
        const body = { vehicle_id: v, driver_name: f['driver'], unit: f['unit'], starts_at: fromInput(from), ends_at: fromInput(to), dest: f['dest'], purpose: f['purpose'], persons: Number(f['persons']) || null, note: f['note'] };
        if (t) { await api.put(`/api/fleet/trips/${t.id}`, body); done(`${t.number} gespeichert`); return; }
        const ready = await prepareFiles(files, 'pdf');
        const made = await api.post<{ id: string; number: string }>('/api/fleet/trips', body);
        await attach(sendFiles('trip', made.id, ready), snack);
        done(`${made.number} angelegt`); navigate(`/fahrzeuge/auftraege/${made.id}`);
      }}>
      <div className="form-grid">
        <Field name="driver" label="Fahrer/in" required defaultValue={t?.driver_name} readOnly={t?.by_user} hint={t?.by_user ? 'Hat selbst gebucht und bleibt Fahrer/in.' : undefined} />
        <Field name="unit" label="Abteilung / Bereich" defaultValue={t?.unit} maxLength={80} />
        <Field name="from" label="Abfahrt" type="datetime-local" required value={from} onValue={setFrom} />
        <Field name="to" label="Geplante Rückgabe" type="datetime-local" required value={to} onValue={setTo} min={from} />
        <div className="field span-all"><label htmlFor="trip-v">Fahrzeug<span className="req" aria-hidden="true"> *</span></label>
          <select id="trip-v" className="select" required value={v} onChange={(e) => setV(e.target.value)}>
            <option value="">Bitte wählen</option>
            {rows.map(({ x, hit }) => <option key={x.id} value={x.id} disabled={!!hit}>{vehicleLabel(x)}{hit ? ` – ${hit}` : ''}</option>)}
          </select>
          <span className="supporting">{chosen?.hit ? `Belegt: ${chosen.hit}. Bitte ein anderes Fahrzeug wählen.` : 'Belegte Fahrzeuge sind mit Grund gekennzeichnet.'}</span></div>
        <Field name="dest" label="Ziel" required defaultValue={t?.dest} />
        <Field name="purpose" label="Zweck" required defaultValue={t?.purpose} />
        <Field name="persons" label="Personen im Fahrzeug" type="number" min={1} max={100} defaultValue={t?.persons ?? ''} />
        <Field name="note" label="Bemerkung" defaultValue={t?.note} maxLength={500} />
        {t ? null : <div className="span-all"><DropZone kind="pdf" label="Fahrauftrag als PDF hochladen (auch später möglich)" /></div>}
      </div>
    </FormDialog>
  );
}

function IssueDialog({ id }: { id: string }) {
  const { fleet } = useFleet();
  const { close, done } = useDone();
  const t = fleet.trips.find((x) => x.id === id)!, v = fleet.vehicle(t.vehicle_id);
  const expired = ([['HU', v.hu], ['UVV', v.uvv]] as const).filter(([, d]) => d && daysTo(d) < 0).map(([k]) => k);
  const hits = fleet.conflicts(v.id, Date.now(), ms(t.ends_at), id);
  return (
    <FormDialog title="Fahrzeug ausgeben" submit="Ausgeben" onClose={close} onSubmit={async (f) => {
      await api.post(`/api/fleet/trips/${id}/issue`, { km: needsKm(v) ? Number(f['km']) : null, tank: needsKm(v) ? f['tank'] : null, license_checked: f['license'] === '1', key_handed: f['key'] === '1' });
      done(`${v.plate} an ${t.driver_name} ausgegeben`);
    }}>
      <p className="mt-0 mb-0">{v.plate} · {v.name} an <strong>{t.driver_name}</strong>{v.key_no ? `, Schlüssel ${v.key_no}` : ''}, zurück {fWhen(t.ends_at)}.</p>
      {hits.length ? <div className="banner tone-error"><Icon name="warning" /><div><strong>Zurzeit belegt:</strong> {hits.join('; ')}.</div></div> : null}
      {expired.length ? <div className="banner tone-error"><Icon name="warning" /><div><strong>{expired.join(' und ')} abgelaufen.</strong> Bitte prüfen, ob das Fahrzeug fahren darf.</div></div> : null}
      {needsKm(v) ? <div className="form-grid"><Field name="km" label="Kilometerstand" type="number" required min={v.km} max={9999999} defaultValue={v.km} /><Field name="tank" label="Tank / Ladung" options={TANK} /></div> : null}
      <Check name="license" label="Führerschein wurde geprüft" required />
      <Check name="key" label="Schlüssel und Fahrzeugpapiere übergeben" required />
    </FormDialog>
  );
}

function ReturnDialog({ id }: { id: string }) {
  const { fleet, open } = useFleet();
  const { close, done } = useDone();
  const t = fleet.trips.find((x) => x.id === id)!, v = fleet.vehicle(t.vehicle_id);
  return (
    <FormDialog title="Rückgabe erfassen" submit="Zurücknehmen" onClose={close} onSubmit={async (f) => {
      await api.post(`/api/fleet/trips/${id}/return`, { km: needsKm(v) ? Number(f['km']) : null, tank: needsKm(v) ? f['tank'] : null, note: f['note'] });
      done(`${v.plate} ist zurück`);
      if (f['damage'] === '1') open({ kind: 'newDamage', vehicle: v.id, trip: id });
    }}>
      <p className="mt-0 mb-0">{v.plate} · {v.name} von <strong>{t.driver_name}</strong>.</p>
      {needsKm(v) ? <div className="form-grid"><Field name="km" label="Kilometerstand" type="number" required min={t.km_out ?? 0} max={9999999} hint={`Bei Ausgabe: ${km(t.km_out)}`} /><Field name="tank" label="Tank / Ladung" options={TANK} /></div> : null}
      <Field name="note" label="Bemerkung" maxLength={500} />
      <Check name="damage" label="Neuer Schaden festgestellt (im nächsten Schritt erfassen)" />
    </FormDialog>
  );
}

function ExtendDialog({ id }: { id: string }) {
  const { fleet } = useFleet();
  const { close, done } = useDone();
  const t = fleet.trips.find((x) => x.id === id)!;
  return (
    <FormDialog title="Rückgabe verschieben" submit="Speichern" onClose={close} onSubmit={async (f) => { await api.post(`/api/fleet/trips/${id}/extend`, { ends_at: fromInput(f['to']!) }); done('Rückgabe verschoben'); }}>
      <Field name="to" label="Neue geplante Rückgabe" type="datetime-local" required defaultValue={toInput(Math.max(ms(t.ends_at), nextHour()))} />
    </FormDialog>
  );
}

function StopDialog({ id, kind }: { id: string; kind: 'reject' | 'cancel' }) {
  const { fleet } = useFleet();
  const { close, done } = useDone();
  const t = fleet.trips.find((x) => x.id === id)!;
  const reject = kind === 'reject';
  return (
    <FormDialog danger title={reject ? 'Anfrage ablehnen' : 'Fahrauftrag stornieren?'} submit={reject ? 'Ablehnen' : 'Stornieren'} onClose={close}
      onSubmit={async (f) => { await api.post(`/api/fleet/trips/${id}/${kind}`, { reason: f['reason'] }); done(`${t.number} ${reject ? 'abgelehnt' : 'storniert'}`); }}>
      {reject ? null : <p className="mt-0 mb-0">Das Fahrzeug wird wieder frei. Das lässt sich nicht rückgängig machen.</p>}
      <Field name="reason" label={t.by_user ? `Grund (sieht ${t.driver_name})` : 'Grund'} required={reject} maxLength={300} />
    </FormDialog>
  );
}

function VehicleDialog({ id }: { id?: string }) {
  const { fleet } = useFleet();
  const { close, done, snack } = useDone();
  const navigate = useNavigate();
  const [drop, setDrop] = useState(false);
  const v = id ? fleet.vehicle(id) : undefined;
  const used = v && (fleet.trips.some((t) => t.vehicle_id === v.id) || fleet.damages.some((x) => x.vehicle_id === v.id) || fleet.blocks.some((b) => b.vehicle_id === v.id));
  if (drop && v) {
    return <Confirm title="Fahrzeug löschen?" text={`${v.plate} · ${v.name} wird mit seinen Bildern endgültig gelöscht.`} label="Löschen" onClose={close}
      onYes={async () => { await api.post(`/api/fleet/vehicles/${v.id}/delete`); navigate('/fahrzeuge/bestand'); done(`${v.plate} gelöscht`); }} />;
  }
  return (
    <FormDialog wide title={v ? 'Fahrzeug bearbeiten' : 'Fahrzeug anlegen'} submit="Speichern" onClose={close}
      extra={v && !used ? <button type="button" className="btn text danger-text" onClick={() => setDrop(true)}>Löschen</button> : null}
      onSubmit={async (f, files) => {
        const body = { plate: f['plate'], name: f['name'], type: f['type'], fuel: f['fuel'], seats: Number(f['seats']), km: Number(f['km']), place: f['place'], key_no: f['key'],
          hu: f['hu'] || null, uvv: f['uvv'] || null, note: f['note'], bookable: f['bookable'] === '1', active: v ? f['active'] === '1' : true };
        if (v) { await api.put(`/api/fleet/vehicles/${v.id}`, body); done('Fahrzeug gespeichert'); return; }
        must(files.length <= 8, 'Je Fahrzeug sind höchstens 8 Bilder möglich.');
        const ready = await prepareFiles(files, 'photo');
        const made = await api.post<{ id: string }>('/api/fleet/vehicles', body);
        await attach(sendFiles('vehicle', made.id, ready), snack);
        done(`${body.plate} angelegt`); navigate(`/fahrzeuge/bestand/${made.id}`);
      }}>
      <div className="form-grid">
        <Field name="plate" label="Kennzeichen" required maxLength={20} defaultValue={v?.plate} />
        <Field name="name" label="Marke und Modell" required maxLength={80} defaultValue={v?.name} />
        <Field name="type" label="Fahrzeugart" options={TYPE_OPTIONS} defaultValue={v?.type ?? 'pkw'} />
        <Field name="fuel" label="Antrieb" options={FUEL} defaultValue={v?.fuel ?? FUEL[0]} />
        <Field name="seats" label="Sitzplätze" type="number" required min={0} max={100} defaultValue={v?.seats ?? 5} />
        <Field name="km" label="Kilometerstand" type="number" required min={0} max={9999999} defaultValue={v?.km ?? 0} />
        <Field name="key" label="Schlüsselnummer" maxLength={40} defaultValue={v?.key_no} />
        <Field name="place" label="Stellplatz" maxLength={80} defaultValue={v?.place} />
        <Field name="hu" label="HU gültig bis" type="date" defaultValue={v?.hu ?? ''} />
        <Field name="uvv" label="UVV gültig bis" type="date" defaultValue={v?.uvv ?? ''} />
        <Field all name="note" label="Bemerkung" maxLength={500} defaultValue={v?.note} />
        <div className="span-all stack gap-sm">
          <Check name="bookable" label="Alle dürfen dieses Fahrzeug anfragen" defaultChecked={v?.bookable ?? true} />
          {v ? <Check name="active" label="Im Bestand (ausschalten = ausgemustert, der Verlauf bleibt)" defaultChecked={v.active} /> : null}
        </div>
        {v ? null : <div className="span-all"><DropZone kind="photo" label="Bilder hochladen (auch später möglich)" /></div>}
      </div>
    </FormDialog>
  );
}

function NewDamageDialog({ vehicle, trip }: { vehicle?: string; trip?: string }) {
  const { fleet } = useFleet();
  const { close, done, snack } = useDone();
  const t = trip ? fleet.trips.find((x) => x.id === trip) : vehicle ? fleet.outTrip(vehicle) : undefined;
  const [block, setBlock] = useState(false);
  return (
    <FormDialog wide title="Schaden melden" submit="Melden" onClose={close} onSubmit={async (f, files) => {
      const ready = await prepareFiles(files, 'both');
      const r = await api.post<{ id: string; number: string; affected: string[] }>('/api/fleet/damages', {
        vehicle_id: f['vehicle'], trip_id: t && t.vehicle_id === f['vehicle'] ? t.id : null, found_at: fromInput(f['at']!), reported_by: f['by'], place: f['place'], severity: f['severity'], description: f['text'], block });
      await attach(sendFiles('damage', r.id, ready), snack);
      done(`${r.number} gemeldet${block ? ', Fahrzeug gesperrt.' : ''}${affectedNote(r.affected)}`);
    }}>
      <div className="form-grid">
        <Field all name="vehicle" label="Fahrzeug" required options={[['', 'Bitte wählen'], ...fleet.active.map((v) => [v.id, vehicleLabel(v)] as const)]} defaultValue={vehicle} />
        <Field name="at" label="Festgestellt am" type="datetime-local" required max={toInput(Date.now())} defaultValue={toInput(Date.now())} />
        <Field name="by" label="Gemeldet von" required defaultValue={t?.driver_name ?? 'KFZ-Stelle'} />
        <Field name="place" label="Stelle am Fahrzeug" options={PLACES} />
        <Field name="severity" label="Schwere" options={Object.entries(SEVERITY).map(([k, [l]]) => [k, l] as const)} onValue={(s) => setBlock(s === 'unsicher')} />
        <Field all area name="text" label="Beschreibung" required maxLength={1000} />
        <div className="span-all"><DropZone kind="both" label="Fotos oder Gutachten hinzufügen" /></div>
      </div>
      <label className="checkbox"><input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} /><span>Fahrzeug sofort bis auf Weiteres sperren</span></label>
    </FormDialog>
  );
}

function DamageDialog({ id }: { id: string }) {
  const { fleet, run } = useFleet();
  const { close, done, snack } = useDone();
  const [view, setView] = useState<FileInfo | null>(null);
  const x = fleet.damages.find((y) => y.id === id)!, v = fleet.vehicle(x.vehicle_id);
  const block = fleet.blocks.find((b) => b.damage_id === id && blockState(b) !== 'done');
  const [status, setStatus] = useState<string>(x.status);
  return (
    <FormDialog wide title={`${x.number} · ${v.plate}`} submit="Speichern" onClose={close} onSubmit={async (f, files) => {
      const ready = await prepareFiles(files, 'both');
      const lift = !!block && status === 'behoben' && f['lift'] === '1';
      await api.put(`/api/fleet/damages/${id}`, { status, note: f['note'], lift });
      await attach(sendFiles('damage', id, ready), snack);
      done(`${x.number} gespeichert${lift ? ', Sperre aufgehoben' : ''}`);
    }}>
      <div className="row"><Chip tone={DAMAGE_STATE[x.status]} /><span className={`prio ${SEVERITY[x.severity][1]}`}>{SEVERITY[x.severity][0]}</span></div>
      <p className="mt-0 mb-0">{x.description}</p>
      <Kv rows={[['Fahrzeug', `${v.plate} · ${v.name}`], ['Stelle', x.place], ['Festgestellt', fWhen(x.found_at)], ['Gemeldet von', x.reported_by],
        ['Fahrauftrag', fleet.trips.find((t) => t.id === x.trip_id)?.number], ['Behoben', x.done_at ? fWhen(x.done_at) : '']]} />
      <Shots files={x.files} onView={setView} />
      {x.files.length ? <div>{x.files.map((f) => <FileRow key={f.id} f={f} onView={setView} onDelete={() => void run(() => api.post(`/api/fleet/files/${f.id}/delete`), 'Datei entfernt')} />)}</div> : null}
      <DropZone kind="both" label="Fotos, Rechnung oder Gutachten hinzufügen" />
      <div className="form-grid">
        <Field name="status" label="Status" options={Object.entries(DAMAGE_STATE).map(([k, [l]]) => [k, l] as const)} value={status} onValue={setStatus} />
        <Field name="note" label="Notiz zur Reparatur" maxLength={500} defaultValue={x.note} />
      </div>
      {block && status === 'behoben' ? <Check name="lift" label={`Zugehörige Sperre ${block.number} aufheben`} defaultChecked /> : null}
      {view ? <ImageDialog file={view} onClose={() => setView(null)} /> : null}
    </FormDialog>
  );
}

function BlockDialog({ id, vehicle }: { id?: string; vehicle?: string }) {
  const { fleet } = useFleet();
  const { close, done } = useDone();
  const b = id ? fleet.blocks.find((x) => x.id === id) : undefined;
  const list = b ? [fleet.vehicle(b.vehicle_id)] : fleet.active;
  return (
    <FormDialog wide title={b ? `${b.number} bearbeiten` : 'Fahrzeug sperren'} submit={b ? 'Speichern' : 'Sperren'} onClose={close} onSubmit={async (f) => {
      must(!f['to'] || f['to'] > f['from']!, 'Das Ende muss nach dem Beginn liegen.');
      const body = { vehicle_id: f['vehicle'], reason: f['reason'], note: f['note'], starts_at: fromInput(f['from']!), ends_at: f['to'] ? fromInput(f['to']) : null };
      const r = await (b ? api.put<{ affected: string[] }>(`/api/fleet/blocks/${b.id}`, body) : api.post<{ affected: string[] }>('/api/fleet/blocks', body));
      done(`Sperre gespeichert.${affectedNote(r.affected)}`);
    }}>
      <div className="form-grid">
        <Field all name="vehicle" label="Fahrzeug" required options={[...(b ? [] : [['', 'Bitte wählen'] as const]), ...list.map((v) => [v.id, vehicleLabel(v)] as const)]} defaultValue={b?.vehicle_id ?? vehicle} />
        <Field all name="reason" label="Grund" options={b && !REASONS.includes(b.reason) ? [b.reason, ...REASONS] : REASONS} defaultValue={b?.reason ?? REASONS[0]} />
        <Field name="from" label="Von" type="datetime-local" required defaultValue={toInput(b?.starts_at ?? Date.now())} />
        <Field name="to" label="Bis" type="datetime-local" defaultValue={b?.ends_at ? toInput(b.ends_at) : ''} hint="Leer lassen für „bis auf Weiteres“." />
        <Field all name="note" label="Bemerkung" maxLength={500} defaultValue={b?.note} />
      </div>
    </FormDialog>
  );
}

function BlockInfo({ id }: { id: string }) {
  const { fleet, open, run } = useFleet();
  const b = fleet.blocks.find((x) => x.id === id)!, v = fleet.vehicle(b.vehicle_id), s = blockState(b);
  const hits = s === 'done' ? [] : fleet.plannedIn(v.id, ms(b.starts_at), b.ends_at ? ms(b.ends_at) : Date.now() + 400 * DAY);
  return (
    <FormDialog title={`${b.number} · ${v.plate}`} onClose={() => open(null)} extra={s === 'done' ? null : <>
      <button type="button" className="btn tonal" onClick={() => open({ kind: 'editBlock', id })}>Ändern</button>
      <button type="button" className="btn filled" onClick={() => { open(null); void run(() => api.post(`/api/fleet/blocks/${id}/lift`), `Sperre für ${v.plate} aufgehoben`); }}>Sperre aufheben</button>
    </>}>
      <div className="row"><Chip tone={BLOCK_STATE[s]} /></div>
      <Kv rows={[['Fahrzeug', `${v.plate} · ${v.name}`], ['Grund', b.reason], ['Zeitraum', fRange(b.starts_at, b.ends_at)], ['Aufgehoben', b.lifted_at ? fWhen(b.lifted_at) : ''],
        ['Schaden', fleet.damages.find((x) => x.id === b.damage_id)?.number], ['Bemerkung', b.note]]} />
      {hits.length ? <div className="banner tone-error"><Icon name="warning" /><div><strong>Betroffene Fahrten:</strong> {hits.map((t) => `${t.number} (${t.driver_name})`).join(', ')}</div></div> : null}
    </FormDialog>
  );
}
