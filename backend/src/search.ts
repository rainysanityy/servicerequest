/**
 * Textsuche ohne KI-Modell für den Assistenten und die Duplikaterkennung.
 * Deutsch normalisieren (Umlaute, Groß/klein), Füllwörter entfernen, leicht stemmen,
 * Synonyme auf einen Grundbegriff abbilden, Tippfehler (Levenshtein) und Wortanfänge tolerieren.
 * Rein und getestet – die Datenbankabfragen stehen in routes/assistant.ts.
 */

const STOP = new Set(('aber alle als also am an auch auf aus bei beim bin bis bitte bzw da damit dann das dass dem den der des die '
  + 'dies diese dieser doch dort du durch ein eine einem einen einer eines er es etwa euch fuer gibt hab habe haben hallo hat '
  + 'hier ich ihr ihre im in ist ja jetzt kann kein keine koennen mal man mehr mein meine meinem meinen meiner mich mir mit '
  + 'moechte muss nach nicht noch nur ob oder ohne schon sehr sein seit sich sie sind so soll sollte um und uns unser unter '
  + 'vom von vor war was weil wenn wer wie wieder wir wird wo zu zum zur danke gruss gruesse guten tag morgen leider '
  + 'irgendwie immer heute gestern gerade bekomme brauche benoetige haette wuerde koennte naechste naechsten woche og eg uhr seit '
  + 'andere anderen anderes neuen kein keinen nix nichts mehr bekommen geben').split(' '));

/** Allgemeine Problem-/Neu-Wörter: zählen nur schwach, sonst passt „geht nicht“ zu jedem Artikel. */
const GENERIC = new Set(['kaputt', 'neu']);

/**
 * Synonymgruppen: erster Begriff = Grundbegriff. Werte sind bereits normalisiert (ae/oe/ue/ss, klein).
 * Mehrwort-Begriffe werden vorab im Text ersetzt.
 */
const GROUPS: string[][] = [
  ['drucker', 'printer', 'drucken', 'druckt', 'ausdruck', 'druckauftrag', 'multifunktionsgeraet', 'kopierer'],
  ['passwort', 'kennwort', 'pw', 'password', 'pin', 'zugangsdaten'],
  ['gesperrt', 'sperre', 'locked', 'ausgesperrt', 'blockiert'],
  ['anmeldung', 'login', 'anmelden', 'einloggen', 'logon', 'signin'],
  ['mail', 'email', 'outlook', 'postfach', 'mailbox'],
  ['notebook', 'laptop', 'rechner', 'computer', 'pc', 'geraet', 'client'],
  ['bildschirm', 'monitor', 'display', 'screen', 'anzeige'],
  ['netzwerk', 'internet', 'lan', 'wlan', 'wifi', 'netz', 'verbindung', 'online', 'offline'],
  ['vpn', 'fernzugriff', 'homeoffice', 'remote'],
  ['laufwerk', 'netzlaufwerk', 'share', 'fileservice', 'fileserver', 'ordner', 'freigabe'],
  ['berechtigung', 'zugriff', 'rechte', 'recht', 'zugriffsrecht', 'permission'],
  ['telefon', 'telefonie', 'softphone', 'hardphone', 'rufnummer', 'durchwahl', 'festnetz', 'anruf'],
  ['headset', 'kopfhoerer', 'mikrofon', 'mikro', 'ton', 'audio', 'lautsprecher'],
  ['software', 'programm', 'anwendung', 'app', 'applikation', 'tool', 'lizenz'],
  ['installieren', 'installation', 'installiert', 'einrichten', 'aufspielen'],
  ['kaputt', 'defekt', 'geht', 'funktioniert', 'fehler', 'problem', 'stoerung', 'ausgefallen', 'ausfall', 'error', 'haengt', 'abgestuerzt', 'absturz'],
  ['langsam', 'traege', 'lahm', 'ewig', 'performance'],
  ['neu', 'neue', 'neuer', 'neues', 'zusaetzlich', 'weiterer'],
  ['maus', 'mouse'],
  ['tastatur', 'keyboard'],
  ['dockingstation', 'docking', 'dock', 'portreplikator'],
  ['zertifikat', 'certificate', 'ssl', 'tls', 'smime'],
  ['umzug', 'umziehen', 'ziehe', 'ziehen', 'bueroumzug', 'raumwechsel', 'buerowechsel', 'buero'],
  ['mitarbeiter', 'mitarbeiterin', 'kollege', 'kollegin', 'neuzugang', 'onboarding', 'einstellung', 'eintritt'],
  ['vm', 'server', 'virtuell', 'virtuelle'],
];
const PHRASES: [RegExp, string][] = [
  [/\be ?mail\b/g, 'mail'],
  [/\bgeht nicht\b|\bfunktioniert nicht\b|\bklappt nicht\b|\bgeht gar nichts\b/g, 'kaputt'],
  [/\bhome ?office\b/g, 'vpn'],
  [/\bnetz ?laufwerk\b/g, 'laufwerk'],
  [/\bdocking ?station\b/g, 'dockingstation'],
];
const CANON = new Map<string, string>();
for (const g of GROUPS) for (const w of g) CANON.set(w, g[0]!);

