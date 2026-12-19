import { HttpError } from './http.js';
import { ask, clean } from './fetching.js';
import { codeKey } from './codes.js';
import { fold } from './text.js';
import { genreOf } from './genre.js';

const LANGUAGES = { ger: 'de', deu: 'de', eng: 'en', fre: 'fr', fra: 'fr', spa: 'es', ita: 'it', jpn: 'ja', chi: 'zh', zho: 'zh' };

const decode = s => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  .replace(/[\u0098\u009c]/g, '') // marks around "Die", "Der" ... for sorting
  .normalize('NFC').trim();

/** Reads the books from a German National Library answer (MARC21-XML). */
function dnbBooks(xml) {
  const books = [];
  for (const [, record] of xml.matchAll(/<record [^>]*type="Bibliographic"[^>]*>([\s\S]*?)<\/record>/g)) {
    const all = {};
    for (const [, tag, body] of record.matchAll(/<datafield tag="(\d{3})"[^>]*>([\s\S]*?)<\/datafield>/g)) {
      const sub = {};
      for (const [, c, v] of body.matchAll(/<subfield code="(.)">([\s\S]*?)<\/subfield>/g)) (sub[c] ??= []).push(decode(v));
      (all[tag] ??= []).push(sub);
    }
    const first = (tag, c) => all[tag]?.find(f => f[c])?.[c][0] ?? '';
    const numbers = all['020'] ?? [];
    const title = all['245']?.[0];
    if (!title?.a) continue;

    const people = [...(all['100'] ?? []), ...(all['700'] ?? [])].filter(f => !f['4'] || f['4'].includes('aut')).map(f => f.a?.[0]).filter(Boolean)
      .map(name => name.split(', ').reverse().join(' '));
    const binding = numbers.map(f => f.c?.[0] ?? '').join(' ');
    // A multi-volume work, or a series with a small volume number. Larger ones are only the publisher's numbering ("Rororo 27079").
    const part = title.p && /\d{1,2}/.exec(title.n?.[0] ?? '')?.[0];
    const series = part ? { a: title.a, v: [part] } : all['490']?.find(f => f.a && /^\D*\d{1,2}\D*$/.test(f.v?.[0] ?? ''));
    const every = (tags, c) => tags.flatMap(tag => all[tag] ?? []).flatMap(f => f[c] ?? []);
    const fields = clean({
      genre: genreOf(every(['082', '083'], 'a'), every(['655', '650', '653', '689'], 'a')),
      series: series?.a[0],
      volume: series && /\d+/.exec(series.v[0])[0],
      title: [title.a[0], ...(title.n ?? []), ...(title.p ?? [])].map(x => x.replace(/\.$/, '')).join('. '),
      subtitle: title.b?.[0],
      author: [...new Set(people)].join(', '),
      publisher: first('264', 'b') || first('260', 'b'),
      year: /\d{4}/.exec(first('264', 'c') || first('260', 'c'))?.[0],
      edition: first('250', 'a'),
      pages: /(\d+)\s*(?:S\.|Seiten|ungezählte Seiten)/.exec(first('300', 'a'))?.[1],
      language: [...new Set((all['041'] ?? []).flatMap(f => f.a ?? []).map(l => LANGUAGES[l]).filter(Boolean))].join(', '),
      format: /\b(kart|br)\b|brosch|softcover|paperback/i.test(binding) ? 'Softcover' : /\b(gb|geb|pp)\b|hardcover|fest geb|leinen|lw\.|leder|ldr\.|pappbd/i.test(binding) ? 'Hardcover' : '',
    });
    const isbns = numbers.flatMap(f => f.a ?? []).map(codeKey);
    // Position 35 of field 008 holds the language of the text; field 338 says whether it is a printed volume.
    const language = /<controlfield tag="008">.{35}(.{3})/.exec(record)?.[1];
    const printed = !all['338'] || all['338'].some(f => f.b?.includes('nc'));
    books.push({ fields, isbns, printed, german: language === 'ger' || (all['041'] ?? []).some(f => f.a?.includes('ger')) });
  }
  return books;
}

export const parseDnb = (xml, isbn) => dnbBooks(xml).find(b => b.isbns.includes(isbn))?.fields ?? null;

/** The hits for a title search: printed books, German ones first, then those without an ISBN. */
export function bookHits(xml) {
  return dnbBooks(xml).filter(b => b.printed)
    .sort((a, b) => b.german - a.german || (a.isbns.length > 0) - (b.isbns.length > 0))
    .slice(0, 15).map(({ fields, isbns }) => ({
      source: 'Deutsche Nationalbibliothek', title: fields.title, cover: '', fields,
      info: [fields.author, fields.publisher, fields.year, fields.edition, isbns.length ? 'ISBN' : ''].filter(Boolean).join(' · '),
    }));
}

