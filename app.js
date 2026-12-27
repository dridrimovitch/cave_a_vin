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
  // Photo retirée ou remplacée, ou vin supprimé : elle sera effacée en ligne un peu plus tard.
  const photos = usedPhotos();
  for (const prev of prevById.values()) {
    const id = JSON.parse(prev).photo?.id;
    if (id && !photos.has(id)) cloud.oldPhotos[id] = now;
  }
  for (const id of photos) delete cloud.oldPhotos[id];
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

/* ---------- Utilitaires ---------- */

const $ = (sel) => document.querySelector(sel);
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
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
  orange: { bg: '#AE5226', dark: true, many: 'Oranges', a: 'un orange', ask: 'un orange', of: "d'orange" },
  autre: { bg: '#6F665F', dark: true, many: 'Autres', a: 'un vin', ask: 'autre chose', of: 'autres' },
};
const MAIN_COLORS = ['rouge', 'blanc', 'rose', 'effervescent', 'liquoreux'];
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>';
const quilles = (n) => (n > 1 ? 'quilles' : 'quille');
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

let view = 'cave';    // cave | carnet | stats | souhaits
let open = '';        // page ouverte par-dessus l'accueil : une couleur, 'boire', 'recherche' ('' = accueil)
let filter = 'all';   // all | ready | wait | empty
let shownWine = null; // id du vin dont la fiche est ouverte

const els = {
  stack: $('#stack'),
  journal: $('#journal'),
  stats: $('#stats'),
  wishes: $('#wishes'),
  counts: $('#counts'),
  page: $('#page'),
  fiche: $('#fiche'),
  title: $('#title'),
  dialog: $('#dialog'),
  form: $('#form'),
};
for (const c of COLORS) els.form.elements.color.add(new Option(c.label, c.value));

const openColor = () => (COLOR_INFO[open] ? open : '');
const colorOf = (w) => (COLOR_INFO[w.color] ? w.color : 'autre');
// Un souhait est un vin repéré mais pas encore acheté (`wish: true`) : il n'est jamais compté dans la cave.
const cellar = () => wines.filter((w) => !w.wish);
const wishList = () => wines.filter((w) => w.wish);
const ofColor = (v) => cellar().filter((w) => colorOf(w) === v);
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
  els.stack.hidden = view !== 'cave';
  els.journal.hidden = view !== 'carnet';
  els.stats.hidden = view !== 'stats';
  els.wishes.hidden = view !== 'souhaits';
  renderWishButton();
  for (const [id, v] of [['#home-btn', 'cave'], ['#journal-btn', 'carnet'], ['#stats-btn', 'stats'], ['#wish-btn', 'souhaits']]) {
    if (v === view) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  document.querySelector('.app').dataset.view = view;
  if (view === 'carnet') renderJournal();
  else if (view === 'stats') renderStats();
  else if (view === 'souhaits') renderWishes();
  else renderHome();
  renderPage();
  renderFiche();
  // Ce qui est recouvert ne doit plus être atteignable au clavier.
  const covered = Boolean(open || shownWine);
  for (const el of [document.querySelector('header'), els.counts, els.stack, els.journal, els.stats, els.wishes]) el.inert = covered;
  els.page.inert = document.querySelector('.tabbar').inert = Boolean(shownWine);
}

function renderHome() {
  const all = inStock(cellar());
  els.title.innerHTML = 'Une quille<br>pour ce soir&nbsp;?';
  const nb = sum(all);
  const nr = readyCount(all);
  const some = all.some((w) => ['ready', 'past'].includes(drinkStatus(w)));
  els.counts.innerHTML = `<p><b>${nb}</b> ${quilles(nb)} <span>en cave</span>${some ? '' : `, dont <b class="go">${nr}</b> à boire`}</p>` +
    (some ? `<button type="button" class="to-drink" data-open="boire"><span><b class="go">${nr}</b> à boire ${CHEVRON}</span></button>` : '') +
    (cellar().length ? `<button type="button" class="to-search" data-open="recherche" aria-label="Chercher un vin">${LOUPE}</button>` : '');
  els.stack.innerHTML = shownColors().map((v, i) => {
    const ci = COLOR_INFO[v];
    const ws = ofColor(v);
    const n = sum(inStock(ws));
    return `<section class="tile${ci.dark ? ' dark' : ''}" style="--c:${ci.bg};z-index:${i + 1}">
      <button class="head" data-open="${v}">
        <span class="t"><span class="h">${ci.many}</span><small>${n ? `${plural(n, 'quille', 'quilles')} · ${readyCount(ws)} à boire` : 'Aucune quille'}</small></span>
        <span class="arrow">${ARROW}</span>
      </button>
    </section>`;
  }).join('');
}

const ORDER = { ready: 0, past: 0, wait: 1, unknown: 2 };

const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
const LOUPE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';
const BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';

// Vignette d'un vin : la photo de l'étiquette, sinon une bouteille à la couleur du vin.
const bottle = (v) => `<svg viewBox="0 0 24 64" aria-hidden="true"><path d="M9 2h6v17c0 4 5 6 5 13v26a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V32c0-7 5-9 5-13z" fill="${COLOR_INFO[v].bg}" stroke="rgba(43,37,35,.35)"/><path d="M4 37h16v14H4z" fill="#FFFCF7" stroke="rgba(43,37,35,.2)"/><path d="M8.5 2h7v7h-7z" fill="rgba(43,37,35,.45)"/></svg>`;
const picture = (w) => `<span class="pic" style="--c:${COLOR_INFO[colorOf(w)].bg}">${w.photo ? `<img src="${esc(w.photo.thumb)}" alt="">` : bottle(colorOf(w))}</span>`;

// La garde en toutes lettres : { cls, text }.
function guard(w) {
  const s = drinkStatus(w);
  if (s === 'ready') return { cls: `is-${s}`, text: w.drinkUntil ? (w.drinkUntil === thisYear() ? 'À boire cette année' : `À boire jusqu'en ${w.drinkUntil}`) : 'À boire' };
  if (s === 'wait') return { cls: `is-${s}`, text: `À garder jusqu'en ${w.drinkFrom}` };
  if (s === 'past') return { cls: `is-${s}`, text: `Apogée dépassée depuis ${w.drinkUntil}` };
  return { cls: `is-${s}`, text: 'Garde non renseignée' };
}
// La couleur du vin, en pastille et en toutes lettres : une photo d'étiquette ne la montre pas.
const colorTag = (w, text = '') => {
  const v = colorOf(w);
  const name = v === 'liquoreux' ? 'Liquoreux' : v === 'autre' ? 'Autre' : colorLabel(v);
  return `<small class="said"><i class="tint" style="background:${COLOR_INFO[v].bg}"></i><strong>${name}</strong>${text ? ` · ${text}` : ''}</small>`;
};
const wineSub = (w) => [w.producer, w.appellation].filter(Boolean).map(esc).join(' · ');

// Une ligne de vin, la même partout : vignette, nom, domaine, garde, et une valeur à droite.
function wineRow(w, right, extra = '', attrs = `data-w="${esc(w.id)}"`, before = '') {
  const sub = wineSub(w);
  return `<li><button class="wine-row" ${attrs}>${before}${picture(w)}
    <span class="txt"><b>${esc(w.name)}${w.vintage ? ` <span>${esc(w.vintage)}</span>` : ''}</b>${sub ? `<small>${sub}</small>` : ''}${extra}</span>${right}</button></li>`;
}

/* Page en plein écran : une couleur, les vins à boire ou la recherche */

