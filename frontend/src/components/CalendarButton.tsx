import { downloadIcs, type CalendarEntry } from '../util/ics';
import { Icon } from './Icon';

/** Lädt die Buchung als Kalenderdatei, die Outlook und andere Kalender öffnen. */
export function CalendarButton({ entry }: { entry: CalendarEntry }) {
  return (
    <div><button type="button" className="btn tonal small" title="Kalenderdatei für Outlook und andere Kalender. Spätere Änderungen übernimmt der Kalender nicht von selbst."
      onClick={() => downloadIcs(entry)}><Icon name="calendar" size={18} /> In den Kalender</button></div>
  );
}
