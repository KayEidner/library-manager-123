// Scanner page: look things up (list, one entry) and add or change entries (form).
import { startExports } from './backup.js';
import { $, EXTRA, OPTIONS, byName, call, canComplete, categoryName, completedLabel, details, el, errorText, fieldLabel, loanText, optionName, place, startLanguages, startMenu, startView, statusName, t } from './common.js';

// Field name in the database -> id of its input
const FIELDS = { barcode: 'barcode', category: 'category', externalCode: 'codeField',
  ...Object.fromEntries(['title', 'subtitle', 'author', 'publisher', 'year', 'edition', 'tags', 'genre', 'pages', 'description', 'location', 'shelf', 'room',
    'format', 'status', 'loanedTo', 'loanedDate', 'condition', 'estimatedValue', 'notes', 'completed', ...EXTRA].map(f => [f, f])) };
const CHECKBOXES = ['completed', 'originalBox', 'certificate'];
const DEFAULTS = { status: 'Vorhanden', condition: 'Sehr gut / Wie neu' };
const NO_PHOTO = { kind: 'none', url: '' };
const PAGE = 50, MAX_MORE_PHOTOS = 8;
const FILM_KINDS = ['Film', 'Serie'];
// Suggestions while typing; anything else may be typed too.
const SUGGESTIONS = {
  platform: () => ['Nintendo Switch', 'Nintendo Switch 2', 'Nintendo 3DS', 'Nintendo DS', 'Wii', 'Wii U', 'PlayStation 5', 'PlayStation 4', 'PlayStation 3', 'Xbox Series', 'Xbox One', 'PC', 'Brettspiel'],
  format: c => (c === 'Film' ? ['DVD', 'Blu-ray', '4K Ultra HD'] : c === 'Buch' ? ['Hardcover', 'Softcover'] : c === 'Spiel' ? ['Game Card', 'Game Key Card', 'Disc'] : []),
  ageRating: c => [0, 6, 12, 16, 18].map(n => `${c === 'Film' ? 'FSK' : 'USK'} ${n}`),
  author: c => (c === 'Volkskunst' ? ['Wendt & Kühn', 'Müller Kleinkunst', 'KWO', 'Hubrig', 'Christian Ulbricht', 'Richard Glässer', 'Füchtner', 'VERO', 'Dregeno', 'Günter Reichel', 'Björn Köhler', 'Knuth Neuber', 'Blank', 'Steinbach'] : []),
  lighting: () => ['Kerze 14 mm', 'Kerze 17 mm', 'Teelicht', 'E10 34 V 3 W', 'E10 24 V 3 W', 'LED'],
  series: () => seriesNames,
};

let mode = localStorage.getItem('mode') === 'view' ? 'view' : 'edit';
let current = null;       // the entry being edited; null means a new one
let newId;                // id of the new entry, chosen here so a repeated save cannot create a second one
let initial = {};         // the form as it was when opened
let photo = NO_PHOTO;     // kind: none | web | own, changed: not saved yet
let formTurn = 0, scanTurn = 0, listTurn = 0; // late answers that belong to something older are ignored
let fromView = false;     // the entry was opened for editing from "view"; go back there afterwards
let viewed = null, busy = false, looking = false;
let extras = [];          // further photos: { url, blob (not saved yet), removed }
let shelfRooms = new Map(), roomIsShelfs = false; // the room of each shelf; is the room in the form the shelf's?
let photoTarget = 'main', template = false, seriesNames = [];
let list = [], total = 0, listFilter = null, cropper = null, searchTimer, messageTimer;

// ---- Messages ----
function say(text, { bad = false, button, action } = {}) {
  clearTimeout(messageTimer);
  $('message').replaceChildren(text, ...(button ? [el('button', { type: 'button', textContent: button, onclick: () => { hush(); action(); } })] : []));
  $('message').className = bad ? 'bad' : '';
  $('message').hidden = false;
  if (bad) navigator.vibrate?.([80, 60, 80]);
  messageTimer = setTimeout(hush, bad || button ? 10_000 : 4_000);
}
function hush() { $('message').hidden = true; }
$('message').onclick = hush;
const fail = e => { console.error(e); say(errorText(e), { bad: true }); };

/** Runs one change at a time. */
async function run(work) {
  if (busy) return;
  busy = true;
  try { await work(); } catch (e) { fail(e); } finally { busy = false; }
}

// ---- Form ----
const chips = [...document.querySelectorAll('.lang-chip')];
const ratings = [...document.querySelectorAll('input[name="rating"]')];

function readForm() {
  const f = Object.fromEntries(Object.entries(FIELDS).map(([name, id]) => [name, $(id).value.trim()]));
  f.language = chips.filter(c => c.classList.contains('active')).map(c => c.dataset.val).join(', ');
  for (const id of CHECKBOXES) f[id] = $(id).checked ? '1' : '';
  f.rating = ratings.find(r => r.checked)?.value ?? '';
  if (shelfRoom()) f.room = ''; // known from the shelf
  if (f.status !== 'Verliehen') f.loanedTo = f.loanedDate = '';
  return f;
}

