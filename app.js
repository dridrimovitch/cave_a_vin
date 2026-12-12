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
const BOTTLE_COLORS = {
  rouge: '#8E1B2C', blanc: '#E8D9A8', rose: '#F0A8A0', effervescent: '#F3E6C4',
  liquoreux: '#D9A441', orange: '#E08A3C', autre: '#8a7f7a',
};
// Silhouette de bouteille colorée selon le type de vin (en attendant les photos d'étiquettes).
const bottleSvg = (color) =>
  `<svg viewBox="0 0 40 120" aria-hidden="true"><path d="M16 4h8v26c0 6 10 12 10 26v56a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V56c0-14 10-20 10-26z" fill="${BOTTLE_COLORS[color] || BOTTLE_COLORS.autre}"/><path d="M16 4h8v8h-8z" fill="#2b2523" opacity=".55"/><rect x="9" y="66" width="22" height="26" rx="2" fill="#fff" opacity=".85"/><rect x="12" y="72" width="16" height="2" fill="#2b2523" opacity=".5"/><rect x="12" y="78" width="11" height="2" fill="#2b2523" opacity=".35"/><path d="M10 60v48" stroke="#fff" stroke-opacity=".25" stroke-width="2"/></svg>`;
const PIN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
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

function saveWines() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, wines }));
}

let wines = loadWines();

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

/* ---------- Rendu ---------- */

const els = {
  list: $('#list'),
  empty: $('#empty'),
  search: $('#search'),
  color: $('#filter-color'),
  region: $('#filter-region'),
  status: $('#filter-status'),
  sort: $('#sort'),
  showEmpty: $('#show-empty'),
  dialog: $('#dialog'),
  form: $('#form'),
};

for (const c of COLORS) {
  els.color.add(new Option(c.label, c.value));
  els.form.elements.color.add(new Option(c.label, c.value));
}

function refreshChoices() {
  const current = els.region.value;
  els.region.length = 1;
  for (const r of uniqueValues('region')) els.region.add(new Option(r, r));
  els.region.value = [...els.region.options].some((o) => o.value === current) ? current : '';

  for (const [field, id] of [['producer', 'dl-producer'], ['appellation', 'dl-appellation'], ['region', 'dl-region'], ['location', 'dl-location']]) {
    $('#' + id).innerHTML = uniqueValues(field).map((v) => `<option value="${esc(v)}">`).join('');
  }
}