export function fold(s: string): string {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

/** Leichter Stemmer: häufige Endungen ab, Wortstamm ≥ 4 Zeichen. */
export function stem(w: string): string {
  for (const suf of ['ungen', 'ung', 'ern', 'en', 'er', 'es', 'e', 'n', 's']) {
    if (w.endsWith(suf) && w.length - suf.length >= 4) return w.slice(0, -suf.length);
  }
  return w;
}

/** Text → Grundbegriffe (in Reihenfolge, mit Duplikaten). */
export function tokens(text: string): string[] {
  let s = fold(text);
  for (const [re, rep] of PHRASES) s = s.replace(re, ` ${rep} `);
  const out: string[] = [];
  for (const raw of s.split(/[^a-z0-9]+/)) {
    if (raw.length < 2 || STOP.has(raw) || /^\d+$/.test(raw)) continue;
    const c = CANON.get(raw) ?? CANON.get(stem(raw));
    out.push(c ?? stem(raw));
  }
  return out;
}

/** Editierdistanz mit Vertauschung benachbarter Buchstaben (OSA), Abbruch über `max`. */
export function levenshtein(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

/** Güte eines Treffers Suchwort ↔ Dokumentwort: 1 gleich, 0,8 Wortanfang, 0,6 Tippfehler, sonst 0. */
export function matchQuality(q: string, d: string): number {
  if (q === d) return 1;
  if (q.length >= 4 && d.length >= 4 && (d.startsWith(q) || q.startsWith(d))) return 0.8;
  // zusammengesetzte Wörter: "netzwerkdose" enthält "netzwerk"
  if (q.length >= 5 && d.length > q.length + 2 && d.includes(q)) return 0.6;
  if (q.length >= 5 && d.length >= 5) {
    const dist = levenshtein(q, d, q.length >= 8 ? 2 : 1);
    if (dist <= (q.length >= 8 ? 2 : 1)) return 0.6;
  }
  return 0;
}

export interface SearchDoc<T> { ref: T; fields: { text: string; weight: number }[] }
export interface Hit<T> { ref: T; score: number; matched: string[] }

/**
 * Bewertung je Dokument: Für jedes Suchwort das beste Feld × Trefferqualität × Seltenheit (IDF),
 * dann Abdeckung der Suchwörter. score ∈ [0, 1] ungefähr; ab ~0,25 brauchbar.
 */
export function search<T>(query: string, docs: SearchDoc<T>[], limit = 5, minScore = 0.3): Hit<T>[] {
  const q = [...new Set(tokens(query))];
  if (!q.length || !docs.length) return [];
  const prepared = docs.map((d) => ({ ref: d.ref, fields: d.fields.map((f) => ({ weight: f.weight, toks: [...new Set(tokens(f.text))] })) }));
  const df = new Map<string, number>();
  for (const w of q) df.set(w, prepared.filter((d) => d.fields.some((f) => f.toks.some((t) => matchQuality(w, t) > 0))).length);
  const n = prepared.length;
  // Wörter, die nirgends vorkommen (Füllwörter, Eigennamen), zählen nur schwach gegen die Abdeckung
  const idf = (w: string) => (GENERIC.has(w) ? 0.25 : 1) * ((df.get(w) ?? 0) > 0 ? Math.log(1 + n / df.get(w)!) : 0.3 * Math.log(1 + n));
  const maxW = Math.max(...prepared.flatMap((d) => d.fields.map((f) => f.weight)));
  const totalIdf = q.reduce((s, w) => s + idf(w), 0);
  const hits: Hit<T>[] = [];
  for (const d of prepared) {
    let sum = 0;
    const matched: string[] = [];
    for (const w of q) {
      let best = 0;
      for (const f of d.fields) for (const t of f.toks) { const m = matchQuality(w, t) * (f.weight / maxW); if (m > best) best = m; }
      if (best > 0) { sum += best * idf(w); matched.push(w); }
    }
    if (!matched.some((w) => !GENERIC.has(w))) continue;   // nur „geht nicht“ o. Ä. ist kein Treffer
    const score = Math.round((sum / totalIdf) * 1000) / 1000;
    if (score >= minScore) hits.push({ ref: d.ref, score, matched });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Ähnlichkeit zweier Texte (Dice über Grundbegriffe, Tippfehler-tolerant), 0 … 1. */
export function similarity(a: string, b: string): number {
  const A = [...new Set(tokens(a))], B = [...new Set(tokens(b))];
  if (!A.length || !B.length) return 0;
  let m = 0;
  const used = new Set<number>();
  for (const x of A) {
    let best = 0, bi = -1;
    B.forEach((y, i) => { if (!used.has(i)) { const q = matchQuality(x, y); if (q > best) { best = q; bi = i; } } });
    if (bi >= 0) { used.add(bi); m += best; }
  }
  return Math.round(((2 * m) / (A.length + B.length)) * 1000) / 1000;
}

/** Hinweise auf Dringlichkeit bzw. eine Massenstörung im freien Text. */
export function urgency(text: string): { urgent: boolean; many: boolean } {
  const s = fold(text);
  return {
    urgent: /\b(dringend|sofort|eilig|asap|notfall|kritisch|komplett ausgefallen|geht gar nichts|nichts geht)\b/.test(s),
    many: /\b(alle|mehrere|ganze abteilung|ganzen abteilung|kollegen auch|kolleginnen auch|niemand|keiner|ganzes gebaeude|ganzen etage)\b/.test(s),
  };
}

/** Ticketnummer im Text, z. B. "SR-001234", "sr 1234", "#1234" → "SR-001234". */
export function ticketNumber(text: string): string | null {
  const m = /\b(?:sr[-\s]?|#)(\d{1,6})\b/i.exec(text);
  return m ? `SR-${m[1]!.padStart(6, '0')}` : null;
}