function fillForm(item) {
  fillOptions(item.category);
  roomIsShelfs = false;
  for (const [name, id] of Object.entries(FIELDS)) {
    const value = name === 'barcode' && item.barcode === 'OHNE-ID' ? '' : item[name] ?? '';
    // An unusual value must not be lost because the list does not contain it.
    if ($(id).tagName === 'SELECT' && ![...$(id).options].some(o => o.value === value)) $(id).append(el('option', { value, textContent: value }));
    $(id).value = value;
  }
  for (const id of CHECKBOXES) $(id).checked = item[id] === '1';
  setLanguages(item.language ?? '');
  for (const r of ratings) r.checked = r.value === String(item.rating ?? '');
  $('amazonLink').style.display = 'none';
  updateDynamicFields();
}

function setLanguages(value) {
  const codes = value.split(',').map(c => c.trim()).filter(Boolean);
  for (const c of chips) c.classList.toggle('active', codes.includes(c.dataset.val));
}

function opened(item) {
  ++formTurn;
  current = item;
  newId = crypto.randomUUID();
  initial = readForm();
  fromView = template = false;
  filled = {};
  hideHits();
  setPhoto(item?.photo ? { kind: item.photoSource || 'own', url: item.photo } : NO_PHOTO);
  for (const x of extras) if (x.blob) URL.revokeObjectURL(x.url);
  extras = (item?.photos ?? []).map(url => ({ url }));
  renderExtras();
  updateButtons();
}

function clearForm() {
  const keep = $('keepLocation').checked;
  fillForm({ ...DEFAULTS, category: $('category').value, room: keep ? $('room').value : '', location: keep ? $('location').value : '', shelf: keep ? $('shelf').value : '' });
  opened(null);
}

function editItem(item) {
  setMode('edit');
  fillForm(item);
  opened(item);
  flash('mainFormCard');
}

function changes() {
  const now = readForm();
  return Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== initial[k]));
}
const PRESET = ['category', 'room', 'location', 'shelf', 'status', 'condition'];
function dirty() {
  const changed = Object.keys(changes());
  return Boolean(photo.changed) || extras.some(x => x.blob || x.removed) || (current ? changed.length > 0 : changed.some(f => !PRESET.includes(f)));
}
const mayLeave = () => !dirty() || confirm(t('discard_confirm'));

