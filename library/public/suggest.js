// Which genre fits an entry, judging by what similar entries have.

/** The most frequent genre per key, if most entries agree. */
function majority(rows, keyOf) {
  const all = new Map();
  for (const r of rows) {
    const key = keyOf(r);
    if (!key) continue;
    const n = all.get(key) ?? new Map();
    n.set(r.genre, (n.get(r.genre) ?? 0) + (r.n ?? 1));
    all.set(key, n);
  }
  return key => {
    const n = all.get(key);
    if (!n) return '';
    const [[best, count]] = [...n].sort((a, b) => b[1] - a[1]);
    return count * 2 > [...n.values()].reduce((a, b) => a + b) ? best : '';
  };
}
const series = i => i.series && `${i.category}\n${i.series.toLowerCase()}`;
const author = i => i.author && `${i.category}\n${i.author.toLowerCase()}`;

/**
 * items: entries without a genre; online: Map id -> genre from the catalogue; known: rows { category, author, series, genre, n }.
 * The own collection's series comes first, then the catalogue, then the same author. Returns Map id -> { genre, why }.
 */
export function suggestions(items, online, known, vague = []) {
  known = known.filter(k => !vague.includes(k.genre));
  const sure = [...known, ...items.filter(i => online.get(i.id)).map(i => ({ ...i, genre: online.get(i.id), n: 1 }))];
  const own = majority(known, series), bySeries = majority(sure, series), byAuthor = majority(sure, author);
  return new Map(items.map(i => {
    const tries = [['series', own(series(i))], ['catalogue', online.get(i.id)], ['series', bySeries(series(i))], ['author', byAuthor(author(i))]];
    const [why, genre] = tries.find(([, g]) => g) ?? ['', ''];
    return [i.id, { genre, why }];
  }));
}
