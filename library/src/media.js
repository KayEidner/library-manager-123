// Films and games: the search returns several hits, and the user picks the right one.
import { HttpError } from './http.js';
import { ask, clean } from './fetching.js';
import { readKeys } from './settings.js';

const YEAR = /\d{4}/;
const year = s => YEAR.exec(String(s ?? ''))?.[0] ?? '';
const names = list => (list ?? []).map(x => x.name).join(', ');
const plain = s => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

/** Nintendo serial number on a cartridge, e.g. LA-H-AABPA-EUR (Switch) or LNA-CTR-A2AA-EUR (3DS). Otherwise null. */
export function parseSerial(text) {
  const s = text.toUpperCase().replace(/[\s-]+/g, '-').replace(/^-|-$/g, '');
  let m;
  if ((m = /^(?:LA-?H|HAC(?:-?P)?)-([A-Z0-9]{5})(?:-[A-Z0-9]{2,4})?$/.exec(s))) return { prefix: 'HACP', id: m[1] };
  if ((m = /^(?:LNA-)?(CTR|KTR|WUP)(?:-P)?-([A-Z0-9]{4})(?:-[A-Z0-9]{2,4})?$/.exec(s))) return { prefix: `${m[1]}P`, id: m[2] };
  if ((m = /^(?:LB-?[A-Z]|BEE|POT|NXS)(?:-P)?-([A-Z0-9]{5})(?:-[A-Z0-9]{2,4})?$/.exec(s))) return { prefix: '*', id: m[1] };
  return null;
}

