'use strict';

/* ---------- Données ---------- */

const STORAGE_KEY = 'cave-a-vin:v1';

const COLORS = [
  { value: 'rouge', label: 'Rouge' },
  { value: 'blanc', label: 'Blanc' },
  { value: 'rose', label: 'Rosé' },
  { value: 'effervescent', label: 'Effervescent' },
  { value: 'liquoreux', label: 'Liquoreux / moelleux' },
  { value: 'orange', label: 'Orange' },
  { value: 'autre', label: 'Autre' },
];
const colorLabel = (v) => (COLORS.find((c) => c.value === v) || { label: '' }).label;

function loadWines() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    return Array.isArray(data.wines) ? data.wines : [];
  } catch (e) {
    console.error('Lecture impossible', e);
    return [];
  }
}

// À chaque enregistrement on repère ce qui a changé depuis la dernière fois :
// - un vin nouveau, revenu ou modifié sans date plus récente (annulation, import) reçoit la date du jour,
//   pour que la sauvegarde en ligne le prenne bien comme le plus récent ;
// - un vin disparu est noté comme supprimé (envoyé ensuite à la base).
function saveWines() {
  const now = new Date().toISOString();
  const ids = new Set();
  for (const w of wines) {
    ids.add(w.id);
    const prev = prevById.get(w.id);
    if (prev === JSON.stringify(w)) continue;
    // Vin nouveau ou revenu (annulation d'une suppression), ou modifié sans date plus récente.
    if (!prev || !w.updatedAt || w.updatedAt <= JSON.parse(prev).updatedAt) w.updatedAt = now;
    delete cloud.deleted[w.id];
  }
  for (const id of prevById.keys()) if (!ids.has(id)) cloud.deleted[id] = now;
  rememberWines();
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, wines }));
  cloudChanged();
}

let wines = loadWines();
let prevById;
const rememberWines = () => { prevById = new Map(wines.map((w) => [w.id, JSON.stringify(w)])); };
rememberWines();

const newId = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

/* ---------- Garde ---------- */

const thisYear = () => new Date().getFullYear();

function drinkStatus(w) {
  const y = thisYear();
  if (!w.drinkFrom && !w.drinkUntil) return 'unknown';
  if (w.drinkFrom && y < w.drinkFrom) return 'wait';
  if (w.drinkUntil && y > w.drinkUntil) return 'past';
  return 'ready';
}

function drinkLabel(w) {
  const s = drinkStatus(w);
  const range = [w.drinkFrom || '…', w.drinkUntil || '…'].join('–');
  if (s === 'ready') return { cls: 'ready', text: `À boire (${range})` };
  if (s === 'wait') return { cls: 'wait', text: `À garder (${range})` };
  if (s === 'past') return { cls: 'past', text: `Apogée dépassée (${range})` };
  return null;
}

/* ---------- Utilitaires ---------- */

const $ = (sel) => document.querySelector(sel);
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const euro = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const esc = (s) =>
  (s ?? '').toString().replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function uniqueValues(field) {
  const map = new Map();
  for (const w of wines) {
    const v = (w[field] || '').trim();
    if (v && !map.has(norm(v))) map.set(norm(v), v);
  }
  return [...map.values()].sort((a, b) => a.localeCompare(b, 'fr'));
}

/* ---------- Tuiles ---------- */

// Une tuile par couleur : fond, texte clair ou foncé, libellés.
const COLOR_INFO = {
  rouge: { bg: '#7E2235', dark: true, many: 'Rouges', a: 'un rouge', ask: 'un rouge', of: 'de rouge' },
  blanc: { bg: '#DCD7A0', many: 'Blancs', a: 'un blanc', ask: 'un blanc', of: 'de blanc' },
  rose: { bg: '#EBA9A2', many: 'Rosés', a: 'un rosé', ask: 'un rosé', of: 'de rosé' },
  effervescent: { bg: '#F1E4C4', many: 'Effervescents', a: 'un effervescent', ask: 'des bulles', of: "d'effervescent" },
  liquoreux: { bg: '#D69A3C', many: 'Liquoreux', a: 'un liquoreux', ask: 'un liquoreux', of: 'de liquoreux' },
  orange: { bg: '#C9693A', dark: true, many: 'Oranges', a: 'un orange', ask: 'un orange', of: "d'orange" },
  autre: { bg: '#A39A92', dark: true, many: 'Autres', a: 'un vin', ask: 'autre chose', of: 'autres' },
};
const MAIN_COLORS = ['rouge', 'blanc', 'rose', 'effervescent', 'liquoreux'];
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>';
const STATUS = { ready: 'À boire', wait: 'À garder', past: 'Apogée dépassée', unknown: 'Garde non renseignée' };
const quilles = (n) => (n > 1 ? 'quilles' : 'quille');
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