const ICONS = { Buch: '📚', Spiel: '🎮', Film: '🎬', Volkskunst: '🏺', Sonstiges: '📦' };
const shortName = category => categoryName(category).split(/\s*[/(/（]/)[0];
function renderCategories() {
  $('categoryChips').replaceChildren(...Object.entries(ICONS).map(([c, icon]) => el('button', { type: 'button', textContent: `${icon} ${shortName(c)}`, ariaPressed: String($('category').value === c),
    onclick: () => { hideHits(); $('category').value = c; updateDynamicFields(); } })));
}

function updateButtons() {
  $('formTitle').textContent = t(current ? 'btn_edit_from_view' : 'new_entry');
  $('saveBtn').textContent = t(current ? 'btn_update_entry' : 'btn_save_settings');
  $('saveBtn').classList.toggle('changing', Boolean(current));
  countFilled();
}

const filledIn = id => (CHECKBOXES.includes(id) ? $(id).checked : Boolean($(id).value.trim()));

/** Shows how many fields are filled in a closed section. */
function countFilled() {
  for (const n of document.querySelectorAll('.filled')) {
    const count = n.dataset.count.split(' ').filter(filledIn).length;
    n.textContent = count ? `(${count})` : '';
  }
}

/** Fills the drop-down lists in the chosen language. */
function fillOptions(category) {
  for (const select of document.querySelectorAll('[data-options]')) {
    const field = select.dataset.options, old = select.value;
    const values = Object.keys(OPTIONS[field]).filter(v => field !== 'kind' || FILM_KINDS.includes(v) === (category === 'Film'));
    if (old && !values.includes(old)) values.push(old);
    select.replaceChildren(el('option', { value: '', textContent: '–' }), ...values.map(v => el('option', { value: v, textContent: optionName(field, v) })));
    select.value = old;
  }
}

function suggest(category) {
  for (const [id, values] of Object.entries(SUGGESTIONS)) {
    let box = $(`suggest_${id}`);
    if (!box) { box = el('datalist', { id: `suggest_${id}` }); $(id).after(box); $(id).setAttribute('list', box.id); }
    box.replaceChildren(...values(category).map(value => el('option', { value })));
  }
}

// ---- Room, shelf, compartment ----
const shelfRoom = () => shelfRooms.get($('location').value.trim().toUpperCase());

/** The room follows the shelf. It can be typed only where the shelf's room is not known yet. */
function showRoom() {
  const room = shelfRoom();
  if (room) $('room').value = room; else if (roomIsShelfs) $('room').value = '';
  roomIsShelfs = $('room').readOnly = Boolean(room);
  const shelf = $('location').value.trim();
  $('roomHint').textContent = room ? t('room_from_shelf', shelf) : shelf && $('room').value.trim() ? t('room_for_shelf', shelf) : '';
}

/** "3" or "F03" in shelf R14 becomes R14F03, as on the label. */
function tidyPlace(shelfChanged) {
  const both = /^(R\d+)F\d+$/i.exec($('location').value.trim());
  if (both) { $('shelf').value = both[0].toUpperCase(); $('location').value = both[1].toUpperCase(); }
  if (/^[RK]\d+$/i.test($('location').value.trim())) $('location').value = $('location').value.trim().toUpperCase();
  const location = $('location').value.trim(), part = /^(?:F|FACH)?[\s-]?(\d{1,2})$/i.exec($('shelf').value.trim());
  const full = /^(R\d+)F\d+$/i.exec($('shelf').value.trim());
  if (/^R\d+$/.test(location) && part) $('shelf').value = `${location}F${part[1].padStart(2, '0')}`;
  else if (full && shelfChanged && full[1].toUpperCase() !== location) $('shelf').value = ''; // a compartment of another shelf
  else if (full) { $('shelf').value = full[0].toUpperCase(); $('location').value = full[1].toUpperCase(); }
  showRoom();
}

function usePlaces(res) {
  const was = dirty();
  shelfRooms = new Map(res.places.filter(p => p.room).map(p => [p.code, p.room]));
  $('rooms').replaceChildren(...res.rooms.sort(byName).map(value => el('option', { value })));
  showRoom();
  if (!was) initial = readForm();
}

/** A room typed for a shelf whose room was unknown is remembered for the whole shelf. */
async function saveRoom() {
  const code = $('location').value.trim(), room = $('room').value.trim();
  if (code && room && !shelfRoom()) usePlaces(await call('PUT', 'places', { code, room, onlyNew: true }));
}

const offerNext = () => { $('saveNext').hidden = !($('category').value === 'Volkskunst' && $('series').value.trim()); };

function updateDynamicFields() {
  const category = $('category').value;
  const kind = { Buch: 'book', Spiel: 'game', Film: 'movie', Volkskunst: 'folk' }[category] ?? 'misc';
  const show = (id, on) => { $(id).style.display = on ? 'block' : 'none'; };
  $('t_h3_extended').textContent = t(`h3_ext_${kind}`);
  const media = ['book', 'game', 'movie'].includes(kind);
  // Fields that do not fit the category are hidden, unless they contain something.
  show('apiSearchBlock', media || $('codeField').value);
  show('languageBlock', media || chips.some(c => c.classList.contains('active')));
  fillOptions(category);
  for (const n of document.querySelectorAll('.field')) {
    const id = n.querySelector('input, select').id, { cat, kind: kinds } = n.dataset;
    n.hidden = !(cat.split(' ').includes(category) && (!kinds || kinds.split('|').includes($('kind').value))) && !filledIn(id);
  }
  for (const n of document.querySelectorAll('[data-label]')) n.textContent = fieldLabel(n.dataset.label, category) + (n.tagName === 'LABEL' ? ':' : '');
  $('year').inputMode = kind === 'folk' ? 'text' : 'numeric';
  suggest(category);
  showRoom();
  offerNext();
  renderExtras();
  $('photoWeb').hidden = !media;
  $('titleSearch').hidden = !byTitle();
  $('title').placeholder = t(category === 'Spiel' ? 'placeholder_game' : 'placeholder_title');
  $('codeLabel').textContent = t(kind === 'book' ? 'label_isbn' : 'label_ean');
  $('loanBlock').hidden = $('status').value !== 'Verliehen';
  if ($('status').value === 'Verliehen') $('localDetails').open = true;
  renderCategories();
  countFilled();
}

const flash = id => { $(id).classList.remove('highlight-card'); void $(id).offsetWidth; $(id).classList.add('highlight-card'); };
const focusScan = () => $('quickScan').focus({ preventScroll: true });

const SCREENS = { list: 'listScreen', item: 'viewItemCard', form: 'mainFormCard' };
let screen = '';
function showScreen(name) {
  if (screen !== name) scrollTo(0, 0);
  // The phone's back button leads from an entry to the list.
  if (name === 'item' && history.state?.screen !== 'item') history.pushState({ screen: 'item' }, '');
  screen = name;
  for (const [key, id] of Object.entries(SCREENS)) $(id).hidden = key !== name;
}

function setMode(m) {
  mode = m;
  localStorage.setItem('mode', m);
  for (const [id, name] of [['btnModeView', 'view'], ['btnModeEdit', 'edit']]) {
    $(id).classList.toggle('active', m === name);
    $(id).ariaPressed = String(m === name);
  }
  showScreen(m === 'edit' ? 'form' : 'list');
  $('quickScan').placeholder = t(m === 'view' ? 'placeholder_quickscan_view' : 'placeholder_quickscan');
}

// ---- Saving ----
async function save({ next = false } = {}) {
  tidyPlace();
  let now = readForm();
  if (!now.title && !now.barcode && !now.externalCode) return say(t('alert_fill_fields'), { bad: true });
  await run(async () => {
    $('saveBtn').disabled = $('saveNext').disabled = true;
    try {
      await saveRoom();
      now = readForm();
      let saved;
      try {
        // Only fields changed here are sent, so changes made on another device survive.
        saved = current ? await call('PATCH', `items/${current.id}`, { version: current.version, ...changes() })
          : await call('POST', 'items', { id: newId, ...now, title: now.title || 'Unbenanntes Objekt' });
      } catch (e) {
        if (e.message !== 'changed_elsewhere' || !e.body.item || !current) throw e;
        const fresh = e.body.item;
        const both = Object.keys(changes()).filter(f => fresh[f] !== current[f]).map(f => fieldLabel(f, fresh.category));
        current = fresh;
        return say([t('conflict'), both.length && t('conflict_fields', both.join(', '))].filter(Boolean).join(' '), { bad: true });
      }
      // From here on the entry itself is safe. If the picture fails, saving again only repeats the picture.
      current = saved; initial = now;
      try { saved = await savePhotos(saved); } catch (e) {
        console.error(e);
        updateButtons();
        return say(t('photo_failed'), { bad: true });
      }
      const back = fromView && !next;
      if (next) startNext(saved); else clearForm();
      loadList();
      loadSeries();
      if (back) { setMode('view'); showView(saved); }
      say(t('saved'));
      scrollTo(0, 0);
      focusScan();
    } finally { $('saveBtn').disabled = $('saveNext').disabled = false; }
  });
}

function savePhoto(item) {
  if (!photo.changed) return item;
  const path = kind => `items/${item.id}/${kind}?version=${item.version}`;
  if (photo.kind === 'own') return call('PUT', path('photo'), photo.blob);
  if (photo.kind === 'web') return call('POST', path('cover'), { url: photo.url });
  return item.photo ? call('DELETE', path('photo')) : item;
}

/** Saves the pictures one by one. After a failure, saving again continues where it stopped. */
async function savePhotos(item) {
  current = await savePhoto(item);
  photo = { ...photo, changed: false };
  for (const x of [...extras]) {
    if (x.removed) {
      current = await call('DELETE', `items/${item.id}/photos/${x.url.split('/').pop()}?version=${current.version}`);
      extras = extras.filter(y => y !== x);
    } else if (x.blob) {
      current = await call('PUT', `items/${item.id}/photos?version=${current.version}`, x.blob);
      x.blob = null;
    }
  }
  return current;
}

/** A new entry for the next figure of a series: everything is copied except what belongs to the single figure. */
function startNext(item) {
  setMode('edit');
  const own = ['barcode', 'externalCode', 'title', 'volume', 'model', 'limited', 'damage', 'notes', 'rating', 'loanedTo', 'loanedDate'];
  fillForm({ ...item, ...Object.fromEntries(own.map(f => [f, ''])), status: item.status === 'Verliehen' ? 'Vorhanden' : item.status });
  opened(null);
  template = true;
  scrollTo(0, 0);
  focusScan();
}

function loadSeries() {
  call('GET', 'facets').then(f => { seriesNames = f.series.map(s => s.value).filter(Boolean); suggest($('category').value); }, e => console.error(e));
}

function deleteItem(item) {
  if (!confirm(`${item.title}\n\n${t('alert_confirm_delete')}`)) return;
  run(async () => {
    await call('DELETE', `items/${item.id}?version=${item.version}`);
    if (current?.id === item.id) clearForm();
    if (screen === 'item') setMode('view');
    loadList();
    say(t('deleted', item.title), { button: t('undo'), action: () => run(async () => { await call('POST', `items/${item.id}/restore`); loadList(); }) });
  });
}

// ---- Pictures ----
function setPhoto(p) {
  if (photo.url.startsWith('blob:') && photo.url !== p.url) URL.revokeObjectURL(photo.url);
  photo = p;
  showPhoto();
}
function showPhoto() {
  $('preview').hidden = !photo.url;
  if (photo.url) $('preview').src = photo.url; else $('preview').removeAttribute('src');
  $('previewEmpty').hidden = Boolean(photo.url);
  $('previewButton').disabled = !photo.url;
  $('photoRemove').hidden = !photo.url;
  $('photoInfo').textContent = t(`photo_is_${photo.kind}`) + (photo.changed ? ` – ${t('photo_unsaved')}` : '');
  // A cover that was just found is shown large at the top, with the title.
  const found = photo.kind === 'web' && Boolean(photo.changed);
  document.querySelector('.photo-block').classList.toggle('found', found);
  $('foundTitle').hidden = !found;
  if (found) $('foundTitle').replaceChildren(el('strong', { textContent: $('title').value }), el('div', { className: 'sub', textContent: $('author').value }));
  $('photoInfo').className = photo.changed ? 'unsaved' : '';
}
// Further photos, e.g. of the mark on the underside.
function renderExtras() {
  const shown = extras.filter(x => !x.removed);
  $('moreBlock').hidden = !(['Volkskunst', 'Sonstiges'].includes($('category').value) || extras.length);
  $('moreTake').disabled = $('morePick').disabled = shown.length >= MAX_MORE_PHOTOS;
  $('morePhotos').replaceChildren(...shown.map(x => el('div', { className: 'extra' },
    el('button', { type: 'button', className: 'extra-pic', onclick: () => enlarge(x.url) }, el('img', { src: x.url, alt: '' })),
    el('button', { type: 'button', className: 'extra-remove', textContent: '✕', ariaLabel: t('photo_remove'), onclick: () => {
      if (x.blob) { URL.revokeObjectURL(x.url); extras = extras.filter(y => y !== x); } else x.removed = true;
      renderExtras();
    } }))));
}
for (const [id, input, target] of [['photoTake', 'cameraInput', 'main'], ['photoPick', 'galleryInput', 'main'], ['moreTake', 'cameraInput', 'more'], ['morePick', 'galleryInput', 'more']])
  $(id).onclick = () => { photoTarget = target; $(input).click(); };
$('photoWeb').onclick = () => lookup({ picture: true });
$('photoRemove').onclick = () => setPhoto({ ...NO_PHOTO, changed: Boolean(current?.photo) });
$('preview').onerror = () => { if (photo.kind === 'web' && photo.changed) { setPhoto({ ...NO_PHOTO, changed: Boolean(current?.photo) }); say(t('cover_failed'), { bad: true }); } };
for (const id of ['cameraInput', 'galleryInput']) $(id).onchange = () => { const file = $(id).files[0]; $(id).value = ''; if (file) startCrop(file); };

async function startCrop(file) {
  const url = URL.createObjectURL(file), target = $('cropTarget');
  target.src = url;
  try { await target.decode(); } catch { URL.revokeObjectURL(url); return say(t('not_an_image'), { bad: true }); }
  openOverlay('cropModal');
  cropper?.destroy();
  cropper = new Cropper(target, { viewMode: 2, autoCropArea: 1, responsive: true, checkOrientation: false });
}
$('cropCancel').onclick = () => history.back();
$('cropApply').onclick = async () => {
  if (!cropper) return;
  const mine = formTurn;
  const canvas = cropper.getCroppedCanvas({ maxWidth: 1000, maxHeight: 1000, fillColor: '#fff', imageSmoothingQuality: 'high' });
  const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.82));
  history.back();
  if (!blob) return say(t('not_an_image'), { bad: true });
  if (mine !== formTurn) return;
  const url = URL.createObjectURL(blob);
  // The first photo is always the main one.
  if (photoTarget === 'more' && photo.url) { extras.push({ url, blob }); renderExtras(); } else setPhoto({ kind: 'own', blob, url, changed: true });
};