function renderPage() {
  els.page.hidden = !open;
  if (open !== 'recherche') delete els.page.dataset.search;
  if (!open) return;
  els.page.setAttribute('aria-label', open === 'boire' ? 'Vins à boire' : open === 'recherche' ? 'Recherche' : 'Vins de cette couleur');
  if (open === 'boire') return renderDrink();
  if (open === 'recherche') return renderSearch();
  const ci = COLOR_INFO[open];
  const ws = ofColor(open);
  const stock = inStock(ws);
  const n = sum(stock);
  const hasEmpty = ws.some((w) => !(w.quantity > 0));
  if (filter === 'empty' && !hasEmpty) filter = 'all';
  const list = (filter === 'empty' ? ws.filter((w) => !(w.quantity > 0)) : stock.filter((w) => filter === 'all' || drinkStatus(w) === filter))
    .sort((a, b) => ORDER[drinkStatus(a)] - ORDER[drinkStatus(b)] || (a.drinkUntil || 9999) - (b.drinkUntil || 9999) || (a.name || '').localeCompare(b.name || '', 'fr'));
  const cols = shownColors();
  const next = cols[(cols.indexOf(open) + 1) % cols.length];
  const f = (k, l) => `<button data-f="${k}" aria-pressed="${filter === k}">${l}</button>`;
  els.page.className = 'page' + (ci.dark ? ' dark' : '');
  els.page.style.setProperty('--c', ci.bg);
  const scrolled = els.page.querySelector('.scroller')?.scrollTop || 0;
  els.page.innerHTML = `<div class="page-top">
      <button class="round" data-back aria-label="Retour à l'accueil">${BACK}</button>
      <h2>${ci.many}</h2>
      <p>${n ? `${plural(n, 'quille', 'quilles')}<br>${readyCount(ws)} à boire` : ''}</p>
      <div class="seg" role="group" aria-label="Filtrer">${f('all', 'Toutes')}${f('ready', 'À boire')}${f('wait', 'À garder')}${hasEmpty ? f('empty', 'Épuisés') : ''}</div>
    </div>
    <div class="scroller">
      ${list.length ? `<ul class="rows">${list.map((w) => {
        const g = guard(w);
        return wineRow(w, `<span class="qty">${w.quantity || 0}</span>`, `<small class="guard ${g.cls}">${g.text}</small>`);
      }).join('')}</ul>` : `<p class="empty">${stock.length ? 'Aucun vin dans ce filtre.' : 'Pas encore de quille ici.'}</p>`}
      <div class="nav"><button data-add>+ Ajouter ${esc(ci.a)}</button>${next !== open ? `<button data-next="${next}">${COLOR_INFO[next].many} →</button>` : ''}</div>
    </div>`;
  els.page.querySelector('.scroller').scrollTop = scrolled;
}

// Du plus pressé au moins pressé, puis par nom.
const byUrgency = (a, b) => (a.drinkUntil || 9999) - (b.drinkUntil || 9999) || byName(a, b);
const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'fr') || (a.vintage || 0) - (b.vintage || 0);
const group = (title, ws, row, note = '') => (ws.length ? `<h3>${title}${note ? ` <span>${note}</span>` : ''}</h3><ul class="rows">${ws.map(row).join('')}</ul>` : '');

/* À boire : toutes les couleurs réunies, le plus pressé d'abord */

let drinkColor = '';
const plainPage = () => { els.page.className = 'page plain'; els.page.style.setProperty('--c', '#EBE1D3'); };

// Les titres de la liste disent déjà « à boire » ou « dépassée » : la ligne ne garde que la date.
function shortGuard(w) {
  const text = !w.drinkUntil ? '' : drinkStatus(w) === 'past' ? `depuis ${w.drinkUntil}` : w.drinkUntil === thisYear() ? 'cette année' : `jusqu'en ${w.drinkUntil}`;
  return text && `<span class="guard ${guard(w).cls}">${text}</span>`;
}

