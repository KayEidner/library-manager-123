// Library management: overview, many entries at once, genres, suggestions, trash.
import { $, byName, call, categoryName, conditionName, el, errorText, place, startLanguages, statusName, t } from './common.js';
import { GENRES, VAGUE } from './genres.js';
import { suggestions } from './suggest.js';
import { daysLent, loanControls } from './loans.js';
import { ranges, seriesOverview } from './series.js';

const PAGE = 50, CHUNK = 50, TABS = ['overview', 'entries', 'genres', 'suggest', 'volumes', 'loans', 'trash'];
const FILTERS = ['q', 'category', 'missing', 'genre', 'room', 'location', 'series', 'status'];
const ICONS = { Buch: '📚', Spiel: '🎮', Film: '🎬', Volkskunst: '🏺', Sonstiges: '📦' };
const TODO = { genre: '🏷️', place: '📍', author: '✍️', language: '🌐', photo: '🖼️' };
let facets, seen, tab = '', items = [], total = 0, turn = 0, chosen = new Set(), working = false, messageTimer, timer;

function say(text, { bad = false, button, action } = {}) {
  clearTimeout(messageTimer);
  $('message').replaceChildren(text, ...(button ? [el('button', { type: 'button', textContent: button, onclick: () => { $('message').hidden = true; action(); } })] : []));
  $('message').className = bad ? 'bad' : '';
  $('message').hidden = false;
  messageTimer = setTimeout(() => { $('message').hidden = true; }, bad || button ? 15_000 : 4_000);
}
const fail = e => { console.error(e); say(errorText(e), { bad: true }); };
/** One change at a time. */
async function run(work) {
  if (working) return;
  working = true;
  document.body.classList.add('working');
  try { await work(); } catch (e) { fail(e); } finally { working = false; document.body.classList.remove('working'); }
}
const button = (textContent, onclick, className = '') => el('button', { type: 'button', textContent, onclick, className });
const option = (value, textContent = value) => el('option', { value, textContent });
const label = key => t(key).replace(/\s*[:：]\s*$/, '');

// The address decides what is shown, so back and reload work: #entries?missing=genre
const go = (name, filters = {}) => { location.hash = `${name}?${new URLSearchParams(filters)}`; };
async function refresh() { [facets, seen] = await Promise.all([call('GET', 'facets'), call('GET', 'overview')]); }

function route() {
  if (!facets) return;
  const [name, query] = location.hash.slice(1).split('?');
  tab = TABS.includes(name) ? name : 'overview';
  $('tabs').replaceChildren(...TABS.map(n => { const b = button(t(`m_tab_${n}`), () => go(n)); b.ariaPressed = String(n === tab); return b; }));
  for (const n of TABS) $(n).hidden = n !== tab;
  if (tab === 'overview') renderOverview();
  if (tab === 'entries') { fillFilters(new URLSearchParams(query)); chosen.clear(); search(); }
  if (tab === 'genres') renderGenres();
  if (tab === 'volumes') loadSeries();
  if (tab === 'loans') loadLoans();
  if (tab === 'trash') loadTrash();
}

