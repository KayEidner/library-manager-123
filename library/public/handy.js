import { startExports } from './backup.js';
import { loanControls } from './loans.js';
import { $, byName, call, canComplete, compartment, categoryName, completedLabel, details, el, errorText, loanText, optionName, place, startLanguages, startMenu, statusName, t } from './common.js';

const PAGE = 40, NOWHERE = '|none';
let category = '', favourites = false, items = [], total = 0, turn = 0, timer, listScroll = 0, opened = 0, facets, failed = '';

let messageTimer;
function say(text, { bad = false } = {}) {
  clearTimeout(messageTimer);
  $('message').textContent = text;
  $('message').className = bad ? 'bad' : '';
  $('message').hidden = false;
  messageTimer = setTimeout(() => { $('message').hidden = true; }, bad ? 10_000 : 4_000);
}
startExports(say, e => { console.error(e); say(errorText(e), { bad: true }); });
startMenu();

// Sorting: remembered on this device.
const USUAL = { title: 'asc', author: 'asc', place: 'asc', series: 'asc', year: 'desc', rating: 'desc', newest: 'desc' };
let reversed = localStorage.getItem('sortReversed') === 'yes';
if (USUAL[localStorage.getItem('sort')]) $('sort').value = localStorage.getItem('sort');
const direction = () => ((USUAL[$('sort').value] === 'asc') !== reversed ? 'asc' : 'desc');
function renderDirection() {
  const up = direction() === 'asc';
  $('dir').textContent = up ? '↑' : '↓';
  $('dir').title = $('dir').ariaLabel = t(up ? 'ascending' : 'descending');
  $('sort').ariaLabel = t('sort_by');
}
function sortChanged() {
  localStorage.setItem('sort', $('sort').value);
  localStorage.setItem('sortReversed', reversed ? 'yes' : 'no');
  renderDirection();
  search();
}
$('sort').onchange = () => { reversed = false; sortChanged(); };
$('dir').onclick = () => { reversed = !reversed; sortChanged(); };

async function search(more = false) {
  const mine = ++turn;
  const p = new URLSearchParams({ q: $('q').value, category, genre: $('genre').value, status: $('status').value, sort: $('sort').value, dir: direction(), ...(favourites && { rating: 5 }), completed: $('completed').value, kind: $('kind').value, series: $('series').value, limit: PAGE, offset: more ? items.length : 0 });
  if ($('room').value === NOWHERE) p.set('place', 'none'); else p.set('room', $('room').value);
  for (const id of ['location', 'shelf']) p.set(id, $(id).value);
  try {
    const res = await call('GET', `items?${p}`);
    if (mine !== turn) return;
    items = more ? [...items, ...res.items] : res.items;
    total = res.total; failed = '';
  } catch (e) {
    if (mine !== turn) return;
    if (!more) items = [];
    failed = errorText(e);
  }
  render();
}

function render() {
  $('grid').replaceChildren(...items.map(item => el('a', { className: 'book', href: `#${item.id}` },
    el('div', { className: 'pic' }, item.photo ? el('img', { src: item.photo, alt: '', loading: 'lazy' }) : el('span', { textContent: item.title })),
    el('div', { className: 'info' }, el('div', { className: 'item-title', textContent: item.title }), item.author && el('div', { className: 'item-author', textContent: item.author }),
      el('div', { className: 'item-meta' }, [place(item) || t('no_place'), item.year].filter(Boolean).join(' · ')), canComplete(item.category) && item.completed && el('div', { className: 'item-meta', textContent: `✅ ${completedLabel(item.category)}` }), item.rating && el('div', { className: 'stars', textContent: '★'.repeat(+item.rating) }), item.status === 'Verliehen' && el('span', { className: 'badge', textContent: loanText(item) })))));
  $('count').textContent = failed || (total ? t('results', total) : t(favourites && !facets?.rating.some(r => r.value === '5') ? 'no_favourites' : 'nothing'));
  $('more').hidden = Boolean(failed) || items.length >= total;
  $('reset').hidden = !($('q').value || category || favourites || ['room', 'location', 'shelf', 'genre', 'status', 'kind', 'series', 'completed'].some(id => $(id).value));
}

