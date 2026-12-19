// Shared by the scanner and the smartphone page: server requests, languages, messages.
export const $ = id => document.getElementById(id);

export class ApiError extends Error {
  constructor(status, body) { super(body.error || 'server_error'); this.status = status; this.body = body; }
}

export async function call(method, path, body) {
  const raw = body instanceof Blob;
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      redirect: 'manual', // an expired login answers with a redirect to the login page
      ...(body !== undefined && { body: raw ? body : JSON.stringify(body), headers: { 'content-type': raw ? body.type : 'application/json' } }),
    });
  } catch { throw new ApiError(0, { error: 'offline' }); }
  if (res.type === 'opaqueredirect' || res.status === 401) throw new ApiError(401, { error: 'login_required' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

/** Builds an element. Text always goes in as text, never as HTML. */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter(c => c != null && c !== '' && c !== false));
  return node;
}

// ---- Languages ----
const LANGUAGES = { de: '🇩🇪 DE', en: '🇬🇧 EN', fr: '🇫🇷 FR', es: '🇪🇸 ES', zh: '🇨🇳 ZH', ja: '🇯🇵 JA' };
let texts = {};
export let lang = LANGUAGES[localStorage.getItem('app_lang')] ? localStorage.getItem('app_lang') : 'de';

export const has = key => Boolean(texts[lang]?.[key] ?? texts.de?.[key]);
export const t = (key, ...values) => (texts[lang]?.[key] ?? texts.de?.[key] ?? key).replace(/\{(\d)\}/g, (_, i) => values[i] ?? '');

export async function startLanguages(onChange) {
  texts = await (await fetch('/translations.json')).json();
  const select = $('langSelect');
  select.replaceChildren(...Object.entries(LANGUAGES).map(([value, textContent]) => el('option', { value, textContent })));
  select.value = lang;
  const apply = () => {
    document.documentElement.lang = lang;
    document.title = t('app_title');
    for (const n of document.querySelectorAll('[data-t]')) n.textContent = t(n.dataset.t);
    for (const n of document.querySelectorAll('[id^="t_"]')) if (has(n.id.slice(2))) n.textContent = t(n.id.slice(2));
    onChange();
  };
  select.onchange = () => { lang = select.value; localStorage.setItem('app_lang', lang); apply(); };
  apply();
}

const CATEGORY = { Buch: 'book', Spiel: 'game', Film: 'movie', Volkskunst: 'folk', Sonstiges: 'misc' };
const STATUS = { Vorhanden: 'owned', Verliehen: 'loaned', Wunschliste: 'wish', Aussortiert: 'discarded' };
const CONDITION = { 'Sehr gut / Wie neu': 'new', Gut: 'good', 'Altersbedingter Zustand': 'age', 'Beschädigt / Unvollständig': 'bad' };
const word = (map, prefix) => v => (map[v] ? t(prefix + map[v]) : v);
export const categoryName = word(CATEGORY, 'cat_');
export const statusName = word(STATUS, 'stat_');
export const conditionName = word(CONDITION, 'cond_');

// Fields that were added to those of the old app.
export const EXTRA = ['copies', 'platform', 'kind', 'series', 'volume', 'model', 'era', 'finish', 'height', 'limited', 'coneSize', 'lighting', 'tiers', 'melody',
  'completeness', 'players', 'ageRating', 'seasons', 'runtime', 'season', 'seasonPlace', 'originalBox', 'certificate', 'damage',
  'acquiredFrom', 'acquiredDate', 'acquiredPrice', 'valueDate'];
/** Fixed choices: stored in German, shown in the chosen language. */
export const OPTIONS = {
  kind: { Räuchermann: 'smoker', Nussknacker: 'nutcracker', Schwibbogen: 'arch', Pyramide: 'pyramid', Engel: 'angel', Bergmann: 'miner', Spieldose: 'musicbox',
    Reifentier: 'ringanimal', Spanbaum: 'shavedtree', Krippe: 'nativity', Miniatur: 'miniature', Baumschmuck: 'ornament', Sonstiges: 'other', Film: 'film', Serie: 'series' },
  era: { 'Vor 1945': 'pre1945', DDR: 'gdr', 'Nach 1990': 'post1990' },
  finish: { Natur: 'natural', Lasiert: 'glazed', Farbig: 'painted' },
  coneSize: { Mini: 'mini', Standard: 'standard', Groß: 'large' },
  season: { Weihnachten: 'christmas', Ostern: 'easter', Ganzjährig: 'allyear' },
  completeness: { 'Nur Modul / Disc': 'loose', 'Mit Hülle': 'cased', Komplett: 'complete' },
};
export const optionName = (field, value) => (OPTIONS[field]?.[value] ? t(`opt_${OPTIONS[field][value]}`) : value);

