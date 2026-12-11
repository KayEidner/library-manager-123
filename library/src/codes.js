// Scanned codes: shelf labels, inventory numbers and ISBN/EAN.

function isbn10to13(s) {
  const sum = [...s].reduce((t, c, i) => t + (c === 'X' ? 10 : +c) * (10 - i), 0);
  if (sum % 11) return null;
  const base = '978' + s.slice(0, 9);
  const check = [...base].reduce((t, c, i) => t + +c * (i % 2 ? 3 : 1), 0);
  return base + ((10 - (check % 10)) % 10);
}

/** ISBN-10 and 13, and UPC-12 and EAN-13, give the same key. */
export function codeKey(code) {
  const s = String(code).toUpperCase().replace(/[\s-]/g, '');
  if (/^\d{9}[\dX]$/.test(s)) return isbn10to13(s) ?? s;
  if (/^\d{12}$/.test(s)) return '0' + s;
  return s;
}

export function barcodeKey(code) {
  const s = String(code).trim().toUpperCase();
  return s === 'OHNE-ID' ? '' : s;
}

/** Labels on shelves (R14, REG-1), compartments (R14F03, F03, FACH-3) and boxes (K7, KARTON-7). Otherwise null. */
export function parseShelf(code) {
  const s = String(code).trim().toUpperCase();
  let m;
  if ((m = /^(R\d+)F\d+$/.exec(s))) return { location: m[1], shelf: s };
  if (/^R\d+$/.test(s) || /^REG[\s-]?\d+$/.test(s) || /^K\d{1,3}$/.test(s) || /^KARTON[\s-]?\d+$/.test(s)) return { location: s };
  if (/^F\d+$/.test(s) || /^FACH[\s-]?\d+$/.test(s)) return { shelf: s };
  return null;
}
