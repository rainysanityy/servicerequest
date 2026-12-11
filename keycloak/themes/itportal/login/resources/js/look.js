/* Stil der Anmeldeseite = Stil im Portal (Benutzermenü → Stil). Das Portal speichert die Wahl im
   localStorage derselben Adresse (srp.theme.v1); Keycloak liegt unter /auth auf demselben Host.
   Läuft im <head>, bevor die Seite gezeichnet wird – kein Aufblitzen des anderen Stils. */
(function () {
  try {
    var p = JSON.parse(window.localStorage.getItem('srp.theme.v1') || '{}') || {};
    // Standard ist Prism – auch ohne gespeicherte Wahl (erster Besuch). Material 3 nur, wenn ausdrücklich
    // gewählt (gespeichert ab Version 2; ältere Einträge „material“ waren nur der damalige Standard).
    if (!(p.look === 'omarchy' || p.look === 'nothing' || (p.look === 'material' && p.v === 2))) p.look = 'prism';
    if (p.look !== 'material') {
      var ids = ['tokyo', 'catppuccin', 'gruvbox', 'nord', 'everforest', 'rosepine'];
      document.documentElement.setAttribute('data-look', p.look);
      if (p.look === 'omarchy') document.documentElement.setAttribute('data-palette', ids.indexOf(p.palette) >= 0 ? p.palette : 'tokyo');
      // Hell/Dunkel wie im Portal: fest gewählt oder Systemeinstellung
      var dark = p.mode === 'dark' || (p.mode !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.setAttribute('data-mode', dark ? 'dark' : 'light');
    }
  } catch (e) {
    // kein Speicher: Standardstil Prism nach Systemeinstellung
    document.documentElement.setAttribute('data-look', 'prism');
    document.documentElement.setAttribute('data-mode', window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }
})();

/* Link zur Datenschutzerklärung unter dem Anmeldeformular (Text liefert das Portal öffentlich als /api/public/privacy.txt). */
document.addEventListener('DOMContentLoaded', function () {
  try {
    var host = document.querySelector('.login-pf-page .card-pf') || document.getElementById('kc-content-wrapper') || document.body;
    if (!host || document.getElementById('srp-privacy')) return;
    var p = document.createElement('p');
    p.id = 'srp-privacy';
    var a = document.createElement('a');
    a.href = '/api/public/privacy.txt';
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'Datenschutzerklärung';
    p.appendChild(a);
    host.appendChild(p);
  } catch (e) { /* ohne Link weiter */ }
});