function renderDrink() {
  const all = inStock(cellar()).filter((w) => ['ready', 'past'].includes(drinkStatus(w)));
  const colors = COLORS.map((c) => c.value).filter((v) => all.some((w) => colorOf(w) === v));
  if (!colors.includes(drinkColor)) drinkColor = '';
  const list = all.filter((w) => !drinkColor || colorOf(w) === drinkColor).sort(byUrgency);
  const ready = list.filter((w) => drinkStatus(w) === 'ready');
  const soon = (w) => w.drinkUntil && w.drinkUntil <= thisYear() + 1;
  const n = sum(ready);
  const unknown = inStock(cellar()).filter((w) => drinkStatus(w) === 'unknown').length;
  const row = (w) => wineRow(w, `<span class="qty">${w.quantity}</span>`, colorTag(w, shortGuard(w)));
  const top = els.page.querySelector('.scroller')?.scrollTop || 0;
  const left = els.page.querySelector('.pills')?.scrollLeft || 0;
  plainPage();
  els.page.innerHTML = `<div class="page-top">
      <button class="round" data-back aria-label="Retour à l'accueil">${BACK}</button>
      <h2>À boire</h2>
      <p>${plural(n, 'quille', 'quilles')}</p>
      ${colors.length > 1 ? `<div class="pills" role="group" aria-label="Filtrer par couleur">${colors.map((v) =>
        `<button data-dc="${v}" aria-pressed="${v === drinkColor}"><i style="background:${COLOR_INFO[v].bg}"></i>${COLOR_INFO[v].many}</button>`).join('')}</div>` : ''}
    </div>
    <div class="scroller">
      ${group('À ouvrir vite', ready.filter(soon), row, `d'ici fin ${thisYear() + 1}`)}
      ${group('Rien ne presse', ready.filter((w) => !soon(w)), row)}
      ${group('Apogée dépassée', list.filter((w) => drinkStatus(w) === 'past'), row, 'à goûter sans attendre')}
      ${list.length ? '' : '<p class="empty">Aucune quille à boire pour le moment.</p>'}
      ${unknown ? `<p class="aside">${unknown > 1 ? `${unknown} vins n'ont pas de période de garde : ils ne sont pas dans cette liste.` : "1 vin n'a pas de période de garde : il n'est pas dans cette liste."}</p>` : ''}
    </div>`;
  els.page.querySelector('.scroller').scrollTop = top;
  const pills = els.page.querySelector('.pills');
  if (pills) pills.scrollLeft = left;
}

/* Recherche : dans la cave, les vins épuisés et les souhaits */

let query = '';

// Ce qu'on voit déjà sur la ligne d'un vin, puis ce qui est seulement dans sa fiche.
// Apostrophes (droites ou courbes) et tirets comptent comme des espaces.
const plainText = (s) => norm(s).replace(/œ/g, 'oe').replace(/[^\p{L}\p{N}]/gu, ' ');
const seenText = (w) => plainText([w.name, w.vintage, w.producer, w.appellation, colorLabel(w.color)].filter(Boolean).join(' '));
const HIDDEN_FIELDS = [['Région', (w) => w.region], ['Cépage', (w) => (w.grapes || []).join(', ')], ['Repéré', (w) => w.seenAt], ['Notes', (w) => w.notes]];

// Tous les mots tapés doivent s'y trouver. Renvoie null, ou { why } : l'endroit où, s'il ne se voit pas sur la ligne.
function match(w, words) {
  const seen = seenText(w);
  let why = '';
  for (const word of words) {
    if (seen.includes(word)) continue;
    const field = HIDDEN_FIELDS.find(([, get]) => plainText(get(w)).includes(word));
    if (!field) return null;
    why ||= `${field[0]} : ${excerpt(field[1](w), word)}`;
  }
  return { why };
}
// Une note peut être longue : on montre le passage trouvé.
function excerpt(text, word) {
  const at = plainText(text).indexOf(word);
  return at > 24 ? `…${text.slice(text.lastIndexOf(' ', at - 8) + 1)}` : text;
}

// Le champ reste en place pendant la frappe (sinon le clavier se fermerait) : seuls les résultats changent.
function renderSearch() {
  if (!('search' in els.page.dataset)) {
    els.page.dataset.search = '';
    plainPage();
    els.page.innerHTML = `<div class="page-top search-top">
        <button class="round" data-back aria-label="Retour à l'accueil">${BACK}</button>
        <div class="search-box">${LOUPE}<input id="search-input" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Chercher un vin" placeholder="Nom, domaine, cépage…"></div>
      </div>
      <div class="scroller"><p class="sr" role="status"></p><div id="found"></div></div>`;
    $('#search-input').value = query;
  }
  const words = plainText(query).split(/\s+/).filter(Boolean);
  const hits = wines.map((w) => ({ w, m: match(w, words) })).filter(({ w, m }) => m && (words.length || (!w.wish && w.quantity > 0)))
    .sort((a, b) => byName(a.w, b.w));
  const row = ({ w, m }) => {
    const g = guard(w);
    const text = m.why ? esc(m.why) : w.wish ? (w.seenAt ? `Repéré ${esc(w.seenAt)}` : '') : `<span class="guard ${g.cls}">${g.text.replace(/ depuis.*/, '')}</span>`;
    return wineRow(w, w.wish ? '' : `<span class="qty">${w.quantity || 0}</span>`, colorTag(w, text));
  };
  const pick = (test) => hits.filter(({ w }) => test(w));
  $('#found').innerHTML = group(words.length ? 'En cave' : 'Toute la cave, de A à Z', pick((w) => !w.wish && w.quantity > 0), row) +
    group('Épuisés', pick((w) => !w.wish && !(w.quantity > 0)), row) +
    group('Dans les souhaits', pick((w) => w.wish), row) +
    (hits.length ? '' : `<p class="empty">${words.length ? `Aucun vin ne correspond à « ${esc(query.trim())} ».` : 'Aucune quille en cave.'}</p>`);
  els.page.querySelector('[role=status]').textContent = words.length ? plural(hits.length, 'vin trouvé', 'vins trouvés') : '';
}
els.page.addEventListener('input', (e) => {
  if (e.target.id !== 'search-input') return;
  query = e.target.value;
  renderSearch();
  els.page.querySelector('.scroller').scrollTop = 0;
});
// « Rechercher » sur le clavier, ou faire défiler les résultats : le clavier se range.
els.page.addEventListener('keydown', (e) => { if (e.target.id === 'search-input' && e.key === 'Enter') e.target.blur(); });
els.page.addEventListener('touchmove', () => { if (document.activeElement?.id === 'search-input') document.activeElement.blur(); }, { passive: true });

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

// La tuile touchée s'agrandit jusqu'à remplir l'écran (et l'inverse en revenant).
function tileClip(v) {
  const tile = els.stack.querySelector(`[data-open="${v}"]`)?.closest('.tile');
  if (!tile || view !== 'cave' || calm()) return null;
  const t = tile.getBoundingClientRect();
  const a = document.querySelector('.app').getBoundingClientRect();
  return `inset(${t.top - a.top}px ${a.right - t.right}px ${Math.max(0, a.bottom - t.bottom)}px ${t.left - a.left}px round 30px)`;
}
function openPage(v) {
  open = v;
  filter = 'all';
  drinkColor = query = '';
  render();
  els.page.querySelector('.scroller').scrollTop = 0;
  if (v === 'recherche') $('#search-input').focus({ preventScroll: true }); // dans le même geste, pour que l'iPhone ouvre le clavier
  else if (v === 'boire') els.page.querySelector('[data-back]').focus({ preventScroll: true, focusVisible: false });
  if (!COLOR_INFO[v] && !calm()) els.page.animate([{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: EASE });
  const from = tileClip(v);
  if (from) els.page.animate([{ clipPath: from }, { clipPath: 'inset(0 0 0 0 round 0px)' }], { duration: 380, easing: EASE });
}
function closePage() {
  const v = open;
  const to = tileClip(v);
  open = '';
  render();
  document.querySelector(`[data-open="${v}"]`)?.focus({ preventScroll: true, focusVisible: false });
  if (!to) return;
  els.page.hidden = false;
  els.page.animate([{ clipPath: 'inset(0 0 0 0 round 0px)' }, { clipPath: to }], { duration: 280, easing: EASE })
    .finished.catch(() => {}).then(() => { els.page.hidden = !open; });
}

/* Fiche d'un vin, en plein écran : la photo, trois repères, la garde, puis le reste. */

// Barre de garde : trop jeune, à point, trop vieux, avec un repère sur l'année en cours.
function guardBar(w) {
  const { drinkFrom: a, drinkUntil: b } = w;
  if (!a || !b) return '';
  const now = thisYear();
  const margin = Math.max(2, Math.round((b - a) * 0.4));
  const lo = Math.min(a - margin, now - 1);
  const hi = Math.max(b + 1 + margin, now + 2);
  const at = (y) => ((y - lo) / (hi - lo)) * 100;
  const s = drinkStatus(w);
  return `<div class="gbar" role="img" aria-label="${esc(guard(w).text)}">
    <div class="track"><i style="left:${at(a)}%;right:${100 - at(b + 1)}%"></i><b class="is-${s}" style="left:${at(now + 0.5)}%"></b></div>
    <div class="years"><span style="left:${at(a)}%">${a}</span><span style="left:${at(b + 1)}%">${b}</span></div>
  </div>`;
}

function renderFiche() {
  const w = wines.find((x) => x.id === shownWine);
  if (!w) shownWine = null;
  els.fiche.hidden = !w;
  if (!w) return;
  const ci = COLOR_INFO[colorOf(w)];
  const q = w.quantity || 0;
  const id = esc(w.id);
  const rated = tastingsOf(w).filter((t) => t.rating);
  const mean = rated.reduce((s, t) => s + t.rating, 0) / rated.length;
  const g = guard(w);
  const sub = wineSub(w);
  const facts = [
    ['Région', w.region],
    [w.grapes?.length > 1 ? 'Cépages' : 'Cépage', (w.grapes || []).join(', ')],
    ['Couleur', colorLabel(w.color)],
    ['Prix', !w.wish && w.price != null ? `${w.price.toLocaleString('fr-FR')} € la quille` : ''],
    ['Repéré', w.seenAt],
    ['Noté le', w.wish && w.createdAt ? new Date(w.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : ''],
    ['Notes', w.notes],
  ].filter(([, v]) => v);
  const scrolled = els.fiche.dataset.id === w.id ? els.fiche.querySelector('.scroller')?.scrollTop || 0 : 0;
  els.fiche.dataset.id = w.id;
  els.fiche.className = 'fiche' + (ci.dark ? ' dark' : '');
  els.fiche.style.setProperty('--c', ci.bg);
  els.fiche.innerHTML = `<div class="fiche-bar">
      <button class="round" data-close aria-label="Fermer la fiche">${BACK}</button>
      <button class="pill" data-act="edit">Modifier</button>
    </div>
    <div class="scroller">
      <div class="hero">${w.photo ? `<button data-photo="${id}" aria-label="Voir l'étiquette en grand"><img src="${esc(w.photo.thumb)}" alt=""></button>` : bottle(colorOf(w))}</div>
      <div class="sheet-body">
        <h2>${esc(w.name)}</h2>
        <p class="sub">${[sub, w.vintage ? esc(w.vintage) : ''].filter(Boolean).join(' · ')}</p>
        ${w.wish ? '' : `<dl class="trio">
          <div><dt>En cave</dt><dd>${q}</dd></div>
          <div><dt>Ma note</dt><dd>${rated.length ? `${mean.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ★` : '–'}</dd></div>
          <div><dt>Déjà bues</dt><dd>${tastingsOf(w).length}</dd></div>
        </dl>
        <section class="keep"><p class="guard ${g.cls}">${g.text}</p>${guardBar(w)}</section>`}
        ${w.wish && w.price != null ? `<p class="seen">Vu à <b>${esc(w.price.toLocaleString('fr-FR'))} €</b></p>` : ''}
        ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
        ${pastTastings(w)}
      </div>
    </div>
    <div class="fiche-acts">${w.wish ? '<button class="main" data-buy>Je l\'ai acheté</button>'
      : `<button class="main" data-act="dec" ${q ? '' : 'disabled'}>J'en ai bu une</button><button data-act="inc">+ 1 quille</button>`}</div>`;
  els.fiche.querySelector('.scroller').scrollTop = scrolled;
  if (w.photo) sharpen(w.photo.id);
}

// La miniature d'abord, puis la grande photo si elle est dans le téléphone.
let heroUrl = '';
let heroId = '';
async function sharpen(id) {
  if (heroId !== id) {
    const photo = await localPhoto(id);
    if (!photo) return;
    if (heroUrl) URL.revokeObjectURL(heroUrl);
    heroUrl = URL.createObjectURL(new Blob([photo.bytes], { type: 'image/jpeg' }));
    heroId = id;
  }
  const w = wines.find((x) => x.id === shownWine);
  const img = els.fiche.querySelector('.hero img');
  if (img && w?.photo?.id === id) img.src = heroUrl;
}

function showWine(w) {
  if (!w) return;
  shownWine = w.id;
  render();
  els.fiche.querySelector('[data-close]').focus({ preventScroll: true, focusVisible: false });
  if (!calm()) els.fiche.animate([{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: EASE });
}
function closeWine() {
  const id = shownWine;
  shownWine = null;
  render();
  document.querySelector(`[data-w="${CSS.escape(id)}"]`)?.focus({ preventScroll: true, focusVisible: false });
}

function goTo(v) {
  view = v;
  open = '';
  shownWine = null;
  render();
}

function update() {
  saveWines();
  refreshChoices();
  render();
}

els.stack.addEventListener('click', (e) => {
  const b = e.target.closest('[data-open]');
  if (b) openPage(b.dataset.open);
});
els.page.addEventListener('click', (e) => {
  const d = e.target.closest('button')?.dataset;
  if (!d) return;
  if ('back' in d) return closePage();
  if ('add' in d) return openForm(null);
  if (d.w) return showWine(wines.find((x) => x.id === d.w));
  if (d.dc) {
    drinkColor = d.dc === drinkColor ? '' : d.dc;
    render();
    els.page.querySelector('.scroller').scrollTop = 0;
    els.page.querySelector(`[data-dc="${d.dc}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (d.next) { open = d.next; filter = 'all'; }
  else if (d.f) filter = d.f;
  render();
  els.page.querySelector('.scroller').scrollTop = 0;
});
els.fiche.addEventListener('click', (e) => {
  const d = e.target.closest('button')?.dataset;
  const w = wines.find((x) => x.id === shownWine);
  if (!d || !w) return;
  if ('close' in d) return closeWine();
  if (d.photo) return openPhoto(d.photo);
  if (d.tasting) return openTasting(d.id, d.tasting);
  if ('buy' in d) return openForm(w, 'buy');
  if (d.act === 'edit') return openForm(w, w.wish ? 'wish' : 'cave');
  if (d.act === 'inc') {
    const undo = snapshot();
    w.quantity = (w.quantity || 0) + 1;
    w.updatedAt = new Date().toISOString();
    update();
    toast(`${plural(w.quantity, 'quille', 'quilles')} en cave`, undo);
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

$('#home-btn').addEventListener('click', () => (open && !shownWine ? closePage() : goTo('cave')));

// Bouton + : deux petites options d'abord (cave ou souhaits), puis le formulaire.
function toggleAddMenu(show) {
  $('#add-menu').hidden = $('#add-scrim').hidden = !show;
  $('#add-btn').setAttribute('aria-expanded', show);
}
const addMenuOpen = () => !$('#add-menu').hidden;
$('#add-btn').addEventListener('click', () => {
  toggleAddMenu(!addMenuOpen());
  if (!addMenuOpen()) return;
  $('#toast').hidden = true; // il recouvrirait les options
  $('#add-menu button').focus({ focusVisible: false });
});
$('#add-scrim').addEventListener('click', () => toggleAddMenu(false));
$('.tabbar').addEventListener('click', (e) => { if (!e.target.closest('#add-btn')) toggleAddMenu(false); });
$('#add-menu').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  toggleAddMenu(false);
  openForm(null, b.dataset.dest);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  if (addMenuOpen()) { toggleAddMenu(false); $('#add-btn').focus(); } else if (shownWine) closeWine(); else if (open) closePage();
});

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
  return `<div class="pills" role="group" aria-label="Filtrer le carnet">${filters.map((k) =>
      `<button data-jf="${k}" aria-pressed="${k === journalFilter}">${JOURNAL_FILTERS[k].label}</button>`).join('')}${colors.map((v) =>
    `<button data-jc="${v}" aria-pressed="${v === journalColor}"><i style="background:${COLOR_INFO[v].bg}"></i>${COLOR_INFO[v].many}</button>`).join('')}</div>`;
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
  els.title.textContent = 'Déjà bues';
  els.counts.innerHTML = `<p><b>${n}</b> ${quilles(n)} en ${year}${rated.length ? `, <b>${mean.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ★</b> de moyenne` : ''}</p>`;

  const months = new Map();
  for (const e of all) {
    const key = dateText(e.t.date, { month: 'long', year: 'numeric' });
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(e);
  }
  const scrolled = [...els.journal.querySelectorAll('.pills')].map((p) => p.scrollLeft);
  const list = [...months].map(([month, list]) => `<h2>${esc(month)}</h2><ul class="rows">${list.map(({ w, t }) => {
    const text = [MOMENTS[t.moment], t.pairing, t.comment].filter(Boolean).map(esc).join(' · ');
    return wineRow(w, t.rating ? `<span class="stars">${esc(t.rating)} ★</span>` : hasDetails(t) ? '' : '<span class="todo">À noter</span>',
      colorTag(w, text), `data-tasting="${esc(t.id)}" data-id="${esc(w.id)}"`, `<span class="day">${Number(t.date.slice(8))}</span>`);
  }).join('')}</ul>`).join('');
  els.journal.innerHTML = filters + (list || (entries.length
    ? '<p class="none">Aucune quille ne correspond à ces deux filtres. <button data-jclear>Tout afficher</button></p>'
    : `<p class="none">Aucune quille ouverte pour l'instant. Dans la fiche d'un vin, touchez « J'en ai bu une » : elle s'ajoutera ici.</p>`));
  els.journal.querySelectorAll('.pills').forEach((p, i) => { p.scrollLeft = scrolled[i] || 0; });
}

$('#journal-btn').addEventListener('click', () => { goTo('carnet'); els.journal.scrollTop = 0; });
els.journal.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.photo) return openPhoto(d.photo);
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

/* ---------- Statistiques ---------- */

// Tout est calculé à partir des vins et de leurs dégustations : rien de plus à saisir.
const STATS_YEARS = 8;   // années montrées dans « À boire, année par année »
const STATS_ROWS = 6;    // lignes montrées avant « Tout afficher »
const STATS_BY = {
  color: { label: 'Couleur', of: (w) => [COLOR_INFO[colorOf(w)].many] },
  region: { label: 'Région', of: (w) => [w.region] },
  grape: { label: 'Cépage', of: (w) => w.grapes || [], note: 'Un assemblage compte pour chacun de ses cépages.' },
  vintage: { label: 'Millésime', of: (w) => [w.vintage], none: 'Sans millésime' },
};
let statsBy = 'color';
let statsAll = false;       // toutes les lignes de la répartition
let statsYear = null;       // année choisie (null = cette année)
let statsYearAll = false;   // tous les vins de l'année choisie

const euros = (n, digits = 0) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits });
const readyIn = (w, y) => Boolean(w.drinkFrom || w.drinkUntil) && (w.drinkFrom || 0) <= y && y <= (w.drinkUntil || Infinity);
const wineTitle = (w) => `${esc(w.name)}${w.vintage ? ` <span>${esc(w.vintage)}</span>` : ''}`;
const andList = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} et ${list[list.length - 1]}` : `${list[0]}`);

// Quilles par valeur : { label, n }, les non renseignées à part et toujours en dernier.
function countBy(ws, { of, none = 'Non renseigné' }) {
  const groups = new Map();
  let missing = 0;
  for (const w of ws) {
    const values = new Map(of(w).map((v) => (v ?? '').toString().trim()).filter(Boolean).map((v) => [norm(v), v]));
    if (!values.size) missing += w.quantity;
    for (const [key, label] of values) {
      if (!groups.has(key)) groups.set(key, { label, n: 0 });
      groups.get(key).n += w.quantity;
    }
  }
  return { rows: [...groups.values()], missing: missing ? { label: none, n: missing, muted: true } : null };
}

// Barres horizontales : { label, n, color, muted }.
function bars(rows) {
  const max = Math.max(...rows.map((r) => r.n), 1);
  return `<ul class="bars">${rows.map((r) => `<li${r.muted ? ' class="muted"' : ''}>
    <span class="name">${esc(r.label)}</span><b>${r.n}</b>
    <span class="track"><i style="width:${(r.n / max) * 100}%${r.color ? `;background:${r.color}` : ''}"></i></span></li>`).join('')}</ul>`;
}

const colorDot = (v, size) => `<i class="dot-q" style="background:${COLOR_INFO[v].bg}${size ? `;width:${size}px;height:${size}px` : ''}"></i>`;
const colorKeys = COLORS.map((c) => c.value);
// Légende : { v, text }, v étant une couleur de vin.
const colorKey = (rows) => `<ul class="key">${rows.map(({ v, text }) => `<li>${colorDot(v)}${COLOR_INFO[v].many}${text ? ` <b>${esc(text)}</b>` : ''}</li>`).join('')}</ul>`;
const colorBand = (rows) => `<div class="band" aria-hidden="true">${rows.map(({ n, bg }) => `<i style="flex-grow:${n};background:${bg}"></i>`).join('')}</div>`;

// Quilles empilées : un rond par quille, rangé par couleur. counts : une liste { couleur: nombre } par colonne.
// Quand il y en a trop, les ronds rétrécissent, puis un rond vaut plusieurs quilles (`each`).
const DOT_SIZES = [{ size: 16, perRow: 1, max: 7 }, { size: 10, perRow: 2, max: 20 }, { size: 7, perRow: 3, max: 42 }];
function dotStacks(counts, sizes = DOT_SIZES) {
  const max = Math.max(...counts.map((c) => Object.values(c).reduce((a, b) => a + b, 0)));
  const fit = sizes.find((x) => max <= x.max) || sizes[sizes.length - 1];
  const each = Math.max(1, Math.ceil(max / fit.max));
  return {
    note: each > 1 ? `Un rond vaut environ ${each} quilles.` : '',
    stacks: counts.map((c) => {
      const dots = colorKeys.flatMap((v) => (c[v] ? Array(Math.max(1, Math.round(c[v] / each))).fill(colorDot(v, fit.size)) : []));
      const width = Math.max(1, Math.min(dots.length, fit.perRow)) * (fit.size + 2) - 2;
      return `<span class="dots" style="width:${width}px">${dots.join('')}</span>`;
    }),
  };
}
function perColor(items, colorFor, count) {
  const out = {};
  for (const x of items) out[colorFor(x)] = (out[colorFor(x)] || 0) + count(x);
  return out;
}
const colorsIn = (counts) => colorKeys.filter((v) => counts.some((c) => c[v]));

const wineList = (rows) => `<ul class="stat-wines">${rows.map(({ w, info, value }) =>
  `<li><button data-wine="${esc(w.id)}"><i style="background:${COLOR_INFO[colorOf(w)].bg}"></i>
    <span class="name"><b>${wineTitle(w)}</b>${info ? `<small>${info}</small>` : ''}</span><span class="value">${value}</span></button></li>`).join('')}</ul>`;

const statsCard = (title, body) => `<section class="card"><h2>${title}</h2>${body}</section>`;

/* À boire : une quille est comptée chaque année où elle est à point. */
function statsAhead(stock) {
  const now = thisYear();
  const dated = stock.filter((w) => drinkStatus(w) !== 'unknown');
  const unknown = sum(stock) - sum(dated);
  const missing = unknown ? `<p class="hint">${plural(unknown, 'quille', 'quilles')} sans période de garde, non ${unknown > 1 ? 'comptées' : 'comptée'} ici.</p>` : '';
  const title = 'À boire, année par année';
  if (!dated.length) return statsCard(title, `<p class="hint">Indiquez la période de garde de vos vins pour voir quand les boire.</p>${missing}`);

  const years = Array.from({ length: STATS_YEARS }, (_, i) => now + i);
  if (!years.includes(statsYear)) statsYear = now;
  const counts = years.map((y) => sum(dated.filter((w) => readyIn(w, y))));
  const byColor = years.map((y) => perColor(dated.filter((w) => readyIn(w, y)), colorOf, (w) => w.quantity));
  const { stacks, note } = dotStacks(byColor, DOT_SIZES.slice(1));
  const cols = years.map((y, i) => `<button data-year="${y}" aria-pressed="${y === statsYear}" aria-label="${y} : ${plural(counts[i], 'quille', 'quilles')} à point">
    <b>${counts[i]}</b>${stacks[i]}<span class="x">${y}</span></button>`).join('');

  const last = (w) => w.drinkUntil === statsYear;
  const list = dated.filter((w) => readyIn(w, statsYear))
    .sort((a, b) => (a.drinkUntil || 9999) - (b.drinkUntil || 9999) || (a.name || '').localeCompare(b.name || '', 'fr'));
  const shown = statsYearAll ? list : list.slice(0, 4);
  const n = sum(list);
  const urgent = sum(list.filter(last));
  const gaps = years.filter((y, i) => !counts[i]);
  const past = sum(dated.filter((w) => drinkStatus(w) === 'past'));
  const later = sum(dated.filter((w) => w.drinkFrom > years[STATS_YEARS - 1]));
  const notes = [
    gaps.length ? `<strong>Rien à point en ${andList(gaps)}.</strong>` : '',
    past ? `${plural(past, 'quille a', 'quilles ont')} dépassé ${past > 1 ? 'leur' : 'son'} apogée.` : '',
    later ? `${plural(later, 'quille', 'quilles')} à garder au-delà de ${years[STATS_YEARS - 1]}.` : '',
  ].filter(Boolean).join(' ');
  return statsCard(title, `<p class="hint">Quilles à point chaque année, si vous n'en ouvrez aucune d'ici là. Touchez une année.${note ? ` ${note}` : ''}</p>
    <div class="cols" role="group" aria-label="Choisir une année">${cols}</div>
    ${colorKey(colorsIn(byColor).map((v) => ({ v })))}
    ${notes ? `<p>${notes}</p>` : ''}
    <h3>${n ? `${plural(n, 'quille', 'quilles')} à point en ${statsYear}${urgent ? `, dont ${urgent} pour la dernière année` : ''}` : `Aucune quille à point en ${statsYear}`}</h3>
    ${wineList(shown.map((w) => ({ w, info: last(w) ? 'Dernière année' : w.drinkUntil ? `Jusqu'en ${esc(w.drinkUntil)}` : '', value: `× ${w.quantity}` })))}
    ${list.length > shown.length ? `<button class="more-btn" data-year-all>Voir les ${list.length} vins</button>` : ''}
    ${missing}`);
}

function statsStock(stock) {
  const pills = `<div class="pills" role="group" aria-label="Répartir par">${Object.entries(STATS_BY).map(([k, v]) =>
    `<button data-by="${k}" aria-pressed="${k === statsBy}">${v.label}</button>`).join('')}</div>`;
  const title = 'Ce que contient la cave';
  const by = STATS_BY[statsBy];
  const { rows, missing } = countBy(stock, by);
  if (statsBy === 'vintage') rows.sort((a, b) => b.label - a.label);
  else rows.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'fr'));
  if (statsBy === 'color') for (const r of rows) r.color = Object.values(COLOR_INFO).find((c) => c.many === r.label).bg;
  const all = missing ? [...rows, missing] : rows;
  const folded = !statsAll && all.length > STATS_ROWS + 1;
  return statsCard(title, `${pills}
    ${bars(folded ? all.slice(0, STATS_ROWS) : all)}
    ${folded ? `<button class="more-btn" data-by-all>Tout afficher (${all.length})</button>` : ''}
    ${by.note ? `<p class="hint">${by.note}</p>` : ''}`);
}

// Du plus clair au plus foncé, « À point » en bordeaux.
const MOMENT_COLORS = { young: '#D9B9B4', right: '#7B1E2E', old: '#8C817A' };

function statsDrunk() {
  const entries = wines.flatMap((w) => tastingsOf(w).map((t) => ({ w, t })));
  const title = 'Ce qui a été bu';
  if (!entries.length) return statsCard(title, `<p class="hint">Cette partie se remplira quand vous toucherez « J'en ai bu une » dans la fiche d'un vin.</p>`);
  const d = new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = new Date(d.getFullYear(), d.getMonth() - 11 + i, 1);
    const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    const opened = entries.filter(({ t }) => (t.date || '').startsWith(key));
    return {
      n: opened.length,
      colors: perColor(opened, ({ w }) => colorOf(w), () => 1),
      letter: m.toLocaleDateString('fr-FR', { month: 'narrow' }),
      name: m.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
    };
  });
  const total = months.reduce((s, m) => s + m.n, 0);
  const { stacks, note } = dotStacks(months.map((m) => m.colors));
  const judged = entries.filter(({ t }) => MOMENTS[t.moment]);
  const moments = Object.entries(MOMENTS).map(([k, label]) => ({ label, bg: MOMENT_COLORS[k], n: judged.filter(({ t }) => t.moment === k).length })).filter((m) => m.n);
  const best = wines.map((w) => {
    const rated = tastingsOf(w).filter((t) => t.rating);
    return { w, count: rated.length, mean: rated.reduce((s, t) => s + t.rating, 0) / rated.length };
  }).filter((r) => r.mean >= 3).sort((a, b) => b.mean - a.mean || b.count - a.count).slice(0, 5);
  return statsCard(title, `<h3>${plural(total, 'quille', 'quilles')} sur les 12 derniers mois</h3>
    <ul class="cols months">${months.map((m, i) => `<li title="${esc(`${m.name} : ${m.n}`)}"><b aria-hidden="true">${m.n || ''}</b>${stacks[i]}<span class="x" aria-hidden="true">${esc(m.letter)}</span><span class="sr">${esc(`${m.name} : ${m.n}`)}</span></li>`).join('')}</ul>
    ${total ? colorKey(colorsIn(months.map((m) => m.colors)).map((v) => ({ v }))) : ''}${note ? `<p class="hint">${note}</p>` : ''}
    ${judged.length ? `<h3>Bues au bon moment ?</h3>${colorBand(moments)}
      <ul class="band-key">${moments.map((m) => `<li style="flex-grow:${m.n}"><b>${m.n}</b><span><i style="background:${m.bg}"></i>${m.label}</span></li>`).join('')}</ul>
      <p class="hint">Sur ${plural(judged.length, 'dégustation', 'dégustations')} où le moment est noté.</p>` : ''}
    ${best.length ? `<h3>Les mieux notés</h3>${wineList(best.map(({ w, count, mean }) => ({
      w,
      info: `${plural(count, 'dégustation', 'dégustations')}${w.quantity ? `, ${w.quantity} en cave` : ', plus en cave'}`,
      value: `${mean.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ★`,
    })))}` : ''}`);
}

function statsValue(stock) {
  const priced = stock.filter((w) => w.price != null);
  const title = 'Valeur';
  const n = sum(priced);
  if (!n) return statsCard(title, `<p class="hint">Indiquez le prix de vos vins pour voir la valeur de la cave.</p>`);
  const worth = (ws) => ws.reduce((s, w) => s + w.price * w.quantity, 0);
  const total = worth(priced);
  const missing = sum(stock) - n;
  const rows = shownColors().map((v) => ({ v, bg: COLOR_INFO[v].bg, n: worth(priced.filter((w) => colorOf(w) === v)) }))
    .filter((r) => r.n).sort((a, b) => b.n - a.n).map((r) => ({ ...r, text: euros(r.n) }));
  return statsCard(title, `<dl class="money"><div><dt>Total de la cave</dt><dd>${euros(total)}</dd></div><div><dt>Prix moyen d'une quille</dt><dd>${euros(total / n, 2)}</dd></div></dl>
    ${rows.length > 1 ? colorBand(rows) + colorKey(rows) : ''}
    <p class="hint">Au prix d'achat, pour les quilles encore en cave.${missing ? ` ${plural(missing, 'quille', 'quilles')} sans prix, non ${missing > 1 ? 'comptées' : 'comptée'}.` : ''}</p>`);
}