let view = 'cave';    // cave | carnet
let open = '';        // couleur de la tuile ouverte ('' = accueil)
let filter = 'all';   // all | ready | wait | empty
let expanded = null;  // id du vin déplié

const els = {
  stack: $('#stack'),
  journal: $('#journal'),
  counts: $('#counts'),
  title: $('#title'),
  dialog: $('#dialog'),
  form: $('#form'),
};
for (const c of COLORS) els.form.elements.color.add(new Option(c.label, c.value));

const colorOf = (w) => (COLOR_INFO[w.color] ? w.color : 'autre');
const ofColor = (v) => wines.filter((w) => colorOf(w) === v);
const inStock = (ws) => ws.filter((w) => w.quantity > 0);
const sum = (ws) => ws.reduce((s, w) => s + (w.quantity || 0), 0);
const readyCount = (ws) => sum(inStock(ws).filter((w) => drinkStatus(w) === 'ready'));
const shownColors = () => COLORS.map((c) => c.value).filter((v) => MAIN_COLORS.includes(v) || ofColor(v).length);

// Cépages courants proposés à la saisie (en plus de ceux déjà saisis).
const COMMON_GRAPES = ['Aligoté', 'Cabernet Franc', 'Cabernet Sauvignon', 'Carignan', 'Chardonnay', 'Chenin', 'Cinsault',
  'Gamay', 'Gewurztraminer', 'Grenache', 'Malbec', 'Marsanne', 'Melon de Bourgogne', 'Merlot', 'Mourvèdre', 'Muscat',
  'Petit Manseng', 'Pinot Gris', 'Pinot Noir', 'Riesling', 'Roussanne', 'Sauvignon Blanc', 'Savagnin', 'Sémillon',
  'Syrah', 'Tannat', 'Viognier'];

function grapeChoices() {
  const map = new Map();
  for (const g of [...wines.flatMap((w) => w.grapes || []), ...COMMON_GRAPES]) if (!map.has(norm(g))) map.set(norm(g), g);
  return [...map.values()].sort((a, b) => a.localeCompare(b, 'fr'));
}

function refreshChoices() {
  $('#dl-grape').innerHTML = grapeChoices().map((v) => `<option value="${esc(v)}">`).join('');
  for (const [field, id] of [['producer', 'dl-producer'], ['appellation', 'dl-appellation'], ['region', 'dl-region']]) {
    $('#' + id).innerHTML = uniqueValues(field).map((v) => `<option value="${esc(v)}">`).join('');
  }
}

