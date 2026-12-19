const strip = s => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');
const german = s => s.normalize('NFC').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue');

/** For search terms: "Blaubär" becomes "blaubar". */
export const fold = strip;

const SEARCHED = ['title', 'subtitle', 'author', 'publisher', 'year', 'genre', 'tags', 'category', 'description', 'notes', 'location', 'shelf', 'loanedTo',
  'series', 'volume', 'platform', 'kind', 'model', 'era', 'finish', 'melody', 'season', 'seasonPlace', 'acquiredFrom', 'room'];

/** The searchable text of an entry, without barcodes. "Blaubär" is found as blaubär, blaubar and blaubaer. */
export function searchText(item) {
  const text = SEARCHED.map(f => item[f]).filter(Boolean).join(' ');
  const plain = strip(text), spelled = strip(german(text));
  return plain === spelled ? plain : `${plain} ${spelled}`;
}

/** "Ken Follett, Anna Muster" sorts as "follett ken". */
function sortAuthor(author) {
  const words = strip(author.split(',')[0]).trim().split(/\s+/);
  return words.length > 1 ? `${words.at(-1)} ${words.slice(0, -1).join(' ')}` : words[0];
}

/** "Krimi;  Humor, Krimi" becomes "Krimi, Humor". */
export const cleanList = s => [...new Map(s.split(/[,;]/).map(x => x.trim()).filter(Boolean).map(x => [x.toLowerCase(), x])).values()].join(', ');

const padded = s => s.replace(/\d+/g, n => n.padStart(5, '0'));

/** Columns calculated from an entry, for searching and sorting. */
export const derived = item => ({
  search: searchText(item),
  sortTitle: strip(item.title ?? '').replace(/^[^\p{L}\p{N}]+/u, ''),
  // "Wendt & Kühn" is a workshop, not a person with a last name.
  sortAuthor: item.category === 'Volkskunst' ? strip(item.author ?? '') : sortAuthor(item.author ?? ''),
  sortYear: /\d{4}/.exec(item.year ?? '')?.[0] ?? '',
  sortSeries: item.series ? padded(strip(`${item.series} ${item.volume ?? ''}`)) : '',
  // The shelf code R14F03 already contains the location R14.
  sortPlace: padded(strip(item.shelf && item.location && !item.shelf.startsWith(item.location) ? `${item.location} ${item.shelf}` : item.shelf || item.location || '')),
});