function renderStats() {
  const stock = inStock(cellar());
  const n = sum(stock);
  els.title.textContent = 'En chiffres';
  els.counts.innerHTML = `<p><b>${n}</b> ${quilles(n)}, <b>${stock.length}</b> ${stock.length > 1 ? 'vins différents' : 'vin'}</p>`;
  const scrolled = els.stats.querySelector('.pills')?.scrollLeft || 0;
  els.stats.innerHTML = (stock.length
    ? statsAhead(stock) + statsStock(stock)
    : statsCard('La cave est vide', '<p class="hint">Ajoutez un vin avec le bouton + pour voir vos statistiques.</p>')) +
    statsDrunk() + (stock.length ? statsValue(stock) : '');
  const pills = els.stats.querySelector('.pills');
  if (pills) pills.scrollLeft = scrolled;
}

$('#stats-btn').addEventListener('click', () => {
  statsYear = null;
  statsAll = statsYearAll = false;
  goTo('stats');
  els.stats.scrollTop = 0;
});
els.stats.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.wine) {
    const w = wines.find((x) => x.id === d.wine);
    if (w) showWine(w);
    return;
  }
  let focus;
  if (d.year) { statsYear = Number(d.year); statsYearAll = false; focus = `[data-year="${d.year}"]`; }
  else if (d.by) { statsBy = d.by; statsAll = false; focus = `[data-by="${d.by}"]`; }
  else if ('yearAll' in d) statsYearAll = true;
  else if ('byAll' in d) statsAll = true;
  render();
  if (focus) els.stats.querySelector(focus)?.focus({ preventScroll: true });
});

