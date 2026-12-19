// Putting things on the shelf: scan a shelf or compartment, then everything that goes there.
import { $, call, el, errorText, loanText, place, t } from './common.js';

const MOST = 100;
let target = null;     // { location, shelf }: where the next things go
let rows = [];         // what was scanned, newest first
let queue = Promise.resolve(), sound;
try { target = JSON.parse(sessionStorage.getItem('shelveTarget')); } catch { /* none yet */ }

/** The eyes are on the shelf, not on the screen: a problem can be heard and felt. */
export function alarm() {
  navigator.vibrate?.([120, 80, 120]);
  try {
    sound ??= new AudioContext();
    const tone = sound.createOscillator(), volume = sound.createGain();
    tone.frequency.value = 220;
    volume.gain.value = .25;
    tone.connect(volume).connect(sound.destination);
    tone.start();
    tone.stop(sound.currentTime + .35);
  } catch { /* no sound */ }
}

/** Only the place is sent, so whatever else was changed on another device stays. */
export const mover = roomOf => async (item, { location, shelf, room = '' }) => {
  const body = { location, shelf, room: roomOf(location) ? '' : room };
  try { return await call('PATCH', `items/${item.id}`, { version: item.version, ...body }); } catch (e) {
    if (e.message !== 'changed_elsewhere' || !e.body.item) throw e;
    return call('PATCH', `items/${item.id}`, { version: e.body.item.version, ...body });
  }
};

/** roomOf(location): the room of a known shelf. say(text, options), hush(): shows and hides a message. capture(code, isProductCode, target): records a new thing. */
export function startShelving({ roomOf, say, hush, capture }) {
  const named = where => place({ room: roomOf(where.location), ...where });
  const move = mover(roomOf);

  function render() {
    $('shelveTarget').textContent = target ? named(target) : t('sh_first');
    $('shelveHead').classList.toggle('ready', Boolean(target));
    $('shelveCount').textContent = t('sh_count', rows.filter(r => ['moved', 'same', 'recorded'].includes(r.state)).length);
    $('shelveInfo').hidden = Boolean(target && rows.length);
    $('shelveRows').replaceChildren(...rows.map(show));
  }

  const ICON = { wait: '⏳', moved: '✅', same: '✅', recorded: '✅', choose: '❔', unknown: '⚠️', failed: '⚠️' };
  function show(row) {
    const { item, state } = row;
    const button = (text, onclick) => el('button', { type: 'button', textContent: text, onclick });
    const info = { wait: '…', moved: row.old && t('sh_before', place(row.old) || t('no_place')), same: t('sh_same'), recorded: t('sh_recorded'), choose: t('sh_choose'), unknown: t('sh_unknown'), failed: row.error }[state];
    return el('li', { className: `shelve-row ${state}` }, el('span', { textContent: ICON[state] }),
      el('div', { className: 'row-text' }, el('div', { className: 'item-title', textContent: item?.title ?? row.code }),
        el('div', { className: 'item-meta', textContent: [row.target !== target && named(row.target), info].filter(Boolean).join(' · ') }),
        item?.status === 'Verliehen' && el('span', { className: 'badge', textContent: loanText(item) }),
        state === 'choose' && el('div', { className: 'shelve-choices' }, row.options.map(i => button([i.title, i.volume].filter(Boolean).join(' · '), () => choose(row, [i]))),
          row.sameCode && button(t('sh_all', row.options.length), () => choose(row, row.options)))),
      state === 'moved' && button(t('undo'), () => later(() => undo(row))),
      state === 'failed' && button(t('sh_retry'), () => { row.state = 'wait'; render(); later(() => handle(row)); }),
      state === 'unknown' && button(t('btn_capture_now'), () => { rows = rows.filter(r => r !== row); capture(row.code, row.isProductCode, row.target); }));
  }

  /** One after the other, so that fast scanning keeps its order: shelf, books, next shelf, books. */
  const later = work => { queue = queue.then(work).catch(e => { console.error(e); say(errorText(e), { bad: true }); }).then(render); return queue; };

  function scan(code) {
    const row = { code, state: 'wait', target };
    hush();
    scrollTo(0, 0);
    rows = [row, ...rows].slice(0, MOST);
    render();
    return later(() => { row.target = target; return handle(row); });
  }

  function drop(row) { rows = rows.filter(r => r !== row); }
  function problem(row, state, more = {}) { Object.assign(row, { state, ...more }); alarm(); }

  async function handle(row) {
    try {
      const res = await call('GET', `scan?code=${encodeURIComponent(row.code)}`);
      if (res.kind === 'shelf') { drop(row); return setTarget(res.target); }
      if (!row.target) { drop(row); alarm(); return say(t('sh_first'), { bad: true }); }
      let items = res.items;
      // A typed title, for things without a code.
      const byTitle = !items.length && /\p{L}{3}/u.test(row.code);
      if (byTitle) items = (await call('GET', `items?${new URLSearchParams({ q: row.code, sort: 'title', limit: 8 })}`)).items;
      if (!items.length) return problem(row, 'unknown', { isProductCode: res.isProductCode });
      if (items.length > 1) return problem(row, 'choose', { options: items, sameCode: !byTitle });
      await put(row, items[0]);
    } catch (e) { console.error(e); problem(row, 'failed', { error: errorText(e) }); }
  }

  function setTarget({ location = '', shelf = '' }) {
    if (!location) {
      // "F03" alone: the compartment of the shelf that is open.
      if (!target?.location) { alarm(); return say(t('sh_need_shelf'), { bad: true }); }
      location = target.location;
      const n = /^F(\d+)$/.exec(shelf)?.[1];
      if (n && /^R\d+$/.test(location)) shelf = `${location}F${n.padStart(2, '0')}`;
    }
    target = { location, shelf };
    sessionStorage.setItem('shelveTarget', JSON.stringify(target));
    navigator.vibrate?.(40);
  }

  async function put(row, item) {
    if (item.location === row.target.location && item.shelf === row.target.shelf) {
      const earlier = rows.find(r => r !== row && r.item?.id === item.id && ['moved', 'same', 'recorded'].includes(r.state));
      // Scanned twice: the first one keeps its "undo" and moves up.
      if (earlier) { Object.assign(row, { ...earlier }); drop(earlier); } else Object.assign(row, { item, state: 'same' });
      return;
    }
    const saved = await move(item, row.target);
    rows = rows.filter(r => r === row || r.item?.id !== item.id);
    Object.assign(row, { item: saved, old: item, state: 'moved' });
  }

  function choose(row, items) {
    const parts = items.map(item => ({ code: row.code, state: 'wait', target: row.target, item }));
    rows = rows.flatMap(r => (r === row ? parts : [r]));
    render();
    for (const part of parts) later(async () => {
      try { await put(part, part.item); } catch (e) { console.error(e); problem(part, 'failed', { error: errorText(e) }); }
    });
  }

  async function undo(row) {
    if (row.state !== 'moved') return;
    await move(row.item, row.old);
    drop(row);
    say(t('sh_undone', row.item.title));
  }

  return {
    scan, render,
    /** A thing that was not known yet has been recorded. */
    recorded(item) { rows = [{ code: item.title, item, state: 'recorded', target }, ...rows].slice(0, MOST); render(); },
  };
}
