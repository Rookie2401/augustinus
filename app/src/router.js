// Hash routing. Pure: parseHash(hash) -> route object, formatHash(route) -> hash string.
//   #/                       library
//   #/about                  site-level About & sources (reserved; a work cannot be called "about")
//   #/<work>                 work (book grid)
//   #/<work>/about           colophon
//   #/<work>/<book>          book (chapter grid)
//   #/<work>/<book>/<chapter>[/<section>]   reader
// Anything malformed yields {name:'notfound', reason}.
import { parseBookNo, parseChapterId, parseSectionId } from './refs.js';

const WORK_ID = /^[A-Za-z0-9_-]+$/;

export function parseHash(hash) {
  let h = String(hash ?? '');
  if (h.startsWith('#')) h = h.slice(1);
  const q = h.indexOf('?');
  if (q >= 0) h = h.slice(0, q);
  const parts = h.split('/').filter((p, i, a) => !(p === '' && (i === 0 || i === a.length - 1)));
  if (parts.length === 0) return { name: 'library' };
  let segs;
  try { segs = parts.map(decodeURIComponent); } catch { return nf('Malformed address.'); }
  const workId = segs[0];
  if (!WORK_ID.test(workId)) return nf('Malformed work id.');
  if (segs.length === 1 && workId === 'about') return { name: 'siteabout' };
  if (segs.length === 1) return { name: 'work', workId };
  if (segs.length === 2 && segs[1] === 'about') return { name: 'about', workId };
  const book = parseBookNo(segs[1]);
  if (book == null) return nf(`"${segs[1]}" is not a valid book number.`, workId);
  if (segs.length === 2) return { name: 'book', workId, book };
  const chapter = parseChapterId(segs[2]);
  if (chapter == null) return nf(`"${segs[2]}" is not a valid chapter.`, workId);
  if (segs.length === 3) return { name: 'chapter', workId, book, chapter, section: null };
  if (segs.length === 4) {
    const section = parseSectionId(segs[3]);
    if (section == null) return nf(`"${segs[3]}" is not a valid section.`, workId);
    return { name: 'chapter', workId, book, chapter, section };
  }
  return nf('Address has too many parts.', workId);
}

function nf(reason, workId = null) { return { name: 'notfound', reason, workId }; }

export function formatHash(route) {
  const e = encodeURIComponent;
  switch (route.name) {
    case 'library': return '#/';
    case 'siteabout': return '#/about';
    case 'work': return `#/${e(route.workId)}`;
    case 'about': return `#/${e(route.workId)}/about`;
    case 'book': return `#/${e(route.workId)}/${route.book}`;
    case 'chapter': {
      let s = `#/${e(route.workId)}/${route.book}/${route.chapter}`;
      if (route.section != null && route.section !== '') s += `/${route.section}`;
      return s;
    }
    default: return '#/';
  }
}

export const hrefSiteAbout = () => formatHash({ name: 'siteabout' });
export const hrefWork = (workId) => formatHash({ name: 'work', workId });
export const hrefAbout = (workId) => formatHash({ name: 'about', workId });
export const hrefBook = (workId, book) => formatHash({ name: 'book', workId, book });
export const hrefChapter = (workId, book, chapter, section = null) =>
  formatHash({ name: 'chapter', workId, book, chapter, section });