// The address (#id) decides what is shown, so the phone's back button works.
async function route() {
  const id = location.hash.slice(1), mine = ++opened;
  if (!id) {
    $('detail').hidden = true; $('list').hidden = false;
    scrollTo(0, listScroll);
    return;
  }
  if (!$('list').hidden) listScroll = scrollY;
  $('list').hidden = true; $('detail').hidden = false;
  const back = el('button', { type: 'button', className: 'plain', textContent: t('back'), onclick: () => { location.hash = ''; } });
  const show = item => $('detail').replaceChildren(back, el('div', { className: 'card' },
    el('h2', { textContent: item.title }), el('div', { className: 'item-author', textContent: [item.platform, item.subtitle, item.author].filter(Boolean).join(' | ') }),
    el('p', {}, el('strong', { textContent: `${t('place_label')} ` }), place(item) || t('no_place')),
    el('p', {}, item.status === 'Verliehen' ? el('span', { className: 'badge', textContent: loanText(item) }) : statusName(item.status)),
    starButtons(item, show), completedButton(item, show),
    loanControls(item, saved => { if (location.hash.slice(1) === saved.id) show(saved); items = items.map(i => (i.id === saved.id ? saved : i)); loadFacets(); }, e => { console.error(e); say(errorText(e), { bad: true }); }),
    el('div', { className: 'two' }, el('a', { className: 'button', href: `/?view=scanner&edit=${encodeURIComponent(item.id)}`, textContent: t('btn_edit_from_view') }), el('button', { type: 'button', className: 'danger', textContent: t('btn_delete'), onclick: () => remove(item) })),
    item.photo && el('img', { src: item.photo, alt: '', className: 'big' }), item.photos?.map(src => el('img', { src, alt: '', className: 'big', loading: 'lazy' })),
    details({ ...item, rating: '', completed: '' }).map(([label, value]) => el('div', { className: 'detail-line' }, el('strong', { textContent: `${label}: ` }), value))));
  const known = items.find(i => i.id === id);
  if (known) show(known); else $('detail').replaceChildren(back);
  scrollTo(0, 0);
  try { const fresh = await call('GET', `items/${encodeURIComponent(id)}`); if (mine === opened) show(fresh); }
  catch (e) { if (mine === opened) $('detail').replaceChildren(back, el('p', { textContent: errorText(e) })); }
}

async function remove(item) {
  if (!confirm(`${item.title}\n\n${t('alert_confirm_delete')}`)) return;
  try { await call('DELETE', `items/${item.id}?version=${item.version}`); } catch (e) { return say(errorText(e), { bad: true }); }
  location.hash = '';
  say(t('deleted', item.title));
  loadFacets();
  search();
}

/** Five stars to tap; the same star again removes the rating. */
function starButtons(item, show) {
  return el('div', { className: 'rate' }, [1, 2, 3, 4, 5].map(n => {
    const on = n <= +item.rating;
    const b = el('button', { type: 'button', textContent: on ? '★' : '☆', className: on ? 'on' : '', onclick: e => change(item, { rating: String(n) === item.rating ? '' : String(n) }, show, e.currentTarget.parentElement) });
    b.ariaLabel = `${n} ★`;
    return b;
  }), item.rating === '5' && el('span', { textContent: t('favourite') }));
}
function completedButton(item, show) {
  if (!canComplete(item.category)) return null;
  const done = item.completed === '1';
  const row = el('div', { className: 'rate' });
  row.append(el('button', { type: 'button', className: 'done', textContent: `${done ? '✅' : '⬜'} ${completedLabel(item.category)}`, ariaPressed: String(done), onclick: () => change(item, { completed: done ? '' : '1' }, show, row) }));
  return row;
}

/** Saves a tap on the stars or the tick. */
async function change(item, fields, show, row) {
  for (const b of row.querySelectorAll('button')) b.disabled = true;
  let saved;
  try {
    try { saved = await call('PATCH', `items/${item.id}`, { version: item.version, ...fields }); }
    catch (e) {
      // Changed on another device meanwhile: the tap still applies to the newest state.
      if (e.message !== 'changed_elsewhere' || !e.body.item) throw e;
      saved = await call('PATCH', `items/${item.id}`, { version: e.body.item.version, ...fields });
    }
  } catch (e) { say(errorText(e), { bad: true }); saved = null; }
  if (location.hash.slice(1) === item.id) show(saved ?? item);
  if (!saved) return;
  items = items.map(i => (i.id === saved.id ? saved : i));
  const tick = $('completed').value;
  if ((favourites && saved.rating !== '5') || (tick && (saved.completed || '0') !== tick)) { total -= items.filter(i => i.id === saved.id).length; items = items.filter(i => i.id !== saved.id); }
  loadFacets();
}

