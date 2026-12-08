/* Stil der Anmeldeseite = Stil im Portal (Benutzermenü → Stil). Das Portal speichert die Wahl im
   localStorage derselben Adresse (srp.theme.v1); Keycloak liegt unter /auth auf demselben Host.
   Läuft im <head>, bevor die Seite gezeichnet wird – kein Aufblitzen des anderen Stils. */
(function () {
  try {
    var p = JSON.parse(window.localStorage.getItem('srp.theme.v1') || '{}');
    if (p && p.look === 'omarchy') {
      var ids = ['tokyo', 'catppuccin', 'gruvbox', 'nord', 'everforest', 'rosepine'];
      document.documentElement.setAttribute('data-look', 'omarchy');
      document.documentElement.setAttribute('data-palette', ids.indexOf(p.palette) >= 0 ? p.palette : 'tokyo');
    }
  } catch (e) { /* kein Speicher: Standardstil */ }
})();
