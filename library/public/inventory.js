// Stocktaking: scan a compartment, then what stands in it. Shows what is missing and what does not belong there.
import { $, call, el, errorText, place, t } from './common.js';
import { alarm, mover } from './shelve.js';

const EMPTY = { target: null, expected: [], found: [], odd: [], lost: [] };
// target: the compartment; expected: what should be there; found: ids; odd: what does not belong; lost: not found in earlier compartments
let state = EMPTY;
try { state = { ...EMPTY, ...JSON.parse(sessionStorage.getItem('inventory')) }; } catch { /* a new one */ }
let queue = Promise.resolve();

export function startInventory({ roomOf, say, hush, capture }) {
  const named = where => place({ room: roomOf(where.location), ...where });
  const move = mover(roomOf);
  const missing = () => state.expected.filter(i => !state.found.includes(i.id));
  const slim = ({ id, version, title, author, volume, location, shelf, room, status }) => ({ id, version, title, author, volume, location, shelf, room, status });

  function render() {
    try { sessionStorage.setItem('inventory', JSON.stringify(state)); } catch { /* too much to remember; only a reload would lose it */ }
    const { target, expected, odd, lost } = state, open = missing();
    $('invTarget').textContent = target ? named(target) : t('sh_first');
    $('invHead').classList.toggle('ready', Boolean(target) && !open.length && !odd.length);
    $('invCount').textContent = target ? t(open.length ? 'inv_count' : 'inv_complete', expected.length - open.length, expected.length) : '';
    const button = (text, onclick) => el('button', { type: 'button', textContent: text, onclick });
    const row = (icon, title, info, ...buttons) => el('li', { className: 'shelve-row' }, el('span', { textContent: icon }), el('div', { className: 'row-text' }, el('div', { className: 'item-title', textContent: title }), info && el('div', { className: 'item-meta', textContent: info })), buttons);
    const name = i => [i.title, i.volume].filter(Boolean).join(' · ');
    const section = (heading, rows, after) => (rows.length ? [el('h2', { textContent: heading }), el('ul', {}, rows), after] : []);
    $('invRows').replaceChildren(...[
      ...section(t('inv_odd', odd.length), odd.map(o => (o.item
        ? row('↔️', name(o.item), t('inv_belongs', place(o.item) || t('no_place')), button(t('inv_here'), () => later(() => bring(o))), button('✕', () => { drop(o); render(); }))
        : row('⚠️', o.code, o.error ?? t('sh_unknown'), o.error ? button(t('sh_retry'), () => { drop(o); scan(o.code); }) : button(t('btn_capture_now'), () => { drop(o); render(); capture(o.code, o.isProductCode, target); }), button('✕', () => { drop(o); render(); }))))),
      ...section(t('inv_missing', open.length), open.map(i => row('⬜', name(i), i.author, button('✓', () => { state.found.push(i.id); render(); })))),
      ...section(t('inv_lost', lost.length), lost.map(i => row('❓', name(i), place(i), button('✓', () => { state.lost = state.lost.filter(x => x !== i); render(); }))), button(t('inv_remove_place', lost.length), removePlaces)),
    ].filter(Boolean));
    $('invReset').hidden = !target;
    $('invInfo').hidden = Boolean(target);
  }

  const later = work => { queue = queue.then(work).catch(e => { console.error(e); alarm(); say(errorText(e), { bad: true }); }).then(render); return queue; };
  const drop = o => { state.odd = state.odd.filter(x => x !== o); };
  const odd = o => { if (!state.odd.some(x => (o.item ? x.item?.id === o.item.id : x.code === o.code))) state.odd.unshift(o); alarm(); };

  function scan(code) {
    hush();
    return later(async () => {
      let res;
      try { res = await call('GET', `scan?code=${encodeURIComponent(code)}`); } catch (e) { odd({ code, error: errorText(e) }); return; }
      if (res.kind === 'shelf') return begin(res.target);
      if (!state.target) { alarm(); return say(t('sh_first'), { bad: true }); }
      if (!res.items.length) return odd({ code, isProductCode: res.isProductCode });
      // Several things can share a code: each scan ticks off the next one.
      const here = state.expected.filter(i => res.items.some(r => r.id === i.id));
      if (!here.length) { for (const item of res.items) odd({ code, item: slim(item) }); return; }
      const next = here.find(i => !state.found.includes(i.id));
      if (next) { state.found.push(next.id); navigator.vibrate?.(40); }
      say(`✅ ${here.length > 1 ? `${(next ?? here[0]).title} ${(next ?? here[0]).volume}` : here[0].title}`);
    });
  }

  async function begin({ location = '', shelf = '' }) {
    if (!location) {
      if (!state.target?.location) { alarm(); return say(t('sh_need_shelf'), { bad: true }); }
      location = state.target.location;
      const n = /^F(\d+)$/.exec(shelf)?.[1];
      if (n && /^R\d+$/.test(location)) shelf = `${location}F${n.padStart(2, '0')}`;
    }
    const expected = [];
    for (let offset = 0; ; offset += 200) {
      const res = await call('GET', `items?${new URLSearchParams({ ...(shelf ? { shelf } : { location }), sort: 'title', limit: 200, offset })}`);
      // What is lent, wanted or given away is not expected on the shelf.
      expected.push(...res.items.filter(i => i.status === 'Vorhanden').map(slim));
      if (!res.items.length || offset + 200 >= res.total) break;
    }
    const again = expected.map(i => i.id);
    state = { target: { location, shelf }, expected, found: [], odd: [], lost: [...state.lost, ...missing()].filter((i, n, all) => !again.includes(i.id) && all.findIndex(x => x.id === i.id) === n) };
    navigator.vibrate?.(40);
    scrollTo(0, 0);
  }

  /** Stands here from now on. */
  async function bring(o) {
    const saved = slim(await move(o.item, state.target));
    drop(o);
    state.lost = state.lost.filter(i => i.id !== saved.id);
    state.expected.push(saved);
    state.found.push(saved.id);
  }

  async function removePlaces() {
    const ids = state.lost.map(i => i.id);
    if (!confirm(t('inv_remove_confirm', ids.length))) return;
    later(async () => {
      const batch = crypto.randomUUID();
      for (let i = 0; i < ids.length; i += 50) {
        const some = ids.slice(i, i + 50);
        await call('POST', 'bulk', { batch, label: t('inv_removed_label'), ids: some, change: { set: { location: '', shelf: '', room: '' } } });
        state.lost = state.lost.filter(x => !some.includes(x.id));
      }
      say(t('saved'));
    });
  }

  $('invReset').onclick = () => { if (confirm(t('inv_reset_confirm'))) { state = EMPTY; render(); } };
  return {
    scan, render,
    recorded(item) { if (state.target && item.location === state.target.location && item.shelf === state.target.shelf) { state.expected.push(slim(item)); state.found.push(item.id); } render(); },
  };
}
