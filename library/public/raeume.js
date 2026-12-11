// Which shelf or box stands in which room.
import { $, byName, call, el, errorText, startLanguages, t } from './common.js';

let data = { places: [], rooms: [] }, timer;
function say(text, bad = false) {
  clearTimeout(timer);
  $('message').textContent = text;
  $('message').className = bad ? 'bad' : '';
  $('message').hidden = false;
  timer = setTimeout(() => { $('message').hidden = true; }, bad ? 10_000 : 3_000);
}

async function save(code, room) {
  try { data = await call('PUT', 'places', { code, room }); say(t('saved')); return true; }
  catch (e) { say(errorText(e), true); return false; }
  finally { render(); }
}

function render() {
  $('rooms').replaceChildren(...data.rooms.sort(byName).map(value => el('option', { value })));
  // Shelves without a room come first, then room by room.
  const rooms = [...new Set(data.places.map(p => p.room))].sort((a, b) => (!a ? -1 : !b ? 1 : byName(a, b)));
  $('places').replaceChildren(...rooms.map(room => el('section', { className: 'card' }, el('h2', { textContent: room ? `🏠 ${room}` : t('no_room') }),
    data.places.filter(p => p.room === room).sort((a, b) => byName(a.code, b.code)).map(p => el('div', { className: 'place-row' },
      el('label', { htmlFor: `room-${p.code}` }, el('strong', { textContent: p.code }), ` (${p.n})`),
      el('input', { id: `room-${p.code}`, value: p.room, placeholder: t('label_room').replace(/\s*[:：]\s*$/, ''), autocomplete: 'off', onchange: e => save(p.code, e.target.value) })))))); 
  for (const n of document.querySelectorAll('.place-row input')) n.setAttribute('list', 'rooms');
}
$('add').onsubmit = async e => {
  e.preventDefault();
  if (await save($('code').value, $('newRoom').value)) { $('code').value = ''; $('code').focus(); }
};

await startLanguages(render);
try { data = await call('GET', 'places'); render(); } catch (e) { say(errorText(e), true); }