// ---- Overview ----
function renderOverview() {
  const tile = (icon, n, text, open) => { const b = button('', open, 'tile'); b.append(el('strong', { textContent: `${icon} ${n}` }), el('span', { textContent: text })); return b; };
  const sum = key => seen.categories.reduce((n, c) => n + c[key], 0);
  const todo = Object.keys(TODO).filter(sum).map(key => tile(TODO[key], sum(key), t(`m_missing_${key}`), () => go('entries', { missing: key })));
  $('todo').replaceChildren(...(todo.length ? todo : [el('p', { textContent: t('m_all_done') })]));
  $('stock').replaceChildren(...seen.categories.map(c => tile(ICONS[c.category], c.n, categoryName(c.category), () => go('entries', { category: c.category }))));
  const bars = (box, list) => {
    const most = Math.max(1, ...list.map(x => x.n));
    box.replaceChildren(...list.map(x => { const b = button('', x.open, 'bar-row'); b.style.setProperty('--part', `${100 * x.n / most}%`); b.append(el('span', { textContent: x.name }), el('span', { textContent: x.n })); return b; }));
  };
  bars($('genreBars'), facets.genre.filter(g => g.value).sort((a, b) => b.n - a.n).map(g => ({ name: g.value, n: g.n, open: () => go('entries', { genre: g.value }) })));
  const places = new Map();
  for (const p of facets.places) if (p.room || p.location) {
    const name = [p.room, p.location].filter(Boolean).join(' › ');
    places.set(name, { name, n: (places.get(name)?.n ?? 0) + p.n, open: () => go('entries', { ...(p.room && { room: p.room }), ...(p.location && { location: p.location }) }) });
  }
  bars($('placeBars'), [...places.values()].sort((a, b) => byName(a.name, b.name)));
  $('bulkCard').hidden = !seen.bulk.length;
  $('bulkList').replaceChildren(...seen.bulk.map(b => el('div', { className: 'line' }, el('div', {}, el('div', { textContent: b.label }), el('div', { className: 'sub', textContent: `${new Date(b.createdAt).toLocaleString(document.documentElement.lang, { dateStyle: 'short', timeStyle: 'short' })} · ${t('m_entries', b.n)}` })),
    b.undoable > 0 && button(t('undo'), () => undo(b.id, b.undoable)))));
}

// ---- Entries ----
function fillFilters(p) {
  const fill = (id, all, list) => {
    const value = p.get(id) ?? '';
    $(id).replaceChildren(option('', t(all)), ...list);
    if (value && ![...$(id).options].some(o => o.value === value)) $(id).append(option(value));
    $(id).value = value;
  };
  const named = (list, name = v => v) => list.filter(o => o.value).map(o => option(o.value, `${name(o.value)} (${o.n})`));
  const placeNames = (field, where) => {
    const n = new Map();
    for (const x of facets.places) if (x[field] && where(x)) n.set(x[field], (n.get(x[field]) ?? 0) + x.n);
    return [...n].sort(([a], [b]) => byName(a, b)).map(([v, k]) => option(v, `${v} (${k})`));
  };
  $('q').value = p.get('q') ?? '';
  fill('category', 'm_all_categories', named(facets.category, categoryName));
  fill('missing', 'm_nothing_missing', Object.keys(TODO).map(k => option(k, `${TODO[k]} ${t(`m_missing_${k}`)}`)));
  fill('genre', 'all_genres', named(facets.genre));
  fill('room', 'all_rooms', placeNames('room', () => true));
  fill('location', 'all_shelves', placeNames('location', x => !p.get('room') || x.room === p.get('room')));
  fill('series', 'all_series', named(facets.series));
  fill('status', 'all_statuses', named(facets.status, statusName));
  $('reset').hidden = !FILTERS.some(id => $(id).value);
}
const filters = () => Object.fromEntries(FILTERS.map(id => [id, $(id).value.trim()]).filter(([, v]) => v));

async function search(more = false) {
  const mine = ++turn;
  try {
    const res = await call('GET', `items?${new URLSearchParams({ ...filters(), sort: 'title', limit: PAGE, offset: more ? items.length : 0 })}`);
    if (mine !== turn) return;
    items = more ? [...items, ...res.items] : res.items;
    total = res.total;
  } catch (e) { if (mine === turn) fail(e); return; }
  renderRows();
}

