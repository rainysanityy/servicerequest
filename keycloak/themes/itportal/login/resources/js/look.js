/* Hell/Dunkel der Anmeldeseite = Darstellung im Portal (Benutzermenü → Darstellung). Das Portal speichert die Wahl im
   localStorage derselben Adresse (srp.theme.v1); Keycloak liegt unter /auth auf demselben Host.
   Läuft im <head>, bevor die Seite gezeichnet wird – kein Aufblitzen des anderen Farbmodus. */
(function () {
  // Nur noch Stil Standard (intern „prism“); die früheren Stile „Material 3“, „Nothing“ und „Omarchy“ sind entfallen.
  document.documentElement.setAttribute('data-look', 'prism');
  var setMode = function (dark) { document.documentElement.setAttribute('data-mode', dark ? 'dark' : 'light'); };
  var system = window.matchMedia('(prefers-color-scheme: dark)'), fixed = false;
  setMode(system.matches);
  try {
    var p = JSON.parse(window.localStorage.getItem('srp.theme.v1') || '{}') || {};
    // Hell/Dunkel wie im Portal: fest gewählt oder wie das Betriebssystem
    if (p.theme === 'light' || p.theme === 'dark') { fixed = true; setMode(p.theme === 'dark'); }
    // Effekte wie im Portal (frontend/src/theme/ThemeProvider.tsx): ohne eigene Wahl an, Acryl und Körnung folgen dem Blur-Effekt
    var blur = typeof p.blur === 'boolean' ? p.blur : !window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
    var set = function (name, on) { if (on) document.documentElement.setAttribute('data-' + name, 'on'); };
    set('blur', blur);
    set('acrylic', blur && p.acrylic !== false);
    set('grain', typeof p.grain === 'boolean' ? p.grain : blur);
  } catch (e) { /* kein Speicher: es bleibt beim Betriebssystem */ }
  // Wechselt das Betriebssystem bei offener Seite, geht sie mit
  if (!fixed && system.addEventListener) system.addEventListener('change', function (e) { setMode(e.matches); });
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

/* Schalter für die Effekte: Hier gibt es noch kein Benutzermenü. Er schreibt dieselbe Einstellung wie das Portal; Acryl und Körnung
   folgen danach wieder dem Blur-Effekt. */
document.addEventListener('DOMContentLoaded', function () {
  try {
    var link = document.getElementById('srp-privacy'), root = document.documentElement;
    if (!link || document.getElementById('srp-effects')) return;
    var names = ['blur', 'acrylic', 'grain'];
    var isOn = function () { return names.some(function (n) { return root.hasAttribute('data-' + n); }); };
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'srp-effects';
    var label = function () { b.textContent = isOn() ? 'Effekte ausschalten' : 'Effekte einschalten'; };
    b.addEventListener('click', function () {
      var on = !isOn();
      names.forEach(function (n) { if (on) root.setAttribute('data-' + n, 'on'); else root.removeAttribute('data-' + n); });
      label();
      try {
        var p = JSON.parse(window.localStorage.getItem('srp.theme.v1') || '{}') || {};
        p.blur = on; delete p.acrylic; delete p.grain;
        window.localStorage.setItem('srp.theme.v1', JSON.stringify(p));
      } catch (e) { /* kein Speicher: gilt nur für diese Seite */ }
    });
    label();
    link.appendChild(b);
  } catch (e) { /* ohne Schalter weiter */ }
});

/* Stil Standard: Markenbereich links neben dem Formular (nur Desktop sichtbar, rein dekorativ/erklärend, statischer Inhalt). */
document.addEventListener('DOMContentLoaded', function () {
  try {
    var page = document.querySelector('.login-pf-page');
    if (!page || document.getElementById('srp-brand')) return;
    var NS = 'http://www.w3.org/2000/svg';
    var icon = function (d) {
      var s = document.createElementNS(NS, 'svg');
      s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
      s.innerHTML = d; return s;
    };
    var aside = document.createElement('aside'); aside.id = 'srp-brand';
    var mark = document.createElement('span'); mark.className = 'srp-mark'; aside.appendChild(mark);
    var h = document.createElement('p'); h.className = 'srp-title'; h.textContent = 'IT-Service-Portal'; aside.appendChild(h);
    var lead = document.createElement('p'); lead.className = 'srp-lead'; lead.textContent = 'Anfragen an die IT stellen, den Stand verfolgen und schnell Hilfe finden.'; aside.appendChild(lead);
    var ul = document.createElement('ul');
    [["<path d=\"M15 5l0 2\"/><path d=\"M15 11l0 2\"/><path d=\"M15 17l0 2\"/><path d=\"M5 5h14a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-3a2 2 0 0 0 0 -4v-3a2 2 0 0 1 2 -2\"/>", 'Geführte Anträge statt E-Mail und Telefon'],
     ["<path d=\"M8 9h8\"/><path d=\"M8 13h6\"/><path d=\"M14 18h-1l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v4.5\"/><path d=\"M19 22v.01\"/><path d=\"M19 19a2.003 2.003 0 0 0 .914 -3.782a1.98 1.98 0 0 0 -2.414 .483\"/>", 'Rückfragen und Status direkt im Ticket'],
     ["<path d=\"M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06\"/><path d=\"M15 19l2 2l4 -4\"/>", 'Im eigenen Rechenzentrum, Daten bleiben im Haus']].forEach(function (it) {
      var li = document.createElement('li'); li.appendChild(icon(it[0]));
      var t = document.createElement('span'); t.textContent = it[1]; li.appendChild(t); ul.appendChild(li);
    });
    aside.appendChild(ul);
    page.insertBefore(aside, page.firstChild);
  } catch (e) { /* ohne Markenbereich weiter */ }
});
