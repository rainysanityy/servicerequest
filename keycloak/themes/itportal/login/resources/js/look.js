/* Hell/Dunkel der Anmeldeseite = Darstellung im Portal (Benutzermenü → Darstellung). Das Portal speichert die Wahl im
   localStorage derselben Adresse (srp.theme.v1); Keycloak liegt unter /auth auf demselben Host.
   Läuft im <head>, bevor die Seite gezeichnet wird – kein Aufblitzen des anderen Farbmodus. */
(function () {
  // Nur noch Stil Standard (intern „prism“); die früheren Stile „Material 3“, „Nothing“ und „Omarchy“ sind entfallen.
  document.documentElement.setAttribute('data-look', 'prism');
  try {
    var p = JSON.parse(window.localStorage.getItem('srp.theme.v1') || '{}') || {};
    // Hell/Dunkel wie im Portal: fest gewählt oder Systemeinstellung
    var dark = p.mode === 'dark' || (p.mode !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-mode', dark ? 'dark' : 'light');
  } catch (e) {
    // kein Speicher: Systemeinstellung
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

/* Stil Standard: Markenbereich links neben dem Formular (nur Desktop sichtbar, rein dekorativ/erklärend, statischer Inhalt). */
document.addEventListener('DOMContentLoaded', function () {
  try {
    if (document.documentElement.getAttribute('data-look') !== 'prism') return;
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

/* Registrierung: Dienststelle als Pflichtauswahl. Keycloak liefert dafür nur ein Textfeld (per CSS verborgen); die Liste kommt
   aus dem Portal, damit neue, umbenannte und ausgeblendete Dienststellen sofort stimmen. Gibt es nur eine oder antwortet das
   Portal nicht, bleibt das Feld verborgen und leer, und das Portal fragt nach der ersten Anmeldung. */
document.addEventListener('DOMContentLoaded', function () {
  var input = document.getElementById('dienststelle');
  if (!input || !window.fetch) return;
  var old = input.value;
  input.value = '';
  fetch('/api/public/sites', { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : { items: [] }; }).then(function (d) {
    if (d.items.length < 2) return;
    var sel = document.createElement('select');
    sel.id = input.id; sel.name = input.name; sel.required = true; sel.className = input.className;
    if (input.getAttribute('aria-invalid')) sel.setAttribute('aria-invalid', input.getAttribute('aria-invalid'));
    [{ id: '', name: 'Bitte auswählen' }].concat(d.items).forEach(function (x) {
      var o = document.createElement('option'); o.value = x.id; o.textContent = x.name; sel.appendChild(o);
    });
    sel.value = d.items.some(function (x) { return x.id === old; }) ? old : '';
    input.parentNode.replaceChild(sel, input);
    var label = document.querySelector('label[for="dienststelle"]');
    if (label && !/\*/.test(label.parentNode.textContent)) {
      var star = document.createElement('span'); star.textContent = ' *'; label.parentNode.appendChild(star);
    }
  }).catch(function () { /* das Portal fragt später */ });
});
