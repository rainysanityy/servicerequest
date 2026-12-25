/**
 * Fehlzeiten des UHD aus der Admin-Werkbank („Anwesenheit & Vertretung“) für die Terminbuchung.
 * Die Werkbank nennt nur Tage, an denen jemand nicht vor Ort ist, ohne Art oder Grund. Das Portal hält sie im Arbeitsspeicher
 * und gibt sie nie heraus: Mitarbeitende sehen nur freie und nicht freie Zeiten, der UHD nur, wie viele Personen da sind.
 */
import { dayKey } from './holidays.js';
import type { AbsenceEntry } from './werkbank.js';

/** off = nicht gekoppelt, ok = aktuell, stale = Werkbank antwortet nicht, letzter Stand gilt weiter, error = kein brauchbarer Stand */
export type AbsenceState = 'off' | 'ok' | 'stale' | 'error';
export interface Absences { state: AbsenceState; entries: AbsenceEntry[] }
export interface AbsenceClient { absences(from: string, to: string): Promise<AbsenceEntry[]> }

/** Weiter als bis hier lässt sich kein Termin buchen (Einstellung „Tage im Voraus“) */
export const MAX_HORIZON_DAYS = 90;
const TTL = 2 * 60_000, RETRY = 30_000, KEEP = 24 * 3_600_000;

export class AbsenceSource {
  private good: { at: number; day: string; entries: AbsenceEntry[] } | null = null;
  private failedAt = 0;
  private running: Promise<void> | null = null;
  constructor(private readonly client: AbsenceClient | null, private readonly onError: (e: unknown) => void = () => undefined) {}

  get linked() { return !!this.client; }

  /** Stand für heute bis MAX_HORIZON_DAYS; höchstens alle zwei Minuten neu geholt */
  async get(now = Date.now()): Promise<Absences> {
    if (!this.client) return { state: 'off', entries: [] };
    const d = new Date(now), day = dayKey(d);
    const fresh = this.good && this.good.day === day && now - this.good.at < TTL;
    if (!fresh && now - this.failedAt >= RETRY) {
      this.running ??= this.client.absences(day, dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + MAX_HORIZON_DAYS)))
        .then((entries) => { this.good = { at: now, day, entries }; this.failedAt = 0; }, (e: unknown) => { this.failedAt = now; this.onError(e); })
        .finally(() => { this.running = null; });
      await this.running;
    }
    if (!this.good || now - this.good.at > KEEP) return { state: 'error', entries: [] };
    return { state: this.failedAt ? 'stale' : 'ok', entries: this.good.entries };
  }
}