/* ---------- Liste de souhaits ---------- */

// Un souhait est une fiche de vin comme une autre, avec `wish: true`, zéro quille et `seenAt` (où il a
// été repéré). Il suit donc le même chemin que les vins : photo, sauvegarde en ligne, export.
let wishColor = '';

function renderWishButton() {
  const n = wishList().length;
  $('#wish-count').textContent = n;
  $('#wish-count').hidden = !n;
  $('#wish-btn').setAttribute('aria-label', `Liste de souhaits${n ? ` (${plural(n, 'vin', 'vins')})` : ''}`);
}

function renderWishes() {
  const all = wishList().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const colors = COLORS.map((c) => c.value).filter((v) => all.some((w) => colorOf(w) === v));
  if (!colors.includes(wishColor)) wishColor = '';
  const list = all.filter((w) => !wishColor || colorOf(w) === wishColor);
  els.title.textContent = 'À trouver';
  els.counts.innerHTML =
    `<p><b>${list.length}</b> ${list.length > 1 ? 'vins repérés' : 'vin repéré'}</p>` +
    '<button type="button" data-wish-add>+ vin cool à trouver</button>';
  const scrolled = els.wishes.querySelector('.pills')?.scrollLeft || 0;
  els.wishes.innerHTML = (colors.length > 1 ? `<div class="pills" role="group" aria-label="Filtrer par couleur">${colors.map((v) =>
    `<button data-wc="${v}" aria-pressed="${v === wishColor}"><i style="background:${COLOR_INFO[v].bg}"></i>${COLOR_INFO[v].many}</button>`).join('')}</div>` : '') +
    (list.length ? `<ul class="rows">${list.map(wishRow).join('')}</ul>`
      : '<p class="none">Un vin vous a plu au restaurant ou chez un ami&nbsp;? Notez-le ici, avec une photo de l\'étiquette. Le jour où vous l\'achetez, il passe dans la cave en un geste.</p>');
  const pills = els.wishes.querySelector('.pills');
  if (pills) pills.scrollLeft = scrolled;
}

