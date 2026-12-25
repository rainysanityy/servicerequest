/**
 * Schalter SITES_ENABLED (Vorgabe: aus). Aus: Das Portal verhält sich wie mit einer einzigen Dienststelle, dem Hauptstandort.
 * Nirgends steht eine Auswahl, Neues gehört zum Hauptstandort, UHD- und Admin-Konten kommen von selbst dorthin. Die Daten
 * und die Zugriffsregel in siteAccess.ts bleiben: Wer auf andere Dienststellen beschränkt ist, sieht weiterhin nur deren Tickets.
 */
let enabled = false;
export const sitesOn = () => enabled;
/** beim Start, siehe buildApp() */
export const setSitesOn = (on: boolean) => { enabled = on; };