// ---- Nintendo (no key needed) ----
async function nintendo(q) {
  const p = new URLSearchParams({ q, fq: 'type:GAME', rows: '8', wt: 'json' });
  const { response } = JSON.parse(await ask(`https://searching.nintendo-europe.com/de/select?${p}`));
  return response.docs.map(nintendoHit);
}
export function nintendoHit(d) {
  const platform = (d.system_names_txt ?? []).join(', ');
  const image = [d.image_url, d.image_url_sq_s].find(u => /^(https:)?\/\/www\.nintendo\.com\//.test(u ?? '')) ?? '';
  const released = year(d.dates_released_dts?.[0] ?? d.date_from);
  return hit('Nintendo', [platform, released], {
    title: plain(d.title), platform, ageRating: d.age_rating_type === 'usk' && d.age_rating_value ? `USK ${d.age_rating_value}` : '', players: players(d.players_from, d.players_to), author: d.developer, publisher: d.publisher, year: released,
    genre: (d.pretty_game_categories_txt ?? []).join(', '), description: plain(d.product_catalog_description_s ?? d.excerpt), cover: image.replace(/^\/\//, 'https://'),
  });
}
const players = (from, to) => (!to ? '' : !from || from === to ? `${to}` : `${from}–${to}`);
async function nintendoSerial({ prefix, id }) {
  const exact = await nintendo(`product_code_txt:${prefix}${id}`);
  // The last character is the region and differs between countries.
  return exact.length ? exact : nintendo(`product_code_txt:${prefix}${id.slice(0, -1)}?`);
}

function hit(source, info, { cover = '', ...fields }) {
  return { source, info: info.filter(Boolean).join(' · '), cover, title: fields.title, fields: clean(fields) };
}

// ---- Steam, PC games (no key needed) ----
async function steam(title) {
  const { items = [] } = JSON.parse(await ask(`https://store.steampowered.com/api/storesearch/?${new URLSearchParams({ term: title, l: 'german', cc: 'DE' })}`));
  return items.slice(0, 4).map(i => ({ source: 'Steam', title: i.name.trim(), info: 'PC', cover: i.tiny_image ?? '', ref: `steam:${i.id}` }));
}
async function steamDetails(id) {
  const g = JSON.parse(await ask(`https://store.steampowered.com/api/appdetails?appids=${id}&l=german&cc=DE`))[id]?.data;
  if (!g) return null;
  const portrait = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;
  const ok = await fetch(portrait, { method: 'HEAD', signal: AbortSignal.timeout(5_000) }).then(r => r.ok, () => false);
  const released = year(g.release_date?.date);
  return hit('Steam', ['PC', released], {
    title: plain(g.name), platform: 'PC', author: (g.developers ?? []).join(', '), publisher: (g.publishers ?? []).join(', '), year: released,
    genre: (g.genres ?? []).map(x => x.description).join(', '), description: plain(g.short_description), cover: ok ? portrait : g.header_image,
  });
}

// ---- IGDB, all consoles (only if keys are set) ----
async function igdb(title, keys) {
  const list = JSON.parse(await ask('https://api.igdb.com/v4/games', {
    method: 'POST',
    headers: { 'client-id': keys.igdb_client, authorization: `Bearer ${keys.igdb_token}`, 'content-type': 'text/plain' },
    body: `search ${JSON.stringify(title)}; fields name,genres.name,platforms.name,involved_companies.company.name,first_release_date,summary,cover.image_id; limit 6;`,
  }));
  return list.map(g => {
    const released = g.first_release_date ? String(new Date(g.first_release_date * 1000).getUTCFullYear()) : '';
    return hit('IGDB', [names(g.platforms), released], { title: g.name, description: g.summary, genre: names(g.genres), platform: names(g.platforms),
      author: names(g.involved_companies?.map(c => c.company)), year: released,
      cover: g.cover?.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover.image_id}.jpg` : '' });
  });
}

// ---- TMDB, films and series in German ----
const tmdb = async (path, params, key) => {
  const token = key.startsWith('ey'); // long "read access token", otherwise the short API key
  return JSON.parse(await ask(`https://api.themoviedb.org/3/${path}?${new URLSearchParams({ language: 'de-DE', ...params, ...(!token && { api_key: key }) })}`,
    token ? { headers: { authorization: `Bearer ${key}` } } : {}));
};
const poster = path => (path ? `https://image.tmdb.org/t/p/w500${path}` : '');
export const tmdbHits = data => (data.results ?? []).filter(r => r.media_type === 'movie' || r.media_type === 'tv').slice(0, 8).map(r => ({
  source: 'TMDB', title: r.title ?? r.name, info: [r.media_type === 'tv' ? 'TV' : '', year(r.release_date ?? r.first_air_date)].filter(Boolean).join(' · '),
  cover: poster(r.poster_path), ref: `tmdb:${r.media_type}:${r.id}`,
}));
export const tmdbDetails = m => {
  const released = year(m.release_date ?? m.first_air_date);
  const directors = (m.credits?.crew ?? []).filter(c => c.job === 'Director');
  const series = Boolean(m.first_air_date ?? m.number_of_seasons);
  const german = [...(m.release_dates?.results ?? []), ...(m.content_ratings?.results ?? [])].filter(r => r.iso_3166_1 === 'DE');
  const age = german.flatMap(r => r.release_dates?.map(d => d.certification) ?? [r.rating]).find(a => /^\d{1,2}$/.test(a ?? ''));
  return hit('TMDB', [released], { title: m.title ?? m.name, kind: series ? 'Serie' : 'Film', runtime: m.runtime || m.episode_run_time?.[0], ageRating: age && `FSK ${age}`, author: names(directors.length ? directors : m.created_by), publisher: names(m.production_companies?.slice(0, 3)),
    year: released, genre: names(m.genres), description: m.overview, cover: poster(m.poster_path) });
};

// ---- OMDb (only if its key is set and TMDB's is not) ----
const omdb = async (params, key) => JSON.parse(await ask(`https://www.omdbapi.com/?${new URLSearchParams({ ...params, apikey: key })}`));
const known = v => (v && v !== 'N/A' ? v : '');

/** The title behind an EAN. Few are known, and the free service allows only about 100 questions a day. */
async function titleFromEan(ean) {
  try {
    const { items } = JSON.parse(await ask(`https://api.upcitemdb.com/prod/trial/lookup?upc=${ean}`));
    return cleanTitle(items?.[0]?.title ?? '');
  } catch (e) { console.error('barcode', e.message); return ''; }
}
/** Shop titles carry extras: "Alf - Die Komplette Serie [18 Dvds] | Dvd" becomes "Alf". */
export const cleanTitle = s => s.split('|')[0].replace(/[[(].*$/, '').replace(/\b(dvd|blu-?ray)\b/ig, '').split(' - ')[0].trim();

/** Returns { title, hits: [{ source, title, info, cover, fields } or { ..., ref }] }. */
export async function search(db, { category, title, code }) {
  const keys = await readKeys(db);
  const first = await findHits(keys, category, title, code);
  if (first.length || title || !/^\d{8,14}$/.test(code)) return { title, hits: first };
  const found = await titleFromEan(code);
  return { title: found, hits: found ? await findHits(keys, category, found, code) : [] };
}

async function findHits(keys, category, title, code) {
  const jobs = [];
  if (category === 'Spiel') {
    const serial = parseSerial(title);
    const ean = /^\d{12,13}$/.test(code) ? code.replace(/^0(?=\d{12}$)/, '') : '';
    if (serial) jobs.push(nintendoSerial(serial));
    else if (title) {
      const words = title.replace(/[^\p{L}\p{N}\s'.]/gu, ' ').replace(/\s+/g, ' ').trim();
      if (words) jobs.push(nintendo(words), steam(words));
      if (keys.igdb_client && keys.igdb_token) jobs.push(igdb(title, keys));
    } else if (ean) jobs.push(nintendo(`ean_code_txt:(${ean} OR 0${ean})`));
  } else if (category === 'Film') {
    if (!keys.tmdb && !keys.omdb) throw new HttpError(400, 'no_key');
    if (title && keys.tmdb) jobs.push(tmdb('search/multi', { query: title }, keys.tmdb).then(tmdbHits));
    else if (title) jobs.push(omdb({ s: title }, keys.omdb).then(d => (d.Search ?? []).slice(0, 8).map(m => ({ source: 'OMDb', title: m.Title, info: m.Year, cover: known(m.Poster), ref: `omdb:${m.imdbID}` }))));
  } else throw new HttpError(400, 'invalid_field', { field: 'category' });

  const answers = await Promise.allSettled(jobs);
  for (const a of answers) if (a.status === 'rejected') console.error('media search', a.reason.message);
  if (category === 'Film' && answers.some(a => a.status === 'rejected' && a.reason.message.endsWith(': 401'))) throw new HttpError(400, 'bad_key');
  if (answers.length && answers.every(a => a.status === 'rejected')) throw new HttpError(502, 'lookup_failed');
  return answers.flatMap(a => a.value ?? []).slice(0, 14);
}

/** The full data of a chosen hit. */
export async function hitDetails(db, ref) {
  let m;
  const keys = await readKeys(db);
  let found;
  try {
    if ((m = /^steam:(\d{1,10})$/.exec(ref))) found = await steamDetails(m[1]);
    else if ((m = /^tmdb:(movie|tv):(\d{1,10})$/.exec(ref)) && keys.tmdb) found = tmdbDetails(await tmdb(`${m[1]}/${m[2]}`, { append_to_response: m[1] === 'tv' ? 'credits,content_ratings' : 'credits,release_dates' }, keys.tmdb));
    else if ((m = /^omdb:(tt\d{1,12})$/.exec(ref)) && keys.omdb) {
      const o = await omdb({ i: m[1] }, keys.omdb);
      if (o.Response === 'True') found = hit('OMDb', [o.Year], { title: known(o.Title), genre: known(o.Genre), author: known(o.Director), publisher: known(o.Production), year: year(o.Year), description: known(o.Plot), cover: known(o.Poster) });
    }
  } catch (e) { console.error('media details', e.message); throw new HttpError(502, 'lookup_failed'); }
  if (!found) throw new HttpError(404, 'lookup_none');
  return found;
}