const entryText = i => el('div', { className: 'row-text' }, el('div', { className: 'item-title', textContent: i.title }), i.author && el('div', { className: 'item-author', textContent: i.author }));
function renderRows() {
  $('rows').replaceChildren(...items.map(i => {
    const box = el('input', { type: 'checkbox', checked: chosen.has(i.id), onchange: () => { if (box.checked) chosen.add(i.id); else chosen.delete(i.id); renderChosen(); } });
    return el('div', { className: 'm-row' }, el('label', { className: 'check' }, box, i.photo ? el('img', { className: 'thumb', src: i.photo, alt: '', loading: 'lazy' }) : el('span', { className: 'thumb', textContent: ICONS[i.category] }), entryText(i)),
      el('div', { className: 'm-cells' }, el('span', { textContent: `🏷️ ${i.genre || '–'}` }), el('span', { textContent: `📍 ${place(i) || '–'}` }), i.series && el('span', { textContent: `📑 ${[i.series, i.volume].filter(Boolean).join(' ')}` }), i.tags && el('span', { textContent: `# ${i.tags}` }), i.status !== 'Vorhanden' && el('span', { textContent: statusName(i.status) })),
      el('a', { href: `/?view=scanner&edit=${encodeURIComponent(i.id)}`, textContent: '✏️', ariaLabel: t('btn_edit_from_view'), className: 'm-edit' }));
  }));
  $('count').textContent = total ? t('results', total) : t('nothing');
  $('more').hidden = items.length >= total;
  renderChosen();
}
function renderChosen() {
  $('bulkBar').hidden = !chosen.size;
  $('chosen').textContent = t('m_chosen', chosen.size);
  $('chooseAll').textContent = t('m_choose_all', total);
  $('chooseAll').hidden = chosen.size >= total;
  $('pageAll').checked = items.length > 0 && items.every(i => chosen.has(i.id));
}

// What can be changed for many entries: how the value is asked for, and what is sent.
const list = (id, values) => [el('input', { type: 'text', id: 'val', autocomplete: 'off', required: true }), el('datalist', { id }, values.map(v => option(v)))];
const select = pairs => [el('select', { id: 'val' }, pairs.map(([v, n]) => option(v, n)))];
const usedGenres = () => facets.genre.map(g => g.value).filter(Boolean);
const allGenres = category => [...new Set([...(category ? GENRES[category] ?? [] : Object.values(GENRES).flat()), ...usedGenres()])].sort(byName);
const words = v => v.split(/[,;]/).map(x => x.trim()).filter(Boolean);
const WHAT = {
  genre_add: { ask: () => list('vals', allGenres($('category').value)), change: v => ({ add: { genre: words(v) } }) },
  genre_set: { ask: () => list('vals', allGenres($('category').value)), change: v => ({ set: { genre: v } }) },
  genre_remove: { ask: () => select(usedGenres().map(g => [g, g])), change: v => ({ remove: { genre: [v] } }) },
  tags_add: { ask: () => list('vals', []), change: v => ({ add: { tags: words(v) } }) },
  tags_remove: { ask: () => list('vals', []), change: v => ({ remove: { tags: words(v) } }) },
  place: { ask: () => ['room', 'location', 'shelf'].map((f, n) => el('input', { type: 'text', id: `val_${f}`, placeholder: label(`label_${f}`), autocomplete: 'off', onchange: n ? splitShelf : null })) },
  series: { ask: () => list('vals', facets.series.map(s => s.value).filter(Boolean)), change: v => ({ set: { series: v } }) },
  status: { ask: () => select(['Vorhanden', 'Wunschliste', 'Aussortiert'].map(s => [s, statusName(s)])), change: v => ({ set: { status: v } }) },
  language: { ask: () => select(['de', 'en', 'fr', 'es', 'it', 'ja', 'zh'].map(l => [l, new Intl.DisplayNames(document.documentElement.lang, { type: 'language' }).of(l)])), change: v => ({ set: { language: v } }) },
  condition: { ask: () => select(['Sehr gut / Wie neu', 'Gut', 'Altersbedingter Zustand', 'Beschädigt / Unvollständig'].map(c => [c, conditionName(c)])), change: v => ({ set: { condition: v } }) },
  format: { ask: () => list('vals', ['Hardcover', 'Softcover', 'DVD', 'Blu-ray', '4K Ultra HD', 'Game Card', 'Disc']), change: v => ({ set: { format: v } }) },
};
/** "R14F03" is shelf R14, compartment R14F03. */
function splitShelf(e) {
  const code = e.target.value.trim().toUpperCase(), shelf = /^(R\d+)(F\d+)?$/.exec(code);
  if (!shelf) return;
  if (shelf[2]) { $('val_location').value = shelf[1]; $('val_shelf').value = code; }
  else if (e.target.id === 'val_location') e.target.value = code;
}
function askValue() {
  $('value').replaceChildren(...WHAT[$('what').value].ask());
  if ($('vals')) $('val').setAttribute('list', 'vals');
}
$('what').onchange = askValue;