function render() {
  const carnet = view === 'carnet';
  els.stack.hidden = carnet;
  els.journal.hidden = !carnet;
  for (const [id, on] of [['#home-btn', !carnet], ['#journal-btn', carnet]]) {
    if (on) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  if (carnet) return renderJournal();
  const all = inStock(wines);
  const info = COLOR_INFO[open];
  els.title.innerHTML = info ? `Ce soir,<br>${esc(info.ask)}&nbsp;?` : 'Une quille<br>pour ce soir&nbsp;?';
  const scope = info ? inStock(ofColor(open)) : all;
  const nb = sum(scope);
  const nr = readyCount(scope);
  els.counts.innerHTML =
    `<div><b>${nb}</b><span>${quilles(nb)}<br>${info ? esc(info.of) : 'en cave'}</span></div>` +
    `<div><b>${nr}</b><span>${quilles(nr)}<br>à boire</span></div>`;

  els.stack.className = 'stack' + (open ? ' open' : '');
  els.stack.innerHTML = shownColors().map((v, i) => {
    const ci = COLOR_INFO[v];
    const ws = ofColor(v);
    const n = sum(inStock(ws));
    const on = v === open;
    return `<section class="tile${ci.dark ? ' dark' : ''}${on ? ' on' : ''}" style="--c:${ci.bg};z-index:${i + 1}">
      <button class="head" data-open="${v}" aria-expanded="${on}" ${open && !on ? 'tabindex="-1"' : ''}>
        <span class="t"><span class="h">${ci.many}</span><small>${n ? `${plural(n, 'quille', 'quilles')} · ${readyCount(ws)} à boire` : 'Aucune quille'}</small></span>
        <span class="arrow">${ARROW}</span>
      </button>
      <div class="body">${on ? detail(v, ws) : ''}</div>
    </section>`;
  }).join('');
}

const ORDER = { ready: 0, past: 0, wait: 1, unknown: 2 };

function detail(v, ws) {
  const ci = COLOR_INFO[v];
  const stock = inStock(ws);
  const hasEmpty = ws.some((w) => !(w.quantity > 0));
  if (filter === 'empty' && !hasEmpty) filter = 'all';
  const value = stock.reduce((s, w) => s + (w.price || 0) * w.quantity, 0);
  const list = (filter === 'empty' ? ws.filter((w) => !(w.quantity > 0)) : stock.filter((w) => filter === 'all' || drinkStatus(w) === filter))
    .sort((a, b) => ORDER[drinkStatus(a)] - ORDER[drinkStatus(b)] || (a.drinkUntil || 9999) - (b.drinkUntil || 9999) || (a.name || '').localeCompare(b.name || '', 'fr'));
  const cols = shownColors();
  const next = cols[(cols.indexOf(v) + 1) % cols.length];
  const f = (k, l) => `<button data-f="${k}" aria-pressed="${filter === k}">${l}</button>`;
  return `${value ? `<div class="value"><b>${euro(value)}</b><span>de valeur en cave</span></div>` : ''}
    <div class="seg" role="group" aria-label="Filtrer">${f('all', 'Toutes')}${f('ready', 'À boire')}${f('wait', 'À garder')}${hasEmpty ? f('empty', 'Épuisés') : ''}</div>
    <ul class="wines">${list.map((w) => {
      const s = drinkStatus(w);
      const x = expanded === w.id;
      const q = w.quantity || 0;
      const sub = [w.producer, w.appellation].filter(Boolean).map(esc).join(' · ');
      return `<li class="wine${x ? ' x' : ''}${q ? '' : ' out'}">
        <button class="row" data-w="${esc(w.id)}" aria-expanded="${x}">
          <b>${esc(w.name)} ${w.vintage ? `<span class="y">${esc(w.vintage)}</span>` : ''}</b>
          <small><i class="dot ${s}"></i>${sub || '&nbsp;'}</small>
          <span class="qty">${q}<i>${quilles(q)}</i></span>
        </button>
        <div class="more">
          <dl>
            <dt>Garde</dt><dd>${STATUS[s]}${w.drinkFrom || w.drinkUntil ? ` (${w.drinkFrom || '…'}–${w.drinkUntil || '…'})` : ''}</dd>
            ${w.region ? `<dt>Région</dt><dd>${esc(w.region)}</dd>` : ''}
            ${w.grapes?.length ? `<dt>${w.grapes.length > 1 ? 'Cépages' : 'Cépage'}</dt><dd>${w.grapes.map(esc).join(', ')}</dd>` : ''}
            ${w.price != null ? `<dt>Prix</dt><dd>${esc(w.price.toLocaleString('fr-FR'))} € la quille</dd>` : ''}
            ${w.notes ? `<dt>Notes</dt><dd>${esc(w.notes)}</dd>` : ''}
          </dl>
          ${pastTastings(w)}
          <div class="acts">
            <button data-act="dec" data-id="${esc(w.id)}" ${q ? '' : 'disabled'}>J'en ai bu une</button>
            <button class="alt" data-act="inc" data-id="${esc(w.id)}">+ 1 quille</button>
            <button class="alt" data-act="edit" data-id="${esc(w.id)}">Modifier</button>
          </div>
        </div>
      </li>`;
    }).join('') || `<li class="empty">${stock.length ? 'Aucun vin dans ce filtre.' : 'Pas encore de quille ici.'}</li>`}</ul>
    <div class="nav"><button data-add>+ Ajouter ${esc(ci.a)}</button>${next !== v ? `<button class="next" data-next="${next}">${COLOR_INFO[next].many} →</button>` : ''}</div>`;
}

function go(v) {
  view = 'cave';
  open = v === open ? '' : v;
  filter = 'all';
  expanded = null;
  render();
}

function update() {
  saveWines();
  refreshChoices();
  render();
}

els.stack.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const d = t.dataset;
  if (d.open) return go(d.open);
  if (d.next) { open = d.next; filter = 'all'; expanded = null; return render(); }
  if ('add' in d) return openForm(null);
  if (d.f) { filter = d.f; return render(); }
  if (d.w) { expanded = expanded === d.w ? null : d.w; return render(); }
  if (d.tasting) return openTasting(d.id, d.tasting);
  const w = wines.find((x) => x.id === d.id);
  if (!w) return;
  if (d.act === 'edit') return openForm(w);
  if (d.act === 'inc') {
    w.quantity = (w.quantity || 0) + 1;
    w.updatedAt = new Date().toISOString();
    update();
  } else if (d.act === 'dec' && w.quantity > 0) {
    // La quille est notée tout de suite ; la fiche de dégustation ne fait que compléter.
    const tasting = { id: newId(), date: today() };
    w.quantity -= 1;
    w.tastings = [...tastingsOf(w), tasting];
    w.updatedAt = new Date().toISOString();
    update();
    openTasting(w.id, tasting.id, true);
  }
});

$('#home-btn').addEventListener('click', () => go(''));
$('#add-btn').addEventListener('click', () => openForm(null));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && !document.querySelector('dialog[open]')) go(''); });

