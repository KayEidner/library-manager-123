import { readLimited } from './http.js';

/** Fetches a text answer from another service. Errors name only the host, never the address, which may contain a key. */
export async function ask(url, { headers, ...init } = {}) {
  const host = new URL(url).hostname;
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(8_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; library-catalogue)', ...headers }, ...init }); }
  catch (e) { throw new Error(`${host}: ${e.name}`); }
  if (!res.ok) throw new Error(`${host}: ${res.status}`);
  return new TextDecoder().decode(await readLimited(res, 2_000_000));
}

export const clean = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v ?? '').trim()]).filter(([, v]) => v));