$('bulkBar').onsubmit = e => {
  e.preventDefault();
  run(async () => {
    const what = $('what').value, ids = [...chosen];
    let change, shown;
    if (what === 'place') {
      const [room, shelfCode, compartment] = ['room', 'location', 'shelf'].map(f => $(`val_${f}`).value.trim());
      shown = [room, shelfCode, compartment].filter(Boolean).join(' › ') || t('no_place');
      change = { set: { room, location: shelfCode, shelf: compartment } };
      const text = `${t('m_do_place')}: ${shown}`;
      // A shelf that has no room yet gets this one, as when recording.
      return preview(text, ids, change, async () => { if (room && shelfCode) await call('PUT', 'places', { code: shelfCode, room, onlyNew: true }); });
    }
    const value = $('val').value.trim();
    if (!value) return;
    shown = $('val').tagName === 'SELECT' ? $('val').selectedOptions[0].textContent : value;
    change = WHAT[what].change(value);
    preview(`${t(`m_do_${what}`)}: ${shown}`, ids, change);
  });
};

/** Shows what is going to happen before anything is changed. */
function preview(text, ids, change, first) {
  const before = items.filter(i => ids.includes(i.id)).slice(0, 6);
  const fields = [...new Set(Object.values(change).flatMap(Object.keys))];
  const old = i => (fields.includes('location') ? place(i) : fields.map(f => i[f]).join(' ')) || '–';
  $('previewTitle').textContent = t('m_preview_title', ids.length);
  $('previewRows').replaceChildren(el('p', {}, el('strong', { textContent: text })), ...before.map(i => el('div', { className: 'line' }, el('span', { textContent: i.title }), el('span', { className: 'sub', textContent: t('m_until_now', old(i)) }))),
    ids.length > before.length && el('p', { className: 'sub', textContent: t('m_and_more', ids.length - before.length) }));
  $('previewNo').onclick = () => $('preview').close();
  $('previewYes').onclick = () => { $('preview').close(); run(async () => { await first?.(); await apply(text, [{ ids, change }]); }); };
  $('preview').showModal();
}

/** Sends the changes in small parts. All parts share one id, so one tap takes everything back. */
async function apply(text, parts) {
  const batch = crypto.randomUUID(), all = parts.reduce((n, p) => n + p.ids.length, 0);
  let sent = 0, changed = 0;
  try {
    for (const { ids, change } of parts) for (let i = 0; i < ids.length; i += CHUNK) {
      const some = ids.slice(i, i + CHUNK);
      changed += (await call('POST', 'bulk', { batch, label: text.slice(0, 300), ids: some, change })).changed;
      sent += some.length;
      if (all > CHUNK) say(t('m_working', sent, all));
    }
  } catch (e) {
    await reload();
    console.error(e);
    return say(`${t('m_stopped', changed, all)} ${errorText(e)}`, { bad: true, ...(changed && { button: t('undo'), action: () => undo(batch, changed) }) });
  }
  chosen.clear();
  await reload();
  say(t('m_changed', changed), changed ? { button: t('undo'), action: () => undo(batch, changed) } : {});
}
function undo(batch, n) {
  return run(async () => {
    let undone = 0;
    for (;;) {
      const res = await call('POST', 'undo', { batch });
      undone += res.undone;
      if (!res.left || !res.undone) break;
      say(t('m_working', undone, n));
    }
    await reload();
    say(t('m_undone', undone));
  });
}
async function reload() { await refresh(); route(); }