/** Old books without an ISBN: search by title, and by author and year if known. */
export async function searchBooks({ title, author, year }) {
  const words = s => s.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const [tit, per] = [words(title), words(author)];
  if (!tit) return { title: '', hits: [] };
  const when = /^\d{4}$/.test(year) ? ` and jhr=${year}` : '';
  const ask1 = async query => {
    const xml = await ask(`https://services.dnb.de/sru/dnb?${new URLSearchParams({ version: '1.1', operation: 'searchRetrieve', recordSchema: 'MARC21-xml', maximumRecords: '30', query: `${query}${when} and mat=books sortby jhr/sort.ascending` })}`);
    return { title, total: Number(/numberOfRecords>(\d+)/.exec(xml)?.[1] ?? 0), hits: bookHits(xml) };
  };
  const exact = `tit all "${tit}"${per ? ` and per all "${per}"` : ''}`;
  // German books first, then any language.
  const fromDnb = async () => { const german = await ask1(`${exact} and spr=ger`); return german.hits.length ? german : ask1(exact); };
  const answers = await Promise.allSettled([fromDnb(), openLibraryTitles(tit, per)]);
  for (const a of answers) if (a.status === 'rejected') console.error('book search', a.reason.message);
  if (answers.every(a => a.status === 'rejected')) throw new HttpError(502, 'lookup_failed');
  const [de, ol] = answers.map(a => a.value);
  const hits = [...(de?.hits ?? []), ...(ol ?? [])];
  if (hits.length) return { title, total: (de?.total ?? 0) + (ol?.length ?? 0), hits: closestFirst(hits, tit).slice(0, 18) };
  // Nothing: the words anywhere in the record.
  return ask1(`woe all "${[tit, per].filter(Boolean).join(' ')}"`).catch(e => { console.error('book search', e.message); return { title, total: 0, hits: [] }; });
}

/** Titles that contain all typed words come first, so "The Hobbit" lists English books before "Der Hobbit". */
export function closestFirst(hits, typed) {
  const words = fold(typed).split(' ');
  const fits = h => words.every(w => fold(h.title).includes(w));
  return [...hits].sort((a, b) => fits(b) - fits(a));
}

async function openLibraryTitles(title, author) {
  const p = new URLSearchParams({ title, ...(author && { author }), limit: '6', fields: 'title,subtitle,author_name,first_publish_year,cover_i' });
  return openLibraryHits(JSON.parse(await ask(`https://openlibrary.org/search.json?${p}`)));
}
/** Open Library describes the work, not the edition. Its year is that of the first edition, so it is only shown. */
export const openLibraryHits = data => (data.docs ?? []).filter(d => d.title).map(d => ({
  source: 'Open Library', title: d.title, info: [(d.author_name ?? []).slice(0, 2).join(', '), d.first_publish_year].filter(Boolean).join(' · '),
  cover: d.cover_i > 0 ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : '',
  fields: clean({ title: d.title, subtitle: d.subtitle, author: (d.author_name ?? []).slice(0, 2).join(', ') }),
}));

async function dnb(isbn) {
  const q = new URLSearchParams({ version: '1.1', operation: 'searchRetrieve', recordSchema: 'MARC21-xml', maximumRecords: '5', query: `NUM=${isbn}` });
  return parseDnb(await ask(`https://services.dnb.de/sru/dnb?${q}`), isbn);
}

async function openLibrary(isbn) {
  const book = JSON.parse(await ask(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`))[`ISBN:${isbn}`];
  if (!book) return null;
  const names = list => (list ?? []).map(x => x.name).join(', ');
  return clean({
    title: book.title, subtitle: book.subtitle, author: names(book.authors), publisher: names(book.publishers),
    year: /\d{4}/.exec(book.publish_date ?? '')?.[0], pages: book.number_of_pages,
    genre: genreOf([], (book.subjects ?? []).map(x => x.name)), cover: book.cover?.large ?? book.cover?.medium,
  });
}

/** Japanese books, from openBD. */
export function parseOpenBd(data) {
  const b = data?.[0]?.summary;
  if (!b?.title) return null;
  // "村上,春樹,1949-" or "尾田栄一郎／著" becomes the plain name.
  const person = p => {
    const parts = p.split('／')[0].split(',').map(x => x.trim()).filter(x => x && !/^\d{4}/.test(x));
    return /[\u3040-\u30ff\u3400-\u9fff]/.test(p) ? parts.join('') : parts.reverse().join(' ');
  };
  return clean({ title: b.title, author: (b.author ?? '').split(/\s+(?=[^\s]*[,／])/).map(person).filter(Boolean).join(', '), publisher: b.publisher,
    year: /\d{4}/.exec(b.pubdate ?? '')?.[0], language: 'ja', cover: /^https:/.test(b.cover ?? '') ? b.cover : '' });
}
const openBd = async isbn => parseOpenBd(JSON.parse(await ask(`https://api.openbd.jp/v1/get?isbn=${isbn}`)));

/** Book details for an ISBN. The national source (Germany, Japan) comes first, Open Library fills gaps and supplies most covers. */
export async function lookup(code) {
  const isbn = codeKey(code);
  if (!/^\d{13}$/.test(isbn)) throw new HttpError(400, 'not_an_isbn');
  const japanese = isbn.startsWith('9784');
  const answers = await Promise.allSettled([japanese ? openBd(isbn) : dnb(isbn), openLibrary(isbn)]);
  const [own, ol] = answers.map(a => a.value ?? null);
  // "Not found" and "could not ask" are different things.
  if (!own && !ol && answers.some(a => a.status === 'rejected')) throw new HttpError(502, 'lookup_failed');
  const { cover = '', ...fields } = { ...ol, ...own };
  // "Krimi" says more than "Roman".
  if (['Roman', 'Sachbuch'].includes(own?.genre) && ol?.genre && ol.genre !== 'Comic & Manga') fields.genre = ol.genre;
  // Title and subtitle must come from the same source.
  if (own?.title && !own.subtitle) delete fields.subtitle;
  return { found: Boolean(own || ol), sources: [own && (japanese ? 'openBD' : 'Deutsche Nationalbibliothek'), ol && 'Open Library'].filter(Boolean), fields, cover };
}