// Full-screen views close with the phone's back button.
function openOverlay(id) { $(id).style.display = 'flex'; history.pushState({ overlay: id }, ''); }
function closeOverlays() {
  $('lightbox').style.display = $('cropModal').style.display = 'none';
  if (cropper) { cropper.destroy(); cropper = null; URL.revokeObjectURL($('cropTarget').src); $('cropTarget').removeAttribute('src'); }
}
addEventListener('popstate', () => {
  const overlay = ['lightbox', 'cropModal'].some(id => $(id).style.display === 'flex');
  closeOverlays();
  if (!overlay && screen === 'item') setMode('view');
});
const enlarge = src => { $('lightboxImg').src = src; openOverlay('lightbox'); };
$('lightbox').onclick = () => history.back();
$('previewButton').onclick = () => photo.url && enlarge(photo.url);

// ---- Online lookup ----
/** The ISBN is best for books; the title search is for those without one, or whose ISBN is unknown. */
const byTitle = () => isMedia() || ($('category').value === 'Buch' && (!$('codeField').value.trim() || $('codeField').value.trim() === unknownIsbn));
let unknownIsbn = '';
const isMedia = () => ['Film', 'Spiel'].includes($('category').value);
let filled = {};          // what the lookup wrote into the form; it may replace that again, but nothing else