$('pageAll').onchange = () => { for (const i of items) if ($('pageAll').checked) chosen.add(i.id); else chosen.delete(i.id); renderRows(); };
$('chooseAll').onclick = () => run(async () => { chosen = new Set((await call('GET', `items?${new URLSearchParams({ ...filters(), ids: 1 })}`)).ids); renderRows(); });
$('chooseNone').onclick = () => { chosen.clear(); renderRows(); };
$('more').onclick = () => search(true);
$('reset').onclick = () => go('entries');
$('q').oninput = () => { clearTimeout(timer); timer = setTimeout(() => { chosen.clear(); history.replaceState(null, '', `#entries?${new URLSearchParams(filters())}`); $('reset').hidden = false; search(); }, 300); };
for (const id of FILTERS.slice(1)) $(id).onchange = () => { if (id === 'room') $('location').value = ''; go('entries', filters()); };

// ---- Genres ----
function renderGenres() {
  const groups = Map.groupBy(seen.genres, g => g.category);
  $('genreRows').replaceChildren(...[...groups].map(([category, genres]) => el('div', { className: 'card' }, el('h2', { textContent: `${ICONS[category]} ${categoryName(category)}` }),
    genres.sort((a, b) => byName(a.genre, b.genre)).map(g => el('div', { className: 'line' },
      el('a', { href: `#entries?${new URLSearchParams({ category, genre: g.genre })}`, textContent: `${g.genre} (${g.n})` }),
      el('span', {}, button('✏️', () => renameGenre(category, g.genre, genres)), button('🗑️', () => changeGenre(category, g.genre, ''))))))));
  if (!groups.size) $('genreRows').replaceChildren(el('p', { textContent: t('nothing') }));
}
function renameGenre(category, genre, genres) {
  const name = prompt(t('m_rename', genre), genre)?.replace(/[,;]/g, ' ').trim();
  if (!name || name === genre) return;
  // An existing genre keeps its spelling; both become one.
  changeGenre(category, genre, genres.find(g => g.genre !== genre && g.genre.toLowerCase() === name.toLowerCase())?.genre ?? name, genres.some(g => g.genre !== genre && g.genre.toLowerCase() === name.toLowerCase()));
}
const changeGenre = (category, genre, to, merge) => run(async () => {
  const { ids } = await call('GET', `items?${new URLSearchParams({ category, genre, ids: 1 })}`);
  if (!confirm(to ? t(merge ? 'm_merge_confirm' : 'm_rename_confirm', genre, to, ids.length) : t('m_remove_confirm', genre, ids.length))) return;
  await apply(to ? `${genre} → ${to}` : `${t('m_do_genre_remove')}: ${genre}`, [{ ids, change: { remove: { genre: [genre] }, ...(to && { add: { genre: [to] } }) } }]);
});

// ---- Suggestions ----
const catalogue = new Map(); // what the libraries said, by id; asked only once per visit
$('find').onclick = () => run(async () => {
  $('find').disabled = true;
  $('takeBar').hidden = true;
  $('groups').replaceChildren();
  try {
    const open = new Map();
    for (const p of [{ missing: 'genre' }, ...($('vague').checked ? VAGUE.map(genre => ({ genre })) : [])]) for (let offset = 0; ; offset += 200) {
      const res = await call('GET', `items?${new URLSearchParams({ ...p, category: 'Buch', sort: 'title', limit: 200, offset })}`);
      // "Sachbuch, Reise" is precise enough.
      for (const i of res.items) if (!i.genre || VAGUE.includes(i.genre)) open.set(i.id, i);
      if (!res.items.length || offset + 200 >= res.total) break;
    }
    const books = [...open.values()], ask = books.filter(i => !catalogue.has(i.id) && /^(97[89])?\d{9}[\dXx]$/.test(i.externalCode.replace(/[\s-]/g, '')));
    let next = 0, done = 0, failed = 0;
    Object.assign($('progress'), { max: ask.length || 1, value: 0, hidden: !ask.length });
    // Three at a time, out of courtesy to the libraries.
    await Promise.all([1, 2, 3].map(async () => {
      while (next < ask.length) {
        const i = ask[next++];
        try { catalogue.set(i.id, (await call('GET', `lookup?code=${encodeURIComponent(i.externalCode)}`)).fields.genre ?? ''); }
        catch (e) { if (e.status === 401) throw e; failed++; }
        $('progress').value = ++done;
        $('find').textContent = t('m_working', done, ask.length);
      }
    }));
    showSuggestions(books, suggestions(books, catalogue, seen.similar, VAGUE));
    if (failed) say(t('m_not_reached', failed), { bad: true });
  } finally { $('find').disabled = false; $('find').textContent = t('m_find'); $('progress').hidden = true; }
});