/* ---------- Carnet : quilles ouvertes et dégustations ---------- */

// Chaque vin porte ses dégustations : { id, date, rating, moment, pairing, comment }.
// Seules id et date (AAAA-MM-JJ) sont toujours là. Elles suivent le vin dans la sauvegarde.
const MOMENTS = { young: 'Trop jeune', right: 'À point', old: 'Trop vieux' };
const tastingsOf = (w) => (Array.isArray(w.tastings) ? w.tastings : []);
const newestFirst = (a, b) => (b.date || '').localeCompare(a.date || '');

function today() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}
// Midi : évite de changer de jour selon le fuseau horaire.
const dateText = (iso, options) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', options);
const hasDetails = (t) => Boolean(t.rating || t.moment || t.pairing || t.comment);

// Dans la fiche d'un vin : ses quilles déjà ouvertes (les plus récentes d'abord).
function pastTastings(w) {
  const list = [...tastingsOf(w)].reverse().sort(newestFirst);
  if (!list.length) return '';
  return `<p class="past-title">Déjà ouvertes</p>
    <ul class="past">${list.map((t) => {
      const text = [MOMENTS[t.moment], t.pairing, t.comment].filter(Boolean).map(esc).join(' · ');
      return `<li><button data-tasting="${esc(t.id)}" data-id="${esc(w.id)}">
        <span class="top"><span>${esc(dateText(t.date, { day: 'numeric', month: 'long', year: 'numeric' }))}</span><span>${t.rating ? `${esc(t.rating)} ★` : hasDetails(t) ? '' : 'À noter'}</span></span>
        ${text ? `<span class="txt">${text}</span>` : ''}
      </button></li>`;
    }).join('')}</ul>`;
}

// Filtres du carnet : une couleur et un critère, qui se combinent. Toucher à nouveau enlève le filtre.
const JOURNAL_FILTERS = {
  best: { label: '4 ★ et plus', test: (t) => t.rating >= 4 },
  todo: { label: 'À noter', test: (t) => !hasDetails(t) },
  ...Object.fromEntries(Object.entries(MOMENTS).map(([k, label]) => [k, { label, test: (t) => t.moment === k }])),
};
let journalColor = '';
let journalFilter = '';

// Seuls les choix présents dans le carnet sont proposés.
function journalFilters(entries) {
  const colors = COLORS.map((c) => c.value).filter((v) => entries.some(({ w }) => colorOf(w) === v));
  const filters = Object.keys(JOURNAL_FILTERS).filter((k) => entries.some(({ t }) => JOURNAL_FILTERS[k].test(t)));
  if (!colors.includes(journalColor)) journalColor = '';
  if (!filters.includes(journalFilter)) journalFilter = '';
  if (!entries.length) return '';
  return `<div class="pills" role="group" aria-label="Filtrer par couleur">${colors.map((v) =>
    `<button data-jc="${v}" aria-pressed="${v === journalColor}"><i style="background:${COLOR_INFO[v].bg}"></i>${COLOR_INFO[v].many}</button>`).join('')}</div>
    ${filters.length ? `<div class="pills" role="group" aria-label="Filtrer par dégustation">${filters.map((k) =>
      `<button data-jf="${k}" aria-pressed="${k === journalFilter}">${JOURNAL_FILTERS[k].label}</button>`).join('')}</div>` : ''}`;
}

function renderJournal() {
  const entries = wines.flatMap((w) => tastingsOf(w).map((t) => ({ w, t }))).reverse().sort((a, b) => newestFirst(a.t, b.t));
  const filters = journalFilters(entries);
  const all = entries.filter(({ w, t }) =>
    (!journalColor || colorOf(w) === journalColor) && (!journalFilter || JOURNAL_FILTERS[journalFilter].test(t)));
  const year = String(thisYear());
  const n = all.filter(({ t }) => (t.date || '').startsWith(year)).length;
  const rated = all.filter(({ t }) => t.rating);
  const mean = rated.reduce((s, { t }) => s + t.rating, 0) / rated.length;
  els.title.innerHTML = 'Les quilles<br>déjà bues';
  els.counts.innerHTML =
    `<div><b>${n}</b><span>${quilles(n)}<br>en ${year}</span></div>` +
    `<div><b>${rated.length ? mean.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : '–'}</b><span>de note<br>moyenne</span></div>`;

  const months = new Map();
  for (const e of all) {
    const key = dateText(e.t.date, { month: 'long', year: 'numeric' });
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(e);
  }
  const scrolled = [...els.journal.querySelectorAll('.pills')].map((p) => p.scrollLeft);
  const list = [...months].map(([month, list]) => `<h2>${esc(month)}</h2><ul>${list.map(({ w, t }) => {
    const ci = COLOR_INFO[colorOf(w)];
    const text = [t.pairing, t.comment].filter(Boolean).map(esc).join(' · ');
    return `<li><button class="entry${ci.dark ? ' dark' : ''}" style="--c:${ci.bg}" data-tasting="${esc(t.id)}" data-id="${esc(w.id)}">
      <span class="day">${Number(t.date.slice(8))}</span>
      <span><b>${esc(w.name)} ${w.vintage ? `<span>${esc(w.vintage)}</span>` : ''}</b>
        ${MOMENTS[t.moment] ? `<small>${MOMENTS[t.moment]}</small>` : ''}${text ? `<small>${text}</small>` : ''}</span>
      ${t.rating ? `<span class="note">${esc(t.rating)} ★</span>` : hasDetails(t) ? '' : '<span class="todo">À noter</span>'}
    </button></li>`;
  }).join('')}</ul>`).join('');
  els.journal.innerHTML = filters + (list || (entries.length
    ? '<p class="none">Aucune quille ne correspond à ces deux filtres. <button data-jclear>Tout afficher</button></p>'
    : `<p class="none">Aucune quille ouverte pour l'instant. Dans la fiche d'un vin, touchez « J'en ai bu une » : elle s'ajoutera ici.</p>`));
  els.journal.querySelectorAll('.pills').forEach((p, i) => { p.scrollLeft = scrolled[i] || 0; });
}