function fillFound(fields, cover) {
  for (const [field, value] of Object.entries(fields)) {
    if (field === 'language') { if (!chips.some(c => c.classList.contains('active'))) setLanguages(value); continue; }
    const input = $(FIELDS[field]), now = input.value.trim();
    if (!now || now === filled[field]) { input.value = value; filled[field] = value.trim(); }
  }
  updateDynamicFields();
  if (cover && (photo.kind === 'none' || (photo.kind === 'web' && photo.changed))) { setPhoto({ kind: 'web', url: cover, changed: true }); scrollTo(0, 0); }
}

/** Runs one online search at a time. stillHere() is false once another entry or another code is open. */
async function online(work) {
  if (looking) return;
  const mine = formTurn, code = $('codeField').value.trim();
  const stillHere = () => mine === formTurn && $('codeField').value.trim() === code && !busy;
  const buttons = ['apiBtn', 'photoWeb', 'titleSearch'];
  looking = true;
  for (const id of buttons) $(id).disabled = true;
  $('apiBtn').textContent = t('lookup_searching');
  $('previewEmpty').textContent = '⏳';
  try { await work(stillHere, code); }
  catch (e) { if (stillHere()) { offerAmazon(code); fail(e); } }
  finally {
    looking = false;
    $('previewEmpty').textContent = '🖼️';
    for (const id of buttons) $(id).disabled = false;
    $('apiBtn').textContent = t('btn_api_search');
  }
}

function lookup({ picture = false, scanned = false } = {}) {
  if (/^97[89]\d{10}$/.test($('codeField').value.replace(/[\s-]/g, ''))) { $('category').value = 'Buch'; updateDynamicFields(); }
  return isMedia() ? mediaSearch() : online(async (stillHere, code) => {
    const res = await call('GET', `lookup?${new URLSearchParams({ code })}`);
    if (!stillHere()) return;
    if (picture) return res.cover ? setPhoto({ kind: 'web', url: res.cover, changed: true }) : say(t('cover_none'), { bad: true });
    if (!res.found) {
      // A scanned barcode that is no book: ask what it is.
      if (scanned && !/^97[89]/.test(code)) return askKind();
      offerAmazon(code);
      unknownIsbn = code;
      updateDynamicFields();
      return say(t($('category').value === 'Buch' ? 'enter_title' : 'lookup_none'), { bad: true });
    }
    fillFound(res.fields, res.cover);
    say(t('lookup_ok', res.sources.join(', ')));
  });
}

function askKind() {
  hush();
  const choose = category => () => { hideHits(); $('category').value = category; updateDynamicFields(); if (isMedia()) mediaSearch(); else { $('title').focus(); } };
  showPanel(t('what_is_it'), [el('div', { className: 'grid-3' }, [['Buch', '📚'], ['Spiel', '🎮'], ['Film', '🎬']].map(([c, icon]) =>
    el('button', { type: 'button', className: 'secondary', textContent: `${icon} ${shortName(c)}`, onclick: choose(c) })))]);
}

