import { authenticate, checkOrigin } from './auth.js';
import { HttpError, json, readJson } from './http.js';
import { bulkEdit, overview, undoBulk } from './manage.js';
import * as items from './items.js';
import { lookup, searchBooks } from './lookup.js';
import { hitDetails, search } from './media.js';
import { addPhoto, copyCover, coverAddress, getPhoto, putPhoto } from './photos.js';
import { listPlaces, setPlace } from './places.js';
import { seriesList } from './series.js';
import { keyStatus, saveKeys } from './settings.js';
import { importItems } from './import.js';

export default {
  async fetch(request, env, ctx) {
    let res;
    try {
      const user = await authenticate(request, env);
      checkOrigin(request);
      const url = new URL(request.url);
      res = url.pathname.startsWith('/api/') ? await api(request, env, url, user, ctx) : await env.ASSETS.fetch(request);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      res = e instanceof HttpError ? json(e.body, e.status) : json({ error: 'server_error' }, 500);
    }
    res = new Response(res.body, res);
    res.headers.set('x-content-type-options', 'nosniff');
    res.headers.set('referrer-policy', 'no-referrer');
    res.headers.set('content-security-policy',
      "default-src 'self'; img-src 'self' https: blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    return res;
  },
};

async function api(request, env, url, user, ctx) {
  const { method } = request;
  const path = url.pathname.slice('/api/'.length);
  const route = `${method} ${path}`;
  const param = name => url.searchParams.get(name)?.trim() || '';
  const version = Number(url.searchParams.get('version') || NaN);

  /** Saves an entry; the cover from the web is copied afterwards. */
  const save = async work => {
    const { cover, ...body } = await readJson(request);
    const address = cover ? coverAddress(cover) : '';
    const item = await work(body, address);
    if (address) ctx.waitUntil(copyCover(env, item.id, address));
    return item;
  };

  if (route === 'GET scan') return json(await items.scan(env.DB, url.searchParams.get('code') || ''));
  if (route === 'GET items') return json(await items.listItems(env.DB, url.searchParams));
  if (route === 'GET facets') return json(await items.facets(env.DB));
  if (route === 'GET search' && param('category') === 'Buch') return json(await searchBooks({ title: param('title'), author: param('author'), year: param('year') }));
  if (route === 'GET search') return json(await search(env.DB, { category: param('category'), title: param('title').slice(0, 100), code: param('code') }));
  if (route === 'GET details') return json(await hitDetails(env.DB, param('ref')));
  if (route === 'GET lookup') return json(await lookup(param('code')));
  if (route === 'GET series') return json(await seriesList(env.DB));
  if (route === 'GET overview') return json(await overview(env.DB));
  if (route === 'POST bulk') return json(await bulkEdit(env.DB, await readJson(request), user));
  if (route === 'POST undo') return json(await undoBulk(env.DB, await readJson(request), user));
  if (route === 'GET places') return json(await listPlaces(env.DB));
  if (route === 'PUT places') return json(await setPlace(env.DB, await readJson(request)));
  if (route === 'GET settings') return json(await keyStatus(env.DB));
  if (route === 'PUT settings') return json(await saveKeys(env.DB, await readJson(request)));
  if (route === 'POST items') return json(await save((body, cover) => items.createItem(env.DB, body, user, cover)), 201);
  if (route === 'POST import') return json(await importItems(env, (await readJson(request, 40_000_000)).items, user));

  const m = /^items\/([\w-]{1,64})(?:\/(photo|photos|history|restore)(?:\/([\w-]{36}))?)?$/.exec(path);
  if (m) {
    const id = m[1];
    switch (`${method} ${m[2] || ''}`) {
      case 'GET ': return json(await items.liveItem(env.DB, id));
      case 'PATCH ': return json(await save((body, cover) => items.updateItem(env.DB, id, body, user, cover)));
      case 'DELETE ': return json(await items.deleteItem(env.DB, id, version, user));
      case 'POST restore': return json(await items.restoreItem(env.DB, id, user));
      case 'GET history': return json(await items.itemHistory(env.DB, id));
      case 'GET photo': return getPhoto(env, id, m[3]);
      case 'PUT photos': return json(await addPhoto(env, id, version, request, user));
      case 'DELETE photos': return json(await items.changeMorePhotos(env.DB, id, version, { remove: m[3] }, user));
      case 'DELETE photo': return json(await items.setPhoto(env.DB, id, version, '', '', user));
      case 'PUT photo': return json(await putPhoto(env, id, version, request, user));
    }
  }
  throw new HttpError(404, 'not_found');
}