function renderFilters() {
  if (!facets) return;
  const option = (value, textContent) => el('option', { value, textContent });
  const fill = (id, all, list) => { const old = $(id).value; $(id).replaceChildren(option('', t(all)), ...list); $(id).value = old; if ($(id).selectedIndex < 0) $(id).value = ''; };
  const named = (list, name = v => v) => list.filter(o => o.value).map(o => option(o.value, `${name(o.value)} (${o.n})`));
  fill('genre', 'all_genres', named(facets.genre));
  for (const [id, all] of [['kind', 'all_kinds'], ['series', 'all_series']]) {
    fill(id, all, named(facets[id], v => optionName(id, v)));
    $(id).hidden = $(id).options.length < 2;
  }
  // "Read", "watched" or "played through", depending on what is listed.
  if (category && !canComplete(category)) $('completed').value = '';
  $('completed').hidden = Boolean(category) && !canComplete(category);
  [t('all'), t('yes'), t('no')].forEach((word, i) => { $('completed').options[i].textContent = `${completedLabel(category)}: ${word}`; });
  fill('status', 'all_statuses', named(facets.status, statusName));
  // Room, then the shelves in it, then the compartments of the chosen shelf.
  const count = (field, where, name = v => v) => {
    const n = new Map();
    for (const p of facets.places) if (p[field] && where(p)) n.set(p[field], (n.get(p[field]) ?? 0) + p.n);
    return [...n].sort(([x], [y]) => byName(x, y)).map(([v, k]) => option(v, `${name(v)} (${k})`));
  };
  fill('room', 'all_rooms', [...count('room', () => true), option(NOWHERE, t('no_place'))]);
  const room = $('room').value;
  fill('location', 'all_shelves', count('location', p => !room || p.room === room));
  const shelf = $('location').value;
  fill('shelf', 'all_compartments', shelf ? count('shelf', p => p.location === shelf && (!room || p.room === room), v => compartment(shelf, v)) : []);
  $('location').hidden = room === NOWHERE;
  $('shelf').hidden = $('shelf').options.length < 2;
  const chip = (value, n) => el('button', { type: 'button', textContent: value ? `${categoryName(value)} (${n})` : t('all'), ariaPressed: String(category === value), onclick: () => { category = value; renderFilters(); search(); } });
  const best = facets.rating.find(r => r.value === '5')?.n ?? 0;
  const star = el('button', { type: 'button', textContent: `⭐ ${t('favourites')} (${best})`, ariaPressed: String(favourites), onclick: () => { favourites = !favourites; renderFilters(); search(); } });
  $('category').replaceChildren(star, chip(''), ...facets.category.map(c => chip(c.value, c.n)));
}

function loadFacets() { call('GET', 'facets').then(f => { facets = f; renderFilters(); render(); }, e => console.error(e)); }

$('q').oninput = () => { clearTimeout(timer); timer = setTimeout(() => search(), 250); };
$('q').onkeydown = e => { if (e.key === 'Enter') { clearTimeout(timer); $('q').blur(); search(); } };
for (const id of ['room', 'location', 'shelf', 'genre', 'status', 'kind', 'series', 'completed']) $(id).onchange = () => { renderFilters(); search(); };
$('more').onclick = () => search(true);
$('reset').onclick = () => { $('q').value = category = ''; favourites = false; for (const id of ['room', 'location', 'shelf', 'genre', 'status', 'kind', 'series', 'completed']) $(id).value = ''; renderFilters(); search(); };
addEventListener('hashchange', route);
// Back from editing: show the new state.
addEventListener('pageshow', e => { if (e.persisted) { loadFacets(); search(); route(); } });

await startLanguages(() => { $('q').placeholder = t('phone_placeholder'); renderFilters(); renderDirection(); render(); });
loadFacets();
search();
route();