const wishRow = (w) => wineRow(w, w.price != null ? `<span class="seen-price">${esc(w.price.toLocaleString('fr-FR'))} €</span>` : '',
  colorTag(w, w.seenAt ? `Repéré ${esc(w.seenAt)}` : ''));

$('#wish-btn').addEventListener('click', () => {
  wishColor = '';
  goTo('souhaits');
  els.wishes.scrollTop = 0;
});
els.counts.addEventListener('click', (e) => {
  const d = e.target.closest('button')?.dataset;
  if (d?.open) openPage(d.open);
  else if (d && 'wishAdd' in d) openForm(null, 'wish');
});
els.wishes.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.w) return showWine(wines.find((x) => x.id === d.w));
  if (d.wc) wishColor = d.wc === wishColor ? '' : d.wc;
  render();
  if (d.wc) els.wishes.querySelector(`[data-wc="${d.wc}"]`)?.focus({ preventScroll: true });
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

/* ---------- Photo de l'étiquette ---------- */

// Chaque vin porte `photo: { id, thumb }`. La miniature (3 à 5 Ko) suit le vin partout, même hors
// ligne. La grande photo est rangée à part : dans ce téléphone (IndexedDB, bien plus vaste que
// localStorage) et en ligne (api/photo.js), d'où elle est téléchargée la première fois qu'on la regarde.
const PHOTO_SIDE = 1280;         // plus grand côté, en pixels
const PHOTO_BYTES = 220 * 1024;  // poids visé
const usedPhotos = () => new Set(wines.map((w) => w.photo?.id).filter(Boolean));

