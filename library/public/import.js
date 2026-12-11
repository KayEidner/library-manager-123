import { call, el } from './common.js';

const file = document.getElementById('file'), start = document.getElementById('start');
const progress = document.getElementById('progress'), report = document.getElementById('report');
const RESULTS = { added: 'Neu hinzugefügt', unchanged: 'Schon vorhanden', different: 'Schon vorhanden, aber abweichend (nicht geändert)', deleted: 'Früher gelöscht (übersprungen)', invalid: 'Ungültig (übersprungen)' };
const PHOTOS = { copied: 'Foto gespeichert', link: 'Foto nur als Weblink', failed: 'Foto nicht lesbar', none: 'Kein Foto' };

file.onchange = () => { start.disabled = !file.files.length; };
start.onclick = async () => {
  start.disabled = file.disabled = true;
  report.replaceChildren();
  const done = [];
  let total = 0;
  try {
    const list = JSON.parse(await file.files[0].text());
    if (!Array.isArray(list)) throw new Error('Das ist keine Exportdatei der alten App.');
    total = list.length;
    for (let i = 0; i < total; i++) {
      progress.textContent = `${i} von ${total} …`;
      done.push(...(await call('POST', 'import', { items: [list[i]] })).results);
    }
    progress.textContent = `Fertig: ${total} Einträge geprüft.`;
  } catch (e) {
    progress.textContent = `Abgebrochen nach ${done.length} von ${total} Einträgen: ${e.message}. Du kannst dieselbe Datei gefahrlos noch einmal importieren.`;
  }
  const count = (names, key) => Object.entries(names).map(([k, label]) => [label, done.filter(d => d[key] === k).length])
    .filter(([, n]) => n).flatMap(([label, n]) => [el('dt', { textContent: label }), el('dd', { textContent: n })]);
  report.append(el('dl', {}, count(RESULTS, 'result'), count(PHOTOS, 'photo')));
  const check = done.filter(d => ['different', 'deleted', 'invalid'].includes(d.result) || ['link', 'failed'].includes(d.photo) || d.sameCodeAs);
  if (check.length) report.append(el('h2', { textContent: 'Bitte prüfen' }), ...check.map(d => el('div', { className: 'card' }, d.title || d.id,
    el('div', { className: 'sub', textContent: [RESULTS[d.result], PHOTOS[d.photo], d.different?.join(', '), d.sameCodeAs && `gleicher Code wie „${d.sameCodeAs}“`].filter(Boolean).join(' · ') }))));
  start.disabled = file.disabled = false;
};