$('#journal-btn').addEventListener('click', () => { view = 'carnet'; render(); els.journal.scrollTop = 0; });
els.journal.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.tasting) return openTasting(d.id, d.tasting);
  if (d.jc) journalColor = d.jc === journalColor ? '' : d.jc;
  else if (d.jf) journalFilter = d.jf === journalFilter ? '' : d.jf;
  else journalColor = journalFilter = '';
  render();
  els.journal.querySelector(d.jc ? `[data-jc="${d.jc}"]` : d.jf ? `[data-jf="${d.jf}"]` : '.pills button')?.focus({ preventScroll: true });
});

/* Fiche de dégustation */

const tastingDialog = $('#tasting-dialog');
const tastingForm = $('#tasting-form');
let current = null; // fiche ouverte : { wineId, tastingId, isNew, rating, moment }

function findTasting(wineId, tastingId) {
  const w = wines.find((x) => x.id === wineId);
  const t = w && tastingsOf(w).find((x) => x.id === tastingId);
  return t ? { w, t } : null;
}

// Toucher à nouveau la même étoile ou le même moment l'enlève.
function renderChoices() {
  $('#rating').innerHTML = [1, 2, 3, 4, 5].map((n) =>
    `<button type="button" data-n="${n}" class="${n <= (current.rating || 0) ? 'on' : ''}" aria-pressed="${n === current.rating}" aria-label="${n} sur 5">★</button>`).join('');
  $('#moment').innerHTML = Object.entries(MOMENTS).map(([k, l]) =>
    `<button type="button" data-m="${k}" aria-pressed="${k === current.moment}">${l}</button>`).join('');
}
$('#rating').addEventListener('click', (e) => {
  const n = Number(e.target.dataset.n);
  if (!n) return;
  current.rating = n === current.rating ? null : n;
  renderChoices();
  $(`#rating [data-n="${n}"]`).focus();
});
$('#moment').addEventListener('click', (e) => {
  const m = e.target.dataset.m;
  if (!m) return;
  current.moment = m === current.moment ? null : m;
  renderChoices();
  $(`#moment [data-m="${m}"]`).focus();
});

function openTasting(wineId, tastingId, isNew = false) {
  const found = findTasting(wineId, tastingId);
  if (!found) return;
  const { w, t } = found;
  current = { wineId, tastingId, isNew, rating: t.rating || null, moment: t.moment || null };
  const f = tastingForm.elements;
  $('#tasting-title').textContent = isNew ? 'Santé !' : 'Dégustation';
  $('#tasting-wine').textContent = [w.name, w.vintage].filter(Boolean).join(' ');
  f.pairing.value = t.pairing || '';
  f.comment.value = t.comment || '';
  f.date.value = t.date;
  f.date.max = today();
  $('#tasting-undo').textContent = isNew ? 'Annuler' : 'Remettre en cave';
  $('#tasting-skip').textContent = isNew ? 'Passer' : 'Fermer';
  tastingForm.classList.toggle('edit', !isNew);
  renderChoices();
  tastingDialog.showModal();
  tastingDialog.scrollTop = 0;
}

// Quille ouverte par erreur : elle quitte le carnet et revient dans le stock.
function putBack(wineId, tastingId) {
  const found = findTasting(wineId, tastingId);
  if (!found) return;
  const { w } = found;
  w.tastings = tastingsOf(w).filter((t) => t.id !== tastingId);
  w.quantity = (w.quantity || 0) + 1;
  w.updatedAt = new Date().toISOString();
  update();
}

