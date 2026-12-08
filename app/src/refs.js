// Pure reference helpers: parsing, formatting and prev/next chapter navigation.
// Chapter ids are strings ("1", "2", ... or "pr" for a preface). Book numbers are integers.

const DIGITS = /^[0-9]+$/;

/** Parse a positive integer string ("07" -> 7). Returns null if invalid. */
export function parseBookNo(s) {
  if (typeof s === 'number') return Number.isInteger(s) && s > 0 ? s : null;
  if (typeof s !== 'string' || !DIGITS.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Normalise a chapter id: digits (leading zeros stripped) or "pr" (case-insensitive). null if invalid. */
export function parseChapterId(s) {
  if (typeof s === 'number') s = String(s);
  if (typeof s !== 'string') return null;
  if (s.toLowerCase() === 'pr') return 'pr';
  if (!DIGITS.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
}

/** Normalise a section id (positive integer string). null if invalid. */
export function parseSectionId(s) {
  if (typeof s === 'number') s = String(s);
  if (typeof s !== 'string' || !DIGITS.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
}

/** Human label for a chapter id. */
export function chapterLabel(id) {
  return id === 'pr' ? 'Praefatio' : String(id);
}

/** Short label for chapter in a grid / citation: "pr" stays compact in citations. */
export function formatCitation({ book, chapter, section }) {
  let s = `${book}.${chapter}`;
  if (section != null && section !== '') s += `.${section}`;
  return s;
}

/** Index of chapter id in a list of ids, or -1. */
export function indexOfChapter(ids, id) {
  return ids.indexOf(String(id));
}

/**
 * Neighbours within one book. Returns {prev, next} chapter ids or null at the edges.
 */
export function neighboursWithin(ids, id) {
  const i = indexOfChapter(ids, id);
  if (i < 0) return { prev: null, next: null };
  return { prev: i > 0 ? ids[i - 1] : null, next: i < ids.length - 1 ? ids[i + 1] : null };
}

/**
 * Prev/next across book boundaries.
 * @param {number[]} bookNos ascending list of book numbers in the work
 * @param {number} book current book
 * @param {string[]} ids chapter ids of the current book, in reading order
 * @param {string} chapter current chapter id
 * @param {(bookNo:number)=>Promise<string[]>} loadIds async: chapter ids of another book
 * @returns {Promise<{prev:{book,chapter}|null,next:{book,chapter}|null}>}
 */
export async function adjacentChapters(bookNos, book, ids, chapter, loadIds) {
  const { prev, next } = neighboursWithin(ids, chapter);
  const bi = bookNos.indexOf(book);
  const result = {
    prev: prev != null ? { book, chapter: prev } : null,
    next: next != null ? { book, chapter: next } : null,
  };
  if (bi < 0 || indexOfChapter(ids, chapter) < 0) return result;
  if (!result.prev) {
    for (let j = bi - 1; j >= 0; j--) {          // skip empty books defensively
      const other = await loadIds(bookNos[j]);
      if (other.length) { result.prev = { book: bookNos[j], chapter: other[other.length - 1] }; break; }
    }
  }
  if (!result.next) {
    for (let j = bi + 1; j < bookNos.length; j++) {
      const other = await loadIds(bookNos[j]);
      if (other.length) { result.next = { book: bookNos[j], chapter: other[0] }; break; }
    }
  }
  return result;
}
