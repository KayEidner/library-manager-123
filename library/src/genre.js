// Turns what the library catalogues say about a book into one of our genres.

const FACTS = [ // subject group (DDC) -> genre, the first that fits
  [/^641/, 'Kochbuch'], [/^64/, 'Ratgeber'], [/^00[4-6]/, 'Informatik'], [/^(61|79[6-9])/, 'Gesundheit & Sport'], [/^(74|79)/, 'Hobby & Kreatives'],
  [/^7/, 'Kunst & Musik'], [/^91/, 'Reise'], [/^9/, 'Geschichte'], [/^(33|38|65)/, 'Wirtschaft & Beruf'], [/^3/, 'Politik & Gesellschaft'],
  [/^[56]/, 'Natur & Technik'], [/^[0-4]/, 'Sachbuch'],
];
const CRIME = /krimi|thriller|spannung|spionage|detecti|myster(y|ies)|murder|crime|FIC0(22|30|31|50)/i;
const FANTASY = /\bfantasy\b|FIC009/i;
const TOPICS = [ // words -> genre, for books without a subject group
  [/kochbuch|\bcook(ing|book|ery)|rezepte|backen/i, 'Kochbuch'], [/\bSAP\b|software|informatik|programming/i, 'Informatik'],
  [/nutrition|health|fitness|exercise|\bdiet|karate|taekwondo|ernährung/i, 'Gesundheit & Sport'], [/leadership|management|business/i, 'Wirtschaft & Beruf'],
  [/biograph/i, 'Biografie'], [/\bsongs?\b|\bmusic|liederbuch/i, 'Kunst & Musik'], [/deko(ration)?\b|handarbeit|basteln/i, 'Hobby & Kreatives'], [/ratgeber/i, 'Ratgeber'], [/\bhistory\b/i, 'Geschichte'],
];

/** groups: subject groups such as "820", "B" or "K"; words: keywords, trade categories and the like. Returns '' if nothing fits. */
export function genreOf(groups, words) {
  const text = words.join(' | ').replace(/non-?fiction/gi, '');
  const codes = groups.flatMap(g => g.split('/')).filter(Boolean);
  const has = re => re.test(text);
  if (codes.some(c => c.startsWith('741.5')) || has(/\b(comics?|manga|graphic novels?)\b(?!,? cartoon)/i)) return 'Comic & Manga';
  if (codes[0] === 'K' || codes[0] === '07') return has(/jugendb(uch|ücher) ab|\bab 1[2-9]\b|young adult/i) ? 'Jugendbuch' : 'Kinderbuch';
  if (has(/kochbuch/i) || codes[0]?.startsWith('641')) return 'Kochbuch';
  if (codes[0] === '793' && has(FANTASY)) return 'Fantasy';
  const facts = codes.find(c => /^\d{3}/.test(c) && !/^8\d0/.test(c));
  const novel = codes.includes('B') || has(/\bfiction\b|belletristi|\bFIC\d/i);
  if (novel && !facts) {
    if (has(CRIME)) return 'Krimi & Thriller';
    if (has(FANTASY)) return 'Fantasy';
    if (has(/science[ -]fiction|FIC028/i)) return 'Science-Fiction';
    if (has(/juvenile|children'?s/i)) return 'Kinderbuch';
    return 'Roman';
  }
  if (has(/erlebnisbericht|autobiogra|biogra(f|ph)ie/i)) return 'Biografie';
  if (has(/informatik|\bSAP\b/i)) return 'Informatik';
  if (facts) return FACTS.find(([re]) => re.test(facts))?.[1] ?? '';
  if (codes[0] === '50') return 'Gesundheit & Sport'; // the library's subject groups before 2004
  return TOPICS.find(([re]) => has(re))?.[1] ?? '';
}
