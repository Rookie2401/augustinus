// Tokenisation and lookup-key normalisation for Latin text.
//
// KEY NORMALISATION RULE (normalizeKey):
//   1. Unicode NFD, drop combining marks (macrons, accents, breves, diaeresis).
//   2. Lowercase.
//   3. Expand ligatures: ae/oe from the single characters (ae, oe ligatures), and
//      the long s becomes s.
//   4. Remove everything that is not a letter a-z (punctuation, apostrophes, digits, hyphens).
//   5. Map consonantal/vocalic variants onto ONE canonical form:
//        v -> u    (so "uiuit" and "vivit" both become "uiuit")
//        j -> i    (so "iustus" and "justus" both become "iustus")
//      The canonical key therefore uses only u and i. It is a LOOKUP KEY, not a spelling.
//   Examples: "Vivit," -> "uiuit"; "Jūstus" -> "iustus"; "Cælum" -> "caelum".
//   Non-Latin letters (e.g. Greek) are left as lowercase letters unchanged.

/** Matches a run of letters (any script) with combining marks; internal apostrophes are NOT included. */
// Editorial supplement brackets (⟨ ⟩) inside a word stay part of it, so "⟨ill⟩e" is one word with key "ille".
const WORD_RE = /[\p{L}\p{M}⟨⟩]*[\p{L}\p{M}][\p{L}\p{M}⟨⟩]*/gu;

export function normalizeKey(surface) {
  let s = String(surface ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  s = s.replace(/\u00e6/g, 'ae').replace(/\u0153/g, 'oe').replace(/\u017f/g, 's');
  s = s.replace(/[^\p{L}]+/gu, '');
  return s.replace(/v/g, 'u').replace(/j/g, 'i');
}

/**
 * Split text into tokens: [{type:'word'|'text', value}], preserving every character,
 * so concatenating all values reproduces the input exactly.
 */
export function tokenize(text) {
  const out = [];
  const s = String(text ?? '');
  let last = 0;
  for (const m of s.matchAll(WORD_RE)) {
    if (m.index > last) out.push({ type: 'text', value: s.slice(last, m.index) });
    out.push({ type: 'word', value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ type: 'text', value: s.slice(last) });
  return out;
}