function stockToast({ wineId, tastingId }) {
  const w = wines.find((x) => x.id === wineId);
  if (!w) return;
  toast(w.quantity ? `Santé ! Il en reste ${w.quantity}.` : `Dernière quille de « ${w.name} » bue`, () => putBack(wineId, tastingId));
}

$('#tasting-undo').addEventListener('click', () => {
  const { wineId, tastingId, isNew } = current;
  tastingDialog.close();
  const undo = isNew ? null : snapshot();
  putBack(wineId, tastingId);
  toast('Quille remise en cave', undo);
});

function skipTasting() {
  tastingDialog.close();
  if (current.isNew) stockToast(current);
}
$('#tasting-skip').addEventListener('click', skipTasting);
tastingDialog.addEventListener('cancel', (e) => { e.preventDefault(); skipTasting(); }); // touche Échap ou retour

tastingForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const found = findTasting(current.wineId, current.tastingId);
  tastingDialog.close();
  if (!found) return;
  const f = tastingForm.elements;
  Object.assign(found.t, {
    date: f.date.value,
    rating: current.rating,
    moment: current.moment,
    pairing: f.pairing.value.trim(),
    comment: f.comment.value.trim(),
  });
  found.w.updatedAt = new Date().toISOString();
  update();
  if (current.isNew) stockToast(current);
  else toast('Dégustation enregistrée');
});

/* ---------- Toast avec annulation ---------- */

let toastTimer;
function toast(message, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(message)}</span>${undo ? '<button type="button">Annuler</button>' : ''}`;
  t.hidden = false;
  if (undo) t.querySelector('button').onclick = () => { undo(); t.hidden = true; };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 5000);
}

function snapshot() {
  const before = JSON.stringify(wines);
  return () => { wines = JSON.parse(before); update(); };
}

/* ---------- Formulaire ---------- */

const NUM_FIELDS = ['vintage', 'quantity', 'price', 'drinkFrom', 'drinkUntil'];
const TEXT_FIELDS = ['name', 'producer', 'appellation', 'region', 'color', 'notes'];

// Champs « Cépage 1 », « Cépage 2 »… ; on en ajoute avec le bouton.
function addGrapeField(value = '') {
  const list = $('#grape-list');
  const label = document.createElement('label');
  label.textContent = `Cépage ${list.children.length + 1}`;
  const input = document.createElement('input');
  input.name = 'grape';
  input.autocomplete = 'off';
  input.setAttribute('list', 'dl-grape');
  input.value = value;
  label.append(input);
  list.append(label);
  return input;
}

$('#add-grape').addEventListener('click', () => addGrapeField().focus());

function openForm(w) {
  const f = els.form;
  f.reset();
  $('#form-error').hidden = true;
  $('#form-title').textContent = w ? 'Modifier le vin' : open ? `Ajouter ${COLOR_INFO[open].a}` : 'Ajouter un vin';
  $('#delete-btn').hidden = !w;
  f.elements.id.value = w ? w.id : '';
  f.elements.color.value = open || 'rouge';
  if (w) {
    for (const k of [...TEXT_FIELDS, ...NUM_FIELDS]) if (w[k] != null) f.elements[k].value = w[k];
  }
  $('#grape-list').innerHTML = '';
  const grapes = w?.grapes?.length ? w.grapes : [''];
  for (const g of grapes) addGrapeField(g);
  els.dialog.showModal();
  if (!w) f.elements.name.focus();
}

function readForm() {
  const f = els.form.elements;
  const data = {};
  for (const k of TEXT_FIELDS) data[k] = f[k].value.trim();
  for (const k of NUM_FIELDS) {
    const v = f[k].value.trim();
    data[k] = v === '' ? null : Number(v);
  }
  if (data.quantity == null) data.quantity = 0;
  data.grapes = [...els.form.querySelectorAll('input[name=grape]')].map((i) => i.value.trim()).filter(Boolean);
  return data;
}

function validate(d) {
  if (!d.name) return 'Le nom est obligatoire.';
  if (!Number.isInteger(d.quantity) || d.quantity < 0) return 'La quantité doit être un nombre entier positif.';
  if (d.drinkFrom && d.drinkUntil && d.drinkFrom > d.drinkUntil) return 'La fin de la garde doit être après son début.';
  return null;
}

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const data = readForm();
  const err = validate(data);
  if (err) {
    const p = $('#form-error');
    p.textContent = err;
    p.hidden = false;
    return;
  }
  const id = els.form.elements.id.value;
  const now = new Date().toISOString();
  if (id) {
    const w = wines.find((x) => x.id === id);
    Object.assign(w, data, { updatedAt: now });
  } else {
    wines.push({ id: newId(), ...data, createdAt: now, updatedAt: now });
  }
  els.dialog.close();
  if (!id) { view = 'cave'; open = data.color || 'autre'; filter = 'all'; }
  update();
  toast(id ? 'Vin modifié' : 'Ajouté à la cave');
});

$('#cancel-btn').addEventListener('click', () => els.dialog.close());

$('#delete-btn').addEventListener('click', () => {
  const id = els.form.elements.id.value;
  const w = wines.find((x) => x.id === id);
  if (!w) return;
  const undo = snapshot();
  wines = wines.filter((x) => x.id !== id);
  els.dialog.close();
  update();
  toast(`« ${w.name} » supprimé`, undo);
});

/* ---------- Réglages : sauvegarde en ligne, export / import ---------- */

const settings = $('#settings');
const settingsBtn = $('#settings-btn');
settingsBtn.addEventListener('click', () => settings.showModal());
$('#settings-close').addEventListener('click', () => settings.close());
settings.addEventListener('click', (e) => { if (e.target === settings) settings.close(); }); // toucher hors du panneau

$('#export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), wines }, null, 2)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `cave-a-vin-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('#import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  settings.close();
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : data.wines;
    if (!Array.isArray(list)) throw new Error('format');
    const undo = snapshot();
    const byId = new Map(wines.map((w) => [w.id, w]));
    for (const w of list) {
      if (!w || typeof w.name !== 'string') continue;
      const item = { ...w, id: w.id || newId(), quantity: Number(w.quantity) || 0 };
      byId.set(item.id, item);
    }
    wines = [...byId.values()];
    update();
    toast(`${list.length} vin(s) importé(s)`, undo);
  } catch {
    toast('Fichier de sauvegarde illisible');
  }
});