function showSuggestions(books, found) {
  const choices = allGenres('Buch'), rows = [];
  const groups = Map.groupBy(books, i => found.get(i.id).genre);
  const count = () => {
    const n = rows.filter(r => r.box.checked && r.pick.value).length;
    $('takeBar').hidden = !n;
    $('take').textContent = t('m_take', n);
  };
  $('groups').replaceChildren(...[...groups].sort(([a], [b]) => !a - !b || byName(a, b)).map(([genre, list]) => {
    const own = [];
    const all = el('input', { type: 'checkbox', checked: Boolean(genre), onchange: () => { for (const r of own) r.box.checked = all.checked; count(); } });
    return el('div', { className: 'card' }, el('label', { className: 'check group-head' }, all, el('strong', { textContent: `${genre || t('m_no_suggestion')} (${list.length})` })),
      list.map(i => {
        const why = found.get(i.id).why;
        const box = el('input', { type: 'checkbox', checked: Boolean(genre), onchange: count });
        const pick = el('select', { ariaLabel: label('label_genre'), onchange: () => { box.checked = Boolean(pick.value); count(); } }, option('', '–'), [...new Set([...choices, genre])].filter(Boolean).map(g => option(g)));
        pick.value = genre;
        const row = { id: i.id, box, pick };
        own.push(row); rows.push(row);
        return el('div', { className: 's-row' }, el('label', { className: 'check' }, box, entryText(i)), el('div', {}, pick, why && el('small', { className: 'sub', textContent: t(`m_why_${why}`) })));
      }));
  }));
  if (!books.length) $('groups').replaceChildren(el('p', { textContent: t('m_all_done') }));
  count();
  $('take').onclick = () => run(async () => {
    const byGenre = Map.groupBy(rows.filter(r => r.box.checked && r.pick.value), r => r.pick.value);
    await apply(t('m_tab_suggest'), [...byGenre].map(([genre, list]) => ({ ids: list.map(r => r.id), change: { set: { genre } } })));
    $('groups').replaceChildren();
    $('takeBar').hidden = true;
    scrollTo(0, 0);
  });
}

