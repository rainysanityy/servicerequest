/** Zeitangaben für Fahrzeuge und Räume: Ortszeit des Browsers, kurz und mit „heute/morgen“. */
const p2 = (n: number) => String(n).padStart(2, '0');
type T = string | number | Date;
export const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
export const ms = (t: T) => new Date(t).getTime();
export const dayKey = (t: T) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
export const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00`); d.setDate(d.getDate() + n); return dayKey(d); };
export const dayStart = (day: string) => new Date(`${day}T00:00`).getTime();
export const time = (t: T) => { const d = new Date(t); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
/** Wert für <input type="datetime-local"> und zurück */
export const toInput = (t: T) => `${dayKey(t)}T${time(t)}`;
export const fromInput = (v: string) => new Date(v).toISOString();
/** nächste volle Stunde */
export const nextHour = () => { const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0); return d.getTime(); };
export const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const weekday = (day: string) => new Date(`${day}T12:00`).getDay();
export const fDay = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;
export const fDayShort = (day: string) => `${WD[weekday(day)]} ${day.slice(8, 10)}.${day.slice(5, 7)}.`;
const dayName = (day: string) => {
  const t = dayKey(Date.now());
  return day === t ? 'heute' : day === addDays(t, 1) ? 'morgen' : day === addDays(t, -1) ? 'gestern' : `${WD[weekday(day)]} ${fDay(day)}`;
};
export const fWhen = (t: T) => `${dayName(dayKey(t))}, ${time(t)}`;
export const fRange = (a: T, b: T | null) => (b === null ? `ab ${fWhen(a)}, bis auf Weiteres`
  : dayKey(a) === dayKey(b) ? `${fWhen(a)}–${time(b)}` : `${fWhen(a)} bis ${fWhen(b)}`);
export function fSpan(a: T, b: T): string {
  const m = Math.max(1, Math.round((ms(b) - ms(a)) / MIN));
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return `${Math.floor(m / 1440)} Tagen`;
}
/** Montag der Woche */
export const monday = (day: string) => addDays(day, -((weekday(day) + 6) % 7));