/* ---------- Sauvegarde en ligne (Vercel) ---------- */
// Les vins restent aussi dans le téléphone (pour marcher hors ligne) ;
// chaque changement est envoyé en ligne, et la cave en ligne est relue à l'ouverture.

const CLOUD_KEY = 'cave-a-vin:cloud';
const CLOUD_URL = location.hostname.endsWith('github.io') ? 'https://caveavin-kappa.vercel.app/api/cave' : '/api/cave';

// code : code secret ; linked : déjà fusionné une fois avec la cave en ligne ;
// dirty : changements pas encore envoyés ; savedAt : dernière sauvegarde réussie.
// code : code secret ; linked : déjà relié une fois à la cave en ligne ;
// dirty : changements pas encore envoyés ; deleted : vins supprimés à signaler (id -> date) ;
// savedAt : dernière sauvegarde réussie.
const CLOUD_DEFAULT = { code: '', linked: false, dirty: false, deleted: {}, savedAt: null };
let cloud = (() => {
  try { return { ...CLOUD_DEFAULT, ...JSON.parse(localStorage.getItem(CLOUD_KEY)) }; }
  catch { return { ...CLOUD_DEFAULT }; }
})();
cloud.deleted = cloud.deleted || {};
let cloudState = cloud.code ? 'idle' : 'off'; // off | idle | busy | offline | error
let cloudError = '';
let pushTimer;

const saveCloud = () => localStorage.setItem(CLOUD_KEY, JSON.stringify(cloud));
// Tolère majuscules, espaces et tirets « typographiques » du clavier du téléphone.
const normCode = (c) => (c || '').normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, '');

