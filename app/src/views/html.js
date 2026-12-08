// Tiny HTML-string helpers. ALL dynamic text must pass through esc() (or the html`` tag).
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => MAP[c]);

/** Marker for already-safe HTML produced by this module's helpers. */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(String(s));

/** Tagged template: interpolations are escaped unless wrapped in raw() or arrays of Safe. */
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => {
    const part = Array.isArray(v) ? v.map(piece).join('') : piece(v);
    out += part + strings[i + 1];
  });
  return new Safe(out);
}
const piece = (v) => (v instanceof Safe ? v.s : esc(v));