// ---- Series ----
let inSeries = [];
async function loadSeries() {
  try { inSeries = (await call('GET', 'series')).items; } catch (e) { return fail(e); }
  renderSeries();
}
function renderSeries() {
  const all = seriesOverview(inSeries).filter(s => !$('onlyGaps').checked || s.missing.length).sort((a, b) => byName(a.name, b.name));
  const edit = (i, text, className = '') => el('a', { href: `/?view=scanner&edit=${encodeURIComponent(i.id)}`, textContent: text, title: i.title, className });
  $('seriesRows').replaceChildren(...(all.length ? all.map(s => {
    const own = s.volumes.filter(v => v.owned.length), loose = s.items.filter(i => !s.volumes.some(v => v.owned.includes(i) || v.wished.includes(i)));
    const cells = [...s.volumes.map(v => ({ n: v.n, node: v.owned.length ? edit(v.owned[0], `${v.n}${v.owned.length > 1 ? ` ×${v.owned.length}` : ''}`) : edit(v.wished[0], `♡ ${v.n}`, 'wished') })),
      ...s.missing.map(n => ({ n, node: button(`${n}?`, () => wish(s, n), 'gap') }))].sort((a, b) => a.n - b.n);
    // Bought meanwhile: the wish can go.
    const fulfilled = s.volumes.filter(v => v.owned.length && v.wished.length);
    return el('div', { className: 'card' }, el('h2', { textContent: `${ICONS[s.category]} ${s.name}` }),
      el('div', { className: 'sub', textContent: [own.length && t('se_have', ranges(own.map(v => v.n))), s.missing.length ? t('se_missing', ranges(s.missing)) : own.length > 1 && s.category !== 'Volkskunst' && t('se_no_gaps')].filter(Boolean).join(' · ') }),
      cells.length > 0 && el('div', { className: 'volumes' }, cells.map(c => c.node)),
      fulfilled.map(v => el('div', { className: 'line' }, el('span', { textContent: t('se_fulfilled', v.n) }), button('🗑️', () => run(async () => { for (const i of v.wished) await call('DELETE', `items/${i.id}?version=${i.version}`); await loadSeries(); })))),
      loose.map(i => el('div', { className: 'line' }, edit(i, i.title), el('span', { className: 'sub', textContent: i.volume || t('se_no_volume') }))));
  }) : [el('p', { textContent: t('nothing') })]));
}
$('onlyGaps').onchange = renderSeries;
const wish = (s, n) => run(async () => {
  if (!confirm(t('se_wish', n, s.name))) return;
  const like = s.items[0];
  await call('POST', 'items', { id: crypto.randomUUID(), title: `${s.name}. ${n}`, series: s.name, volume: String(n), category: s.category, author: like.author, genre: like.genre, language: like.language, condition: '', status: 'Wunschliste' });
  await refresh();
  await loadSeries();
});

// ---- Lending ----
async function loadLoans() {
  let lent;
  try { lent = (await call('GET', `items?${new URLSearchParams({ status: 'Verliehen', sort: 'title', limit: 200 })}`)).items; } catch (e) { return fail(e); }
  // The longest first.
  lent.sort((a, b) => (daysLent(b) ?? Infinity) - (daysLent(a) ?? Infinity));
  $('loanRows').replaceChildren(...(lent.length ? lent.map(i => {
    const days = daysLent(i);
    return el('div', { className: 'card' }, entryText(i), el('div', { className: days > 60 ? 'late' : 'sub', textContent: `${i.loanedTo || '?'}${days === null ? '' : ` · ${t('loan_days', days)}`}` }),
      loanControls(i, async () => { await refresh().catch(fail); await loadLoans(); say(t('loan_is_back', i.title)); }, fail));
  }) : [el('p', { textContent: t('loan_none') })]));
}

// ---- Trash ----
let trashed = [];
async function loadTrash(more = false) {
  try {
    const res = await call('GET', `items?${new URLSearchParams({ trash: 1, sort: 'updated', limit: PAGE, offset: more ? trashed.length : 0 })}`);
    trashed = more ? [...trashed, ...res.items] : res.items;
    $('trashMore').hidden = trashed.length >= res.total;
  } catch (e) { return fail(e); }
  $('trashRows').replaceChildren(...(trashed.length ? trashed.map(i => el('div', { className: 'm-row' }, entryText(i), el('span', { className: 'sub', textContent: new Date(i.deletedAt).toLocaleDateString(document.documentElement.lang) }),
    button(t('m_restore'), () => run(async () => { await call('POST', `items/${encodeURIComponent(i.id)}/restore`); await refresh(); await loadTrash(); say(t('m_restored', i.title)); })))) : [el('p', { textContent: t('m_trash_empty') })]));
}
$('trashMore').onclick = () => loadTrash(true);

// ---- Start ----
addEventListener('hashchange', route);
// Back from editing an entry: show the new state.
addEventListener('pageshow', e => { if (e.persisted) reload().catch(fail); });
await startLanguages(() => {
  $('q').placeholder = t('phone_placeholder');
  $('what').replaceChildren(...Object.keys(WHAT).map(k => option(k, t(`m_do_${k}`))));
});
try { await refresh(); askValue(); route(); } catch (e) { fail(e); }