async function api(method, body) {
  // Au-delà de 20 s sans réponse, on abandonne (sinon « Synchronisation… » resterait affiché).
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  const res = await fetch(CLOUD_URL, {
    method,
    cache: 'no-store',
    signal: ctrl.signal,
    headers: { 'x-cave-code': cloud.code, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).finally(() => clearTimeout(timer));
  const data = await res.json().catch(() => null);
  if (!data) {
    // Réponse qui ne vient pas de notre fonction (page de connexion Vercel, adresse absente…).
    const msg = res.status === 401 || res.status === 403
      ? 'Accès refusé par Vercel (page de test protégée) : rouvrez le lien de test.'
      : `Sauvegarde en ligne indisponible (erreur ${res.status}).`;
    throw Object.assign(new Error(msg), { status: res.status, foreign: true });
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Erreur ${res.status}`), { status: res.status });
  return data;
}

function cloudFailed(e) {
  if (e.status === 401 && !e.foreign) {
    cloudState = 'error';
    cloudError = 'Code incorrect : la sauvegarde en ligne est en pause.';
  } else if (e.status) {
    cloudState = 'error';
    cloudError = e.message;
  } else {
    cloudState = 'offline'; // pas de réseau : on réessaiera
  }
  renderCloud();
}

function cloudChanged() {
  cloud.dirty = true;
  saveCloud();
  if (!cloud.code || !cloud.linked) return renderCloud();
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushCloud, 1200);
  renderCloud();
}

// Remplace les vins affichés par ceux de la base (sans les compter comme des changements).
function setWines(list) {
  wines = list;
  rememberWines();
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, wines }));
  refreshChoices();
  render();
}

// Envoie les vins du téléphone et les suppressions. La base garde, vin par vin, la version
// la plus récente, n'efface que les vins supprimés explicitement, et renvoie la cave à jour.
let pushing = null;
async function pushCloud() {
  if (!cloud.code) return;
  clearTimeout(pushTimer);
  if (pushing) return pushing.then(() => cloud.dirty && pushCloud());
  pushing = (async () => {
    cloudState = 'busy';
    renderCloud();
    const sentWines = JSON.stringify(wines);
    const deleted = Object.entries(cloud.deleted).map(([id, at]) => ({ id, at }));
    try {
      const r = await api('PUT', { wines, deleted });
      for (const d of deleted) if (cloud.deleted[d.id] === d.at) delete cloud.deleted[d.id];
      cloud.savedAt = r.savedAt;
      if (JSON.stringify(wines) === sentWines) {
        cloud.dirty = Object.keys(cloud.deleted).length > 0;
        setWines(r.wines); // la cave réunie (avec les ajouts faits ailleurs)
      }
      saveCloud();
      cloudState = 'idle';
      renderCloud();
    } catch (e) { cloudFailed(e); }
  })();
  try { await pushing; } finally { pushing = null; }
  if (cloud.dirty && cloudState === 'idle') pushTimer = setTimeout(pushCloud, 1200);
}

async function pullCloud() {
  if (!cloud.code) return renderCloud();
  if (!cloud.linked || cloud.dirty) {
    // Première connexion de cet appareil, ou changements pas encore envoyés :
    // l'envoi réunit les vins du téléphone et ceux en ligne.
    const first = !cloud.linked;
    const before = wines.length;
    cloud.linked = true;
    saveCloud();
    await pushCloud();
    if (first && cloudState === 'idle') {
      toast(before ? `Cave sauvegardée en ligne (${plural(wines.length, 'vin', 'vins')})` : `Cave récupérée (${plural(wines.length, 'vin', 'vins')})`);
    }
    return;
  }
  if (pushing) return;
  cloudState = 'busy';
  renderCloud();
  try {
    const r = await api('GET');
    if (!cloud.dirty) {
      setWines(r.wines);
      cloud.savedAt = r.savedAt;
      saveCloud();
    }
    cloudState = 'idle';
    renderCloud();
  } catch (e) { cloudFailed(e); }
}

const hhmm = (iso) => {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? `à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : `le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
};

function cloudText() {
  if (!cloud.code) return 'Pas encore activée : vos vins ne sont que sur ce téléphone.';
  if (cloudState === 'busy') return 'Synchronisation…';
  if (cloudState === 'error') return cloudError;
  if (cloudState === 'offline' || cloud.dirty) return 'Hors ligne : les derniers changements seront envoyés au retour du réseau.';
  return cloud.savedAt ? `Tout est sauvegardé en ligne (${hhmm(cloud.savedAt)}).` : 'Tout est sauvegardé en ligne.';
}

function renderCloud() {
  const warn = !cloud.code || cloudState === 'error';
  $('#cloud-status').textContent = cloudText();
  $('#cloud-status').className = 'cloud-status ' + (warn ? 'warn' : cloudState === 'offline' || cloud.dirty ? 'wait' : 'ok');
  $('#cloud-btn').textContent = cloud.code ? 'Changer le code' : 'Activer la sauvegarde en ligne';
  settingsBtn.classList.toggle('alert', warn);
}

const cloudDialog = $('#cloud-dialog');
$('#cloud-btn').addEventListener('click', () => {
  settings.close();
  $('#cloud-error').hidden = true;
  $('#cloud-form').elements.code.value = '';
  cloudDialog.showModal();
});
$('#cloud-cancel').addEventListener('click', () => cloudDialog.close());
$('#cloud-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = normCode(e.target.elements.code.value);
  if (!code) return;
  const err = $('#cloud-error');
  const prev = cloud.code;
  cloud.code = code;
  try {
    await api('GET'); // vérifie le code avant de l'enregistrer
  } catch (ex) {
    cloud.code = prev;
    err.textContent = ex.status === 401 && !ex.foreign ? 'Ce code ne correspond pas.' : ex.status ? ex.message : 'Pas de réseau, réessayez plus tard.';
    err.hidden = false;
    return;
  }
  saveCloud();
  cloudDialog.close();
  await pullCloud();
});

window.addEventListener('online', () => cloud.dirty ? pushCloud() : pullCloud());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !els.dialog.open) pullCloud();
});

/* ---------- Démarrage ---------- */

refreshChoices();
render();
pullCloud();

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(console.error));
}