/** Read, watched, played through. */
export const canComplete = category => ['Buch', 'Spiel', 'Film'].includes(category);
export const completedLabel = category => t({ Buch: 'completed_book', Film: 'completed_film', Spiel: 'completed' }[category] ?? 'completed_any');

/** The label of a field; some differ between books, films, games and folk art. */
export function fieldLabel(field, category) {
  const kind = { Buch: 'book', Spiel: 'game', Film: 'film', Volkskunst: 'folk' }[category] ?? 'misc';
  if (field === 'completed') return completedLabel(category);
  const own = { Volkskunst: { title: 'label_name', volume: 'label_figure' }, Film: { kind: 'label_kind_film', format: 'label_medium' } }[category]?.[field];
  const key = own ?? { subtitle: `sub_${kind}`, author: `auth_${kind}`, publisher: `pub_${kind}`, year: kind === 'folk' ? 'year_folk' : 'year_normal',
    externalCode: 'label_code', loanedTo: 'label_loaned_to', loanedDate: 'label_loaned_date', estimatedValue: 'label_value' }[field] ?? `label_${field}`;
  return t(key).replace(/\s*:\s*$/, '');
}

/** The compartment alone: the code R14F03 already contains the shelf R14. */
export const compartment = (location, shelf) => (location && shelf.startsWith(location) ? shelf.slice(location.length).replace(/^[\s-]+/, '') : shelf);
/** "Wohnzimmer › R14 › F03" */
export const place = i => [i.room, i.location, compartment(i.location, i.shelf)].filter(Boolean).join(' › ');
export const byName = (a, b) => a.localeCompare(b, lang, { numeric: true });
export const stars = n => '★'.repeat(+n || 0) + '☆'.repeat(5 - (+n || 0));
export const localDate = d => (/^\d{4}-\d\d-\d\d$/.test(d) ? new Date(`${d}T12:00`).toLocaleDateString(lang) : d);

/** Details of an entry as [label, value] pairs, in the order of the original app. */
export function details(item) {
  const show = { category: categoryName, status: statusName, condition: conditionName, rating: stars, loanedDate: localDate, acquiredDate: localDate, valueDate: localDate,
    originalBox: () => '✅', certificate: () => '✅', height: v => (/^[\d.,]+$/.test(v) ? `${v} cm` : v), runtime: v => (/^\d+$/.test(v) ? `${v} min` : v),
    acquiredPrice: v => `${v} €`, ...Object.fromEntries(Object.keys(OPTIONS).map(f => [f, v => optionName(f, v)])) };
  // The platform stands under the title.
  const extra = EXTRA.filter(f => f !== 'platform');
  return ['category', ...extra.slice(0, extra.indexOf('season')), 'publisher', 'year', 'edition', 'genre', 'tags', 'pages', 'language', 'format', 'condition', ...extra.slice(extra.indexOf('season')), 'rating', 'notes', 'description']
    .filter(f => item[f]).map(f => [fieldLabel(f, item.category).replace(/\s*[(（].*$/, ''), show[f] ? show[f](item[f]) : item[f]])
    .concat(canComplete(item.category) && item.completed ? [[completedLabel(item.category), '✅']] : [])
    .concat(item.date ? [[t('recorded_on'), localDate(item.date)]] : []);
}
export const loanText = i => `${t('stat_loaned')}${i.loanedTo ? `: ${i.loanedTo}` : ''}${i.loanedDate ? ` (${t('since')} ${localDate(i.loanedDate)})` : ''}`;

export const errorText = e => (['barcode_used', 'already_there'].includes(e.message) ? t(e.message, e.body.other.title) : has(e.message) ? t(e.message) : t('error', e.message));

// ---- What this device starts with ----
/** "scanner", "phone", or "" if the user has to be asked once. */
export async function startView() {
  const saved = localStorage.getItem('startView');
  if (saved) return saved;
  // iPhones and iPads are never scanners, and Safari may forget saved choices.
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) return 'phone';
  // The Arrvel F1 and F2 are recognised by their model name, if Android reports it.
  const { model = '' } = await navigator.userAgentData?.getHighEntropyValues?.(['model']).catch(() => ({})) ?? {};
  if (/^(arrvel[\s_-]*)?F[12]$/i.test(model.trim())) { localStorage.setItem('startView', 'scanner'); return 'scanner'; }
  return '';
}

/** The menu closes after a choice or a tap elsewhere. */
export async function startMenu() {
  navigator.storage?.persist?.(); // asks the browser not to forget this device's settings
  const menu = $('menu');
  document.addEventListener('click', e => { if (menu.open && !e.target.closest('#menu')) menu.open = false; });
  for (const n of document.querySelectorAll('.menu-list > :not(select, label)')) n.addEventListener('click', () => { menu.open = false; });
  $('startView').onchange = () => { localStorage.setItem('startView', $('startView').value); menu.open = false; };
  $('startView').value = (await startView()) || 'phone';
}
