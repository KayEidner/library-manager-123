// Which volumes of a series are here, wanted or missing.

const number = i => { const m = /^\D*(\d{1,4})\D*$/.exec(i.volume); return m ? +m[1] : null; };

/** Returns [{ name, category, items, volumes: [{ n, owned, wished }], missing: [n] }] */
export function seriesOverview(items) {
  const groups = Map.groupBy(items, i => `${i.category}\n${i.series.trim().toLowerCase()}`);
  return [...groups.values()].map(list => {
    const volumes = new Map();
    for (const i of list) {
      const n = number(i);
      if (n === null || i.status === 'Aussortiert') continue;
      const v = volumes.get(n) ?? { n, owned: [], wished: [] };
      v[i.status === 'Wunschliste' ? 'wished' : 'owned'].push(i);
      volumes.set(n, v);
    }
    const own = [...volumes.values()].filter(v => v.owned.length).map(v => v.n);
    const most = Math.max(0, ...own);
    // Years, model numbers and the figures of folk art have no gaps that mean anything.
    const counts = list[0].category !== 'Volkskunst' && own.length && Math.min(...own) <= 100 && most <= 300;
    const missing = counts ? Array.from({ length: most }, (_, k) => k + 1).filter(n => !volumes.has(n)) : [];
    return { name: list[0].series, category: list[0].category, items: list, volumes: [...volumes.values()].sort((a, b) => a.n - b.n), missing };
  });
}

/** [1, 2, 3, 5] becomes "1–3, 5". */
export function ranges(numbers) {
  const out = [];
  for (const n of numbers) { const last = out.at(-1); if (last && last[1] === n - 1) last[1] = n; else out.push([n, n]); }
  return out.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`)).join(', ');
}