/** Books without ISBN, films and games: search by title, Nintendo serial number or barcode, then let the user choose. */
function mediaSearch() {
  hideHits();
  return online(async (stillHere, code) => {
    const category = $('category').value, book = category === 'Buch';
    if (book && !$('title').value.trim()) { say(t('title_required'), { bad: true }); return $('title').focus(); }
    const res = await call('GET', `search?${new URLSearchParams({ category, title: $('title').value.trim(), code, ...(book && { author: $('author').value.trim(), year: $('year').value.trim() }) })}`);
    if (!stillHere()) return;
    const { title, hits } = res;
    if (title && !$('title').value.trim()) { $('title').value = title; filled.title = title; }
    if (!hits.length) {
      say(t(title ? 'media_none' : category === 'Spiel' ? 'enter_title_game' : 'enter_title'), { bad: Boolean(title) });
      return $('title').focus();
    }
    const formNow = formTurn;
    hush();
    showPanel(t(res.total > hits.length ? 'choose_hit_many' : 'choose_hit', hits.length, res.total), hits.map(h => el('button', { type: 'button', className: 'hit', onclick: () => pick(h, formNow) },
      (!book || h.cover) && el('span', { className: 'hit-pic' }, h.cover && el('img', { src: h.cover, alt: '', loading: 'lazy' })),
      el('span', {}, el('strong', { textContent: h.title }), el('small', { textContent: [h.info, h.source].filter(Boolean).join(' · ') })))));
    $('hits').scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
}

const pick = (h, formNow) => online(async stillHere => {
  if (formNow !== formTurn) return;
  const full = h.ref ? await call('GET', `details?ref=${encodeURIComponent(h.ref)}`) : h;
  if (!stillHere()) return;
  hideHits();
  $('title').value = filled.title = ''; // the typed title or serial number gives way to the real title
  // So do the author and year that were typed to find a book.
  if ($('category').value === 'Buch') for (const f of ['author', 'year']) if (full.fields[f]) $(f).value = filled[f] = '';
  fillFound(full.fields, full.cover || h.cover);
  say(t('lookup_ok', full.source));
});

function showPanel(heading, content) {
  $('hits').replaceChildren(el('div', { className: 'hits-head' }, el('strong', { textContent: heading }),
    el('button', { type: 'button', className: 'secondary', textContent: '✕', onclick: hideHits })), ...content);
  $('hits').hidden = false;
}
function hideHits() { $('hits').hidden = true; $('hits').replaceChildren(); }
function offerAmazon(code) {
  if (!code || $('title').value.trim()) return;
  $('amazonLink').href = `https://www.amazon.de/s?k=${encodeURIComponent(code)}`;
  $('amazonLink').style.display = 'block';
}
// ---- Scanning ----
$('scanForm').onsubmit = e => {
  e.preventDefault();
  const value = $('quickScan').value.trim();
  $('quickScan').value = '';
  if (value) onScan(value);
};
// Some scanners send Tab instead of Enter.
$('quickScan').onkeydown = e => { if (e.key === 'Tab' && !e.shiftKey && e.target.value.trim()) { e.preventDefault(); $('scanForm').requestSubmit(); } };
$('keyboard').onclick = () => {
  const on = $('quickScan').inputMode === 'none';
  $('quickScan').inputMode = on ? 'search' : 'none';
  $('keyboard').ariaPressed = String(on);
  $('quickScan').blur(); focusScan();
};

async function onScan(value) {
  if (busy) return say(t('busy'), { bad: true });
  const mine = ++scanTurn;
  hush();
  let res;
  try { res = await call('GET', `scan?code=${encodeURIComponent(value)}`); } catch (e) { if (mine === scanTurn) fail(e); return; }
  if (mine !== scanTurn || busy) return;
  if (res.kind === 'shelf') return onShelf(res.target);
  if (res.items.length > 1) { if (mode === 'edit' && !mayLeave()) return; clearForm(); say(t('multiple', res.items.length)); ++listTurn; list = res.items; total = list.length; listFilter = { codes: value }; renderList(); setMode('view'); return; }
  if (res.items.length === 1) return onFound(res.items[0]);
  if (/\p{L}{3}/u.test(value) && !/\d/.test(value)) { if (mode === 'edit' && !mayLeave()) return; clearForm(); return showList({ q: value }); }
  if (mode === 'view') return say(t('not_found_code', value), { bad: true, button: t('btn_capture_now'), action: () => { setMode('edit'); onNewCode(value, res.isProductCode); } });
  onNewCode(value, res.isProductCode);
}

function onFound(item) {
  if (mode === 'view') return showView(item);
  if (current?.id === item.id) return flash('mainFormCard');
  if (!mayLeave()) return;
  editItem(item);
  scrollTo(0, 0);
}

function onShelf(target) {
  if (mode === 'view') return showList(target.shelf ? { shelf: target.shelf } : { location: target.location });
  if (target.location) $('location').value = target.location;
  $('shelf').value = target.shelf ?? '';
  tidyPlace();
  say(t('shelf_set', place({ room: $('room').value.trim(), location: $('location').value.trim(), shelf: $('shelf').value.trim() })));
}

/** An unknown code: either it belongs to the entry that is open, or it starts a new one. */
function onNewCode(value, isProductCode) {
  const input = $(isProductCode ? 'codeField' : 'barcode');
  if (input.value.trim() === value) return;
  const title = $('title').value.trim();
  const open = current || dirty() || template;
  if (open && !input.value.trim()) {
    if (title && !confirm(t('adopt_confirm', value, title))) return;
    input.value = value;
    say(t('code_adopted', value));
  } else {
    if (open && !mayLeave()) return;
    clearForm();
    input.value = value;
    say(t('new_code', value));
  }
  scrollTo(0, 0);
  updateDynamicFields();
  // Folk art has no online database; only a book's ISBN is looked up.
  if (isProductCode && ($('category').value !== 'Volkskunst' || /^97[89]/.test(value))) lookup({ scanned: true });
}

// ---- One entry ----
function showView(item) {
  viewed = item;
  $('viewTitle').textContent = item.title;
  $('viewSubtitle').textContent = [item.platform, item.subtitle, item.author].filter(Boolean).join(' | ');
  $('viewNext').hidden = !(item.category === 'Volkskunst' && item.series);
  $('viewPhotos').replaceChildren(...item.photos.map(src => el('button', { type: 'button', className: 'extra-pic', onclick: () => enlarge(src) }, el('img', { src, alt: '', loading: 'lazy' }))));
  $('viewLocation').textContent = place(item) || t('no_place');
  $('viewStatus').replaceChildren(item.status === 'Verliehen' ? el('span', { className: 'badge', textContent: loanText(item) }) : statusName(item.status));
  $('viewImageButton').hidden = !item.photo;
  if (item.photo) $('viewImage').src = item.photo; else $('viewImage').removeAttribute('src');
  const codes = [[t('label_barcode').replace(/\s*:\s*$/, ''), item.barcode === 'OHNE-ID' ? '' : item.barcode], [fieldLabel('externalCode'), item.externalCode],
    [fieldLabel('estimatedValue').replace(/\s*\(€\)/, ''), item.estimatedValue && `${item.estimatedValue} €`]].filter(([, v]) => v);
  $('viewDetails').replaceChildren(...[...codes, ...details(item)].flatMap(([label, value]) => [el('dt', { textContent: label }), el('dd', { textContent: value })]));
  showScreen('item');
  scrollTo(0, 0);
  flash('viewItemCard');
  focusScan();
}
$('viewImageButton').onclick = () => enlarge($('viewImage').src);

/** Opens the newest state of an entry. */
async function open(item, show) {
  const mine = ++scanTurn;
  try { const fresh = await call('GET', `items/${item.id}`); if (mine === scanTurn && !busy) show(fresh); } catch (e) { if (mine === scanTurn) fail(e); }
}
const view = item => open(item, showView);
const edit = item => { if (mode === 'edit' && !mayLeave()) return; open(item, i => { editItem(i); fromView = true; scrollTo(0, 0); }); };

// ---- List ----
function showList(filter) {
  listFilter = filter;
  $('search').value = '';
  setMode('view');
  loadList().then(() => scrollTo(0, 0));
}

async function loadList(more = false) {
  const mine = ++listTurn;
  const p = new URLSearchParams({ sort: 'newest', limit: PAGE, offset: more ? list.length : 0 });
  if (listFilter?.codes) { p.set('q', listFilter.codes); p.set('codes', 1); }
  else if (listFilter) for (const [k, v] of Object.entries(listFilter)) p.set(k, v);
  else { p.set('q', $('search').value); p.set('codes', 1); }
  try {
    const res = await call('GET', `items?${p}`);
    if (mine !== listTurn) return;
    list = more ? [...list, ...res.items] : res.items;
    total = res.total;
    renderList();
  } catch (e) { if (mine === listTurn) fail(e); }
}

function renderList() {
  $('count').textContent = total;
  $('showAll').hidden = !listFilter;
  if (listFilter) $('showAll').textContent = `${Object.values(listFilter)[0]} ✕ ${t('all_entries')}`;
  $('loadMore').hidden = list.length >= total;
  $('itemList').replaceChildren(...list.map(item => el('li', {}, el('button', { type: 'button', className: 'row', onclick: () => view(item) },
    item.photo ? el('img', { className: 'thumb', src: item.photo, alt: '', loading: 'lazy' }) : el('span', { className: 'thumb', textContent: ICONS[item.category] ?? '📦' }),
    el('span', { className: 'row-text' },
      el('div', { className: 'item-title', textContent: item.title }),
      item.author && el('div', { className: 'item-author', textContent: item.author }),
      el('div', { className: 'item-meta' }, [place(item) || t('no_place'), item.barcode !== 'OHNE-ID' && item.barcode].filter(Boolean).join(' · '),
        item.rating && el('span', { className: 'stars', textContent: ` ${'★'.repeat(+item.rating)}` })),
      canComplete(item.category) && item.completed && el('div', { className: 'item-meta', textContent: `✅ ${completedLabel(item.category)}` }),
      item.status === 'Verliehen' && el('span', { className: 'badge', textContent: loanText(item) }))))));
}

// ---- Export ----
startExports(say, fail);
$('t_btn_json_import').onclick = () => { if (mayLeave()) location.href = '/import.html'; };

// ---- API keys (stored once for all devices) ----
const KEY_INPUTS = { tmdb: 'tmdbKeyInput', omdb: 'omdbKeyInput', igdb_client: 'igdbClientIdInput', igdb_token: 'igdbTokenInput' };
const showKeys = status => { for (const [k, id] of Object.entries(KEY_INPUTS)) { $(id).value = ''; $(id).placeholder = status[k] ? t('key_is_set') : '...'; } };
$('keysClose').onclick = () => { $('apiSettingsModal').hidden = true; };
$('btnKeys').onclick = async () => {
  $('apiSettingsModal').hidden = false;
  scrollTo(0, 0);
  // Keys saved on this device by the old app are filled in; saving shares them.
  try {
    showKeys(await call('GET', 'settings'));
    const old = JSON.parse(localStorage.getItem('my_api_keys') || '{}');
    for (const [k, id] of Object.entries(KEY_INPUTS)) if (old?.[k] && $(id).placeholder === '...') $(id).value = old[k];
  } catch (e) { fail(e); }
};
$('t_btn_save_settings').onclick = () => run(async () => {
  const body = {};
  for (const [k, id] of Object.entries(KEY_INPUTS)) { const v = $(id).value.trim().replace(/^bearer\s+/i, ''); if (v) body[k] = v; }
  await call('PUT', 'settings', body);
  localStorage.removeItem('my_api_keys');
  $('apiSettingsModal').hidden = true;
  say(t('keys_saved'));
});

// ---- Buttons and fields ----
$('mainFormCard').addEventListener('input', () => { countFilled(); offerNext(); });
$('location').oninput = $('room').oninput = showRoom;
$('location').onchange = () => tidyPlace(true);
$('shelf').onchange = () => tidyPlace();
$('kind').onchange = updateDynamicFields;
$('saveNext').onclick = () => save({ next: true });
$('viewNext').onclick = () => viewed && startNext(viewed);
$('status').onchange = () => { updateDynamicFields(); if ($('status').value === 'Verliehen' && !$('loanedDate').value) $('loanedDate').value = new Date().toLocaleDateString('sv'); };
for (const c of chips) c.onclick = () => {
  const on = !c.classList.contains('active');
  if ($('category').value === 'Buch') for (const other of chips) other.classList.remove('active');
  c.classList.toggle('active', on);
};
document.querySelector('.clear-rating').onclick = () => { for (const r of ratings) r.checked = false; };
$('btnModeView').onclick = () => { if (mode === 'edit') { if (!mayLeave()) return; clearForm(); } listFilter = null; $('search').value = ''; loadList(); setMode('view'); focusScan(); };
$('btnModeEdit').onclick = () => { if (mode === 'view') clearForm(); setMode('edit'); focusScan(); };
$('t_btn_edit_from_view').onclick = () => viewed && edit(viewed);
$('newEntry').onclick = () => {
  if (!mayLeave()) return;
  const item = fromView && current;
  clearForm();
  if (item) { setMode('view'); open(item, showView); } else focusScan();
};
$('viewBack').onclick = () => (history.state?.screen === 'item' ? history.back() : setMode('view'));
$('viewDelete').onclick = () => viewed && deleteItem(viewed);
$('saveBtn').onclick = () => save();
$('apiBtn').onclick = () => lookup();
$('titleSearch').onclick = () => mediaSearch();
$('title').onkeydown = e => { if (e.key === 'Enter' && byTitle() && $('title').value.trim()) { e.preventDefault(); $('title').blur(); mediaSearch(); } };
// A scan into a field ends with Enter; that must not save anything.
$('barcode').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('title').focus(); } };
$('codeField').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('codeField').blur(); lookup(); } };
$('codeField').oninput = () => { $('titleSearch').hidden = !byTitle(); };
$('search').oninput = () => { listFilter = null; clearTimeout(searchTimer); searchTimer = setTimeout(() => loadList(), 250); };
$('showAll').onclick = () => { listFilter = null; loadList(); };
$('loadMore').onclick = () => loadList(true);
$('keepLocation').checked = localStorage.getItem('keepLocation') !== 'no';
$('keepLocation').onchange = () => localStorage.setItem('keepLocation', $('keepLocation').checked ? 'yes' : 'no');
$('choosePhone').onclick = () => { localStorage.setItem('startView', 'phone'); location.replace('/handy.html'); };
$('chooseScanner').onclick = () => { localStorage.setItem('startView', 'scanner'); location.reload(); };
addEventListener('beforeunload', e => { if (dirty()) e.preventDefault(); });

// ---- Start ----
function onLanguage() {
  $('apiBtn').textContent = t('btn_api_search');
  for (const [id, key] of [['barcode', 'placeholder_barcode'], ['codeField', 'placeholder_code'], ['search', 'placeholder_search']]) $(id).placeholder = t(key);
  $('quickScan').placeholder = t(mode === 'view' ? 'placeholder_quickscan_view' : 'placeholder_quickscan');
  updateDynamicFields(); updateButtons(); showPhoto(); renderList();
  if (viewed && screen === 'item') showView(viewed);
}

// "/?view=scanner" opens this page without changing what the device starts with.
const device = new URLSearchParams(location.search).get('view') === 'scanner' ? 'scanner' : await startView();
if (device === 'phone') location.replace('/handy.html');
else {
  startMenu();
  await startLanguages(onLanguage);
  $('app').hidden = !device;
  $('deviceChooser').hidden = Boolean(device);
  if (device) { clearForm(); setMode(mode); loadList(); loadSeries(); call('GET', 'places').then(usePlaces, e => console.error(e)); focusScan(); }
}
