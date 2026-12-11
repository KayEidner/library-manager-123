// JSON and CSV export, used by the scanner and the smartphone page.
import { $, EXTRA, call, fieldLabel, t } from './common.js';

const FIELDS = ['category', 'barcode', 'externalCode', 'title', 'subtitle', 'author', 'publisher', 'year', 'edition', 'tags', 'genre', 'pages', 'language', 'location', 'shelf', 'format', 'status', 'loanedTo', 'loanedDate', 'condition', 'rating', 'estimatedValue', 'date', 'notes', 'description', 'completed', ...EXTRA, 'room'];

async function everything() {
  const all = new Map();
  for (let offset = 0; ; offset += 200) {
    const res = await call('GET', `items?sort=newest&limit=200&offset=${offset}`);
    for (const i of res.items) all.set(i.id, i);
    if (!res.items.length || offset + 200 >= res.total) return [...all.values()];
  }
}

function download(content, type, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
const today = () => new Date().toLocaleDateString('sv');

async function photoData(url) {
  const res = await fetch(url, { redirect: 'manual' });
  if (!res.ok) throw new Error(res.status);
  const blob = await res.blob();
  return new Promise((done, bad) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = bad; r.readAsDataURL(blob); });
}

async function exportJson(items, say) {
  let missing = 0;
  const out = [];
  for (const item of items) {
    let image = '';
    if (item.photo) {
      try { image = await photoData(item.photo); } catch { missing++; image = item.photo.startsWith('https://') ? item.photo : ''; }
    }
    const images = [];
    for (const url of item.photos ?? []) try { images.push(await photoData(url)); } catch { missing++; }
    out.push({ id: /^\d{1,15}$/.test(item.id) ? Number(item.id) : item.id, ...Object.fromEntries(FIELDS.map(f => [f, item[f]])), image, ...(images.length && { images }) });
  }
  download(JSON.stringify(out, null, 2), 'application/json', `sammlung_backup_${today()}.json`);
  if (missing) say(t('export_photos_missing', missing), { bad: true });
}

function exportCsv(items) {
  // A leading apostrophe keeps Excel from running text such as "=..." as a formula.
  const cell = v => `"${String(v ?? '').replace(/^[=+\-@\t]/, "'$&").replace(/"/g, '""')}"`;
  const rows = [[t('csv_header'), ...['completed', ...EXTRA, 'room'].map(f => cell(fieldLabel(f)))].join(','), ...items.map(i => FIELDS.map(f => cell(i[f])).join(','))];
  download('\ufeff' + rows.join('\r\n'), 'text/csv;charset=utf-8', `sammlung_export_${today()}.csv`);
}

/** Connects the export buttons in the menu. */
export function startExports(say, fail) {
  const connect = (id, work) => {
    $(id).onclick = async () => {
      $(id).disabled = true;
      say(t('exporting'));
      try {
        const items = await everything();
        if (!items.length) return say(t('alert_no_data'), { bad: true });
        await work(items, say);
      } catch (e) { fail(e); } finally { $(id).disabled = false; }
    };
  };
  connect('t_btn_json_export', exportJson);
  connect('t_btn_csv_export', exportCsv);
}