let photoDb;
function openPhotoDb() {
  photoDb ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('cave-a-vin', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  photoDb.catch(() => { photoDb = null; });
  return photoDb;
}
async function photoStore(mode, work) {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', mode);
    const req = work(tx.objectStore('photos'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

// Une photo rangée : { id, bytes, sent } ; sent : déjà en ligne.
// `unsaved` garde en mémoire celles que le téléphone n'a pas (encore) pu écrire.
const unsaved = new Map();
async function keepPhoto(photo) {
  unsaved.set(photo.id, photo);
  await photoStore('readwrite', (s) => s.put(photo));
  if (unsaved.get(photo.id) === photo) unsaved.delete(photo.id);
}
async function localPhoto(id) {
  return unsaved.get(id) || photoStore('readonly', (s) => s.get(id)).catch(() => null);
}

const toJpeg = (canvas, quality) => new Promise((resolve, reject) =>
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('jpeg'))), 'image/jpeg', quality));

function drawPhoto(img, sx, sy, sw, sh, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // fond des images transparentes
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Réduit la photo choisie et en tire la miniature (centre de l'image, au format 3:4).
async function preparePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
    const { naturalWidth: w, naturalHeight: h } = img;
    const scale = Math.min(1, PHOTO_SIDE / Math.max(w, h));
    const canvas = drawPhoto(img, 0, 0, w, h, w * scale, h * scale);
    let blob;
    for (const quality of [0.82, 0.7, 0.55, 0.4]) {
      blob = await toJpeg(canvas, quality);
      if (blob.size <= PHOTO_BYTES) break;
    }
    const cw = Math.min(w, h * 3 / 4);
    const ch = Math.min(h, w * 4 / 3);
    const small = drawPhoto(img, (w - cw) / 2, (h - ch) / 2, cw, ch, 108, 144);
    return { id: newId(), thumb: small.toDataURL('image/jpeg', 0.7), bytes: await blob.arrayBuffer() };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* Photo en grand : la miniature d'abord, puis la vraie photo dès qu'elle est là. */

const photoDialog = $('#photo-dialog');
const photoImg = $('#photo-img');
let photoUrl = '';

function showPhoto(bytes) {
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = bytes ? URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) : '';
  if (photoUrl) photoImg.src = photoUrl;
}

async function openPhoto(wineId) {
  const w = wines.find((x) => x.id === wineId);
  if (!w?.photo) return;
  const { id } = w.photo;
  const note = $('#photo-status');
  const title = [w.name, w.vintage].filter(Boolean).join(' ');
  $('#photo-title').textContent = title;
  photoImg.alt = `Étiquette de ${title}`;
  photoImg.src = w.photo.thumb;
  photoImg.dataset.id = id;
  note.textContent = '';
  photoDialog.showModal();
  let photo = await localPhoto(id);
  const stillOpen = () => photoDialog.open && photoImg.dataset.id === id;
  if (!photo && cloud.code) {
    if (stillOpen()) note.textContent = 'Chargement de la photo…';
    try {
      photo = { id, bytes: await fetchPhoto(id), sent: true };
      keepPhoto(photo).catch(console.error);
    } catch (e) {
      if (stillOpen()) {
        note.textContent = !e.status ? 'Pas de réseau : voici la miniature en attendant.'
          : e.status === 404 ? "La grande photo n'est pas encore en ligne. Ouvrez l'app sur le téléphone qui l'a prise."
          : `Voici la miniature. ${e.message}`;
      }
      return;
    }
  }
  if (!stillOpen()) return;
  note.textContent = photo ? '' : "La grande photo n'est pas sur ce téléphone.";
  if (photo) showPhoto(photo.bytes);
}
photoDialog.addEventListener('click', () => photoDialog.close()); // toucher n'importe où referme
photoDialog.addEventListener('close', () => { showPhoto(null); photoImg.removeAttribute('src'); });

/* Dans le formulaire */

let formPhoto = null;  // photo affichée : { id, thumb } et, si elle vient d'être choisie, bytes
let formTicket = 0;    // change à chaque ouverture : une photo préparée trop tard est ignorée

function renderFormPhoto(error = '') {
  $('#photo-preview').hidden = !formPhoto;
  if (formPhoto) $('#photo-preview').src = formPhoto.thumb;
  $('#photo-remove').hidden = !formPhoto;
  $('#photo-error').textContent = error;
  $('#photo-error').hidden = !error;
}

for (const input of document.querySelectorAll('#photo-field input')) {
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const ticket = ++formTicket;
    const submit = els.form.querySelector('[type=submit]');
    submit.disabled = true;
    let error = '';
    let photo = null;
    try { photo = await preparePhoto(file); }
    catch { error = "Cette image n'a pas pu être lue. Essayez-en une autre."; }
    if (ticket !== formTicket) return;
    submit.disabled = false;
    if (photo) formPhoto = photo;
    renderFormPhoto(error);
  });
}
$('#photo-remove').addEventListener('click', () => { formPhoto = null; renderFormPhoto(); });

// À l'enregistrement du vin : range la grande photo et renvoie ce que le vin garde.
function takeFormPhoto() {
  if (!formPhoto) return null;
  const { id, thumb: small, bytes } = formPhoto;
  if (bytes) {
    photosWaiting += 1;
    keepPhoto({ id, bytes, sent: false }).catch((e) => {
      console.error('Photo non rangée', e);
      toast(cloud.code ? "Photo non gardée sur ce téléphone : laissez l'app ouverte pendant l'envoi" : 'Mémoire du téléphone pleine : seule la miniature est gardée');
    });
  }
  return { id, thumb: small };
}

/* ---------- Formulaire ---------- */

const NUM_FIELDS = ['vintage', 'quantity', 'price', 'drinkFrom', 'drinkUntil'];
const TEXT_FIELDS = ['name', 'producer', 'appellation', 'region', 'color', 'notes', 'seenAt'];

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

// Le même formulaire sert à trois choses : un vin de la cave (cave), un souhait (wish),
// ou un souhait acheté qui entre en cave (buy). Chaque champ dit dans quels cas il sert (data-for).
let formMode = 'cave';