function filtered() {
  const q = norm(els.search.value).trim();
  const terms = q ? q.split(/\s+/) : [];
  const color = els.color.value;
  const region = norm(els.region.value);
  const status = els.status.value;
  const showEmpty = els.showEmpty.checked;

  const res = wines.filter((w) => {
    if (!showEmpty && !(w.quantity > 0)) return false;
    if (color && w.color !== color) return false;
    if (region && norm(w.region) !== region) return false;
    if (status && drinkStatus(w) !== status) return false;
    if (terms.length) {
      const hay = norm([w.name, w.producer, w.appellation, w.region, w.vintage, w.location, w.notes, colorLabel(w.color)].join(' '));
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });

  const byName = (a, b) => (a.name || '').localeCompare(b.name || '', 'fr');
  const sorters = {
    name: byName,
    'vintage-asc': (a, b) => (a.vintage || 9999) - (b.vintage || 9999) || byName(a, b),
    'vintage-desc': (a, b) => (b.vintage || 0) - (a.vintage || 0) || byName(a, b),
    drink: (a, b) => (a.drinkUntil || 9999) - (b.drinkUntil || 9999) || (a.drinkFrom || 9999) - (b.drinkFrom || 9999) || byName(a, b),
    added: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
  };
  return res.sort(sorters[els.sort.value] || byName);
}

function render() {
  const items = filtered();
  els.list.innerHTML = items
    .map((w) => {
      const d = drinkLabel(w);
      const sub1 = [w.producer, w.appellation, w.region].filter(Boolean).map(esc).join(' · ');
      const tags = [
        d ? `<span class="tag ${d.cls}">${esc(d.text)}</span>` : '',
        w.location ? `<span class="tag">${PIN_SVG}${esc(w.location)}</span>` : '',
        w.price != null ? `<span class="tag">${esc(w.price.toLocaleString('fr-FR'))} €</span>` : '',
      ].join('');
      return `<li class="card c-${esc(w.color || 'autre')}${w.quantity > 0 ? '' : ' empty-stock'}" data-id="${esc(w.id)}">
        <div class="thumb" title="${esc(colorLabel(w.color))}">${bottleSvg(w.color)}</div>
        <div class="main" role="button" tabindex="0" aria-label="Modifier ${esc(w.name)}">
          <h3>${esc(w.name)} ${w.vintage ? `<span class="vintage">${esc(w.vintage)}</span>` : ''}</h3>
          ${sub1 ? `<div class="sub">${sub1}</div>` : ''}
          <div class="tags">${tags}</div>
        </div>
        <div class="qty">
          <button data-act="inc" aria-label="Ajouter une bouteille">+</button>
          <span class="count" aria-label="Quantité">${esc(w.quantity || 0)}</span>
          <button data-act="dec" aria-label="Retirer une bouteille" ${w.quantity > 0 ? '' : 'disabled'}>−</button>
        </div>
      </li>`;
    })
    .join('');

  if (!items.length) {
    els.empty.hidden = false;
    els.empty.textContent = wines.length
      ? 'Aucun vin ne correspond à la recherche.'
      : 'Votre cave est vide. Touchez ＋ pour ajouter une première bouteille.';
  } else {
    els.empty.hidden = true;
  }

  const inStock = wines.filter((w) => w.quantity > 0);
  const bottles = inStock.reduce((s, w) => s + w.quantity, 0);
  $('#stat-bottles').textContent = bottles;
  $('#stat-refs').textContent = inStock.length;
  $('#stat-ready').textContent = inStock.filter((w) => drinkStatus(w) === 'ready').reduce((s, w) => s + w.quantity, 0);
  $('#stat-value').textContent = euro(inStock.reduce((s, w) => s + (w.price || 0) * w.quantity, 0));
}

function update() {
  saveWines();
  refreshChoices();
  render();
}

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
const TEXT_FIELDS = ['name', 'producer', 'appellation', 'region', 'color', 'location', 'notes'];

function openForm(w) {
  const f = els.form;
  f.reset();
  $('#form-error').hidden = true;
  $('#form-title').textContent = w ? 'Modifier le vin' : 'Ajouter un vin';
  $('#delete-btn').hidden = !w;
  f.elements.id.value = w ? w.id : '';
  f.elements.color.value = 'rouge';
  if (w) {
    for (const k of [...TEXT_FIELDS, ...NUM_FIELDS]) if (w[k] != null) f.elements[k].value = w[k];
  }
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
  update();
  toast(id ? 'Vin modifié' : 'Vin ajouté');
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

/* ---------- Liste ---------- */

$('#add-btn').addEventListener('click', () => openForm(null));

els.list.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  const w = wines.find((x) => x.id === card.dataset.id);
  if (!w) return;
  const act = e.target.closest('button')?.dataset.act;
  if (act === 'inc') {
    w.quantity = (w.quantity || 0) + 1;
    w.updatedAt = new Date().toISOString();
    update();
  } else if (act === 'dec' && w.quantity > 0) {
    const undo = snapshot();
    w.quantity -= 1;
    w.updatedAt = new Date().toISOString();
    update();
    toast(w.quantity === 0 ? `Dernière bouteille de « ${w.name} » retirée` : 'Une bouteille retirée', undo);
  } else if (e.target.closest('.main, .thumb')) {
    openForm(w);
  }
});

els.list.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('main')) {
    e.preventDefault();
    e.target.click();
  }
});

for (const el of [els.search, els.color, els.region, els.status, els.sort, els.showEmpty]) {
  el.addEventListener('input', render);
}

/* ---------- Thème clair / sombre ---------- */

const THEME_KEY = 'cave-a-vin:theme';
const themeBtn = $('#theme-btn');
function applyTheme(t) {
  if (t === 'light') document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  themeBtn.textContent = t === 'light' ? 'Passer en mode sombre' : 'Passer en mode clair';
  document.querySelector('meta[name=theme-color]').content = t === 'light' ? '#FAF7F2' : '#1A1716';
}
let theme = 'dark';
try { theme = localStorage.getItem(THEME_KEY) || 'dark'; } catch {}
applyTheme(theme);
themeBtn.addEventListener('click', () => {
  theme = theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
  applyTheme(theme);
  menu.hidden = true;
  menuBtn.setAttribute('aria-expanded', 'false');
});

/* ---------- Menu : export / import ---------- */

const menuBtn = $('#menu-btn');
const menu = $('#menu');
menuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  menu.hidden = !menu.hidden;
  menuBtn.setAttribute('aria-expanded', String(!menu.hidden));
});
document.addEventListener('click', (e) => {
  if (!menu.hidden && !menu.contains(e.target)) {
    menu.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  }
});

$('#export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), wines }, null, 2)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `cave-a-vin-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  menu.hidden = true;
});

$('#import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  menu.hidden = true;
  if (!file) return;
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

/* ---------- Démarrage ---------- */

refreshChoices();
render();

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(console.error));
}