function setFormMode(mode) {
  formMode = mode;
  const f = els.form;
  for (const el of f.querySelectorAll('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes(mode);
  const isNew = !f.elements.id.value;
  $('#form-title').textContent = mode === 'buy' ? 'Il entre en cave'
    : !isNew ? (mode === 'wish' ? 'Modifier le souhait' : 'Modifier le vin')
    : mode === 'wish' ? 'Noter un vin' : openColor() ? `Ajouter ${COLOR_INFO[open].a}` : 'Ajouter un vin';
  $('#price-label').textContent = mode === 'wish' ? 'Prix vu (€)' : 'Prix / quille (€)';
  $('#delete-btn').hidden = isNew || mode === 'buy';
  f.querySelector('[type=submit]').textContent = mode === 'buy' ? 'Mettre en cave' : 'Enregistrer';
}

function openForm(w, mode = 'cave') {
  const f = els.form;
  f.reset();
  $('#form-error').hidden = true;
  f.elements.id.value = w ? w.id : '';
  f.elements.color.value = (view === 'souhaits' ? wishColor : openColor()) || 'rouge';
  if (w) {
    for (const k of [...TEXT_FIELDS, ...NUM_FIELDS]) if (w[k] != null) f.elements[k].value = w[k];
  }
  f.elements.price.placeholder = '';
  if (mode === 'buy') {
    // Le prix vu (souvent au restaurant) n'est pas le prix payé : il est rappelé, pas repris.
    $('#buy-wine').textContent = [w.name, w.producer].filter(Boolean).join(' · ');
    f.elements.quantity.value = 1;
    f.elements.price.value = '';
    if (w.price != null) f.elements.price.placeholder = `vu à ${w.price.toLocaleString('fr-FR')} €`;
  }
  setFormMode(mode);
  $('#grape-list').innerHTML = '';
  const grapes = w?.grapes?.length ? w.grapes : [''];
  for (const g of grapes) addGrapeField(g);
  formTicket += 1;
  formPhoto = w?.photo || null;
  f.querySelector('[type=submit]').disabled = false;
  renderFormPhoto();
  els.dialog.showModal();
  els.dialog.scrollTop = 0; // toujours ouvrir en haut, même après une saisie plus bas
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
  if (data.quantity == null || formMode === 'wish') data.quantity = 0;
  if (formMode === 'wish') data.wish = true;
  data.grapes = [...els.form.querySelectorAll('input[name=grape]')].map((i) => i.value.trim()).filter(Boolean);
  return data;
}

function validate(d) {
  if (!d.name) return 'Le nom est obligatoire.';
  if (formMode === 'buy' && !(d.quantity > 0)) return 'Indiquez au moins une quille.';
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
  data.photo = takeFormPhoto();
  const id = els.form.elements.id.value;
  const now = new Date().toISOString();
  const undo = formMode === 'buy' ? snapshot() : null;
  if (id) {
    const w = wines.find((x) => x.id === id);
    if (undo) delete w.wish;
    Object.assign(w, data, { updatedAt: now });
  } else {
    wines.push({ id: newId(), ...data, createdAt: now, updatedAt: now });
  }
  els.dialog.close();
  if (formMode === 'wish') {
    if (!id) { view = 'souhaits'; open = ''; wishColor = ''; }
  } else if (!id) { view = 'cave'; open = data.color || 'autre'; filter = 'all'; }
  update();
  if (undo) {
    showWine(wines.find((x) => x.id === id));
    toast(`${plural(data.quantity, 'quille ajoutée', 'quilles ajoutées')} à la cave`, () => { undo(); $('#wish-btn').click(); });
  } else if (formMode === 'wish') toast(id ? 'Souhait modifié' : 'Ajouté aux souhaits');
  else toast(id ? 'Vin modifié' : 'Ajouté à la cave');
});

for (const b of ['#cancel-btn', '#form-close']) $(b).addEventListener('click', () => els.dialog.close());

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

// code : code secret ; linked : déjà relié une fois à la cave en ligne ;
// dirty : changements pas encore envoyés ; deleted : vins supprimés à signaler (id -> date) ;
// oldPhotos : photos qui ne servent plus, à effacer en ligne (id -> date) ;
// savedAt : dernière sauvegarde réussie.
const CLOUD_DEFAULT = { code: '', linked: false, dirty: false, deleted: {}, oldPhotos: {}, savedAt: null };
let cloud = (() => {
  try { return { ...CLOUD_DEFAULT, ...JSON.parse(localStorage.getItem(CLOUD_KEY)) }; }
  catch { return { ...CLOUD_DEFAULT }; }
})();
cloud.deleted = cloud.deleted || {};
cloud.oldPhotos = cloud.oldPhotos || {};
let cloudState = cloud.code ? 'idle' : 'off'; // off | idle | busy | offline | error
let cloudError = '';
let pushTimer;

const saveCloud = () => localStorage.setItem(CLOUD_KEY, JSON.stringify(cloud));
// Tolère majuscules, espaces et tirets « typographiques » du clavier du téléphone.
const normCode = (c) => (c || '').normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, '');

// Au-delà du délai sans réponse, on abandonne (sinon « Synchronisation… » resterait affiché).
async function callCloud(url, { method = 'GET', body, type, seconds = 20 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), seconds * 1000);
  return fetch(url, {
    method,
    cache: 'no-store',
    signal: ctrl.signal,
    headers: { 'x-cave-code': cloud.code, ...(type ? { 'content-type': type } : {}) },
    body,
  }).finally(() => clearTimeout(timer));
}

async function readReply(res) {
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

const api = async (method, body) =>
  readReply(await callCloud(CLOUD_URL, { method, ...(body ? { body: JSON.stringify(body), type: 'application/json' } : {}) }));

/* Photos en ligne : envoi de celles qui attendent, effacement de celles qui ne servent plus. */

const photoAddress = (id) => `${CLOUD_URL.replace(/cave$/, 'photo')}?id=${encodeURIComponent(id)}`;
const UNDO_DELAY = 10 * 60 * 1000; // laisse le temps d'annuler avant d'effacer une photo en ligne
let photosWaiting = 0;  // photos de ce téléphone pas encore en ligne
let photoError = '';
let photoSync = null;
let photoSyncAgain = false;

async function fetchPhoto(id) {
  const res = await callCloud(photoAddress(id), { seconds: 60 });
  if (!res.ok || !(res.headers.get('content-type') || '').startsWith('image/')) {
    await readReply(res);
    throw Object.assign(new Error('Photo illisible.'), { status: 502 });
  }
  return res.arrayBuffer();
}

async function photosToSend() {
  const used = usedPhotos();
  const stored = await photoStore('readonly', (s) => s.getAll()).catch(() => []);
  return [...new Map([...stored, ...unsaved.values()].map((p) => [p.id, p])).values()].filter((p) => !p.sent && used.has(p.id));
}

async function sendPhotos() {
  photoError = '';
  try {
    const waiting = await photosToSend();
    photosWaiting = waiting.length;
    renderCloud();
    for (const p of waiting) {
      await readReply(await callCloud(photoAddress(p.id), { method: 'PUT', body: p.bytes, type: 'image/jpeg', seconds: 60 }));
      photosWaiting -= 1;
      const sent = { ...p, sent: true };
      await keepPhoto(sent).catch(() => unsaved.set(p.id, sent));
      renderCloud();
    }
    for (const [id, at] of Object.entries(cloud.oldPhotos)) {
      if (cloud.dirty || Date.now() - Date.parse(at) < UNDO_DELAY) continue;
      await readReply(await callCloud(photoAddress(id), { method: 'DELETE' }));
      if (cloud.oldPhotos[id] === at) delete cloud.oldPhotos[id];
      saveCloud();
    }
  } catch (e) {
    if (e.status) photoError = e.message; // sans statut : pas de réseau, on réessaiera
    console.error('Photos en ligne', e);
  }
  renderCloud();
}

// Un seul envoi à la fois ; une demande arrivée entre-temps relance un tour.
function syncPhotos() {
  if (photoSync) { photoSyncAgain = true; return; }
  photoSync = sendPhotos().finally(() => {
    photoSync = null;
    if (photoSyncAgain) { photoSyncAgain = false; syncPhotos(); }
  });
}

// À l'ouverture : libère la place des photos qui ne sont plus dans la cave.
async function tidyPhotos() {
  const used = usedPhotos();
  const ids = await photoStore('readonly', (s) => s.getAllKeys());
  for (const id of ids) if (!used.has(id)) await photoStore('readwrite', (s) => s.delete(id));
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
      syncPhotos();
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
    syncPhotos();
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
  if (photosWaiting) {
    const n = plural(photosWaiting, 'photo', 'photos');
    return photoError ? `Vins sauvegardés, mais ${n} pas encore en ligne. ${photoError}` : `Vins sauvegardés. Envoi des photos en attente (${n}).`;
  }
  return cloud.savedAt ? `Tout est sauvegardé en ligne (${hhmm(cloud.savedAt)}).` : 'Tout est sauvegardé en ligne.';
}

function renderCloud() {
  const warn = !cloud.code || cloudState === 'error';
  $('#cloud-status').textContent = cloudText();
  $('#cloud-status').className = 'cloud-status ' + (warn ? 'warn' : cloudState === 'offline' || cloud.dirty || photosWaiting ? 'wait' : 'ok');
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
tidyPhotos().catch(console.error).then(pullCloud);

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(console.error));
}
