// Per-work resume position store. Storage is injected (anything with getItem/setItem/removeItem),
// and every access is wrapped in try/catch so private mode / quota errors never break reading.
import { parseBookNo, parseChapterId, parseSectionId } from './refs.js';

export const RESUME_PREFIX = 'augustinus.resume.';
export const resumeKey = (workId) => RESUME_PREFIX + workId;

export function createResumeStore(storage, now = () => Date.now()) {
  function get(workId) {
    try {
      const raw = storage?.getItem(resumeKey(workId));
      if (!raw) return null;
      const o = JSON.parse(raw);
      const book = parseBookNo(o?.book);
      const chapter = parseChapterId(o?.chapter);
      if (book == null || chapter == null) return null;
      const section = o.section == null ? null : parseSectionId(o.section);
      return { book, chapter, section, updatedAt: Number.isFinite(o.updatedAt) ? o.updatedAt : 0 };
    } catch { return null; }
  }
  function save(workId, { book, chapter, section = null }) {
    const rec = { book, chapter: String(chapter), section: section == null ? null : String(section), updatedAt: now() };
    try { storage?.setItem(resumeKey(workId), JSON.stringify(rec)); return true; } catch { return false; }
  }
  /** Update only the section for the existing position (no-op if book/chapter differ or none saved). */
  function updateSection(workId, { book, chapter, section }) {
    const cur = get(workId);
    if (!cur || cur.book !== book || cur.chapter !== String(chapter)) return save(workId, { book, chapter, section });
    if (cur.section === (section == null ? null : String(section))) return true;
    return save(workId, { book, chapter, section });
  }
  function clear(workId) {
    try { storage?.removeItem(resumeKey(workId)); return true; } catch { return false; }
  }
  return { get, save, updateSection, clear };
}

/** Safe accessor for window.localStorage (which can throw merely on access). */
export function safeLocalStorage(win) {
  try { const s = win.localStorage; s.getItem('augustinus.probe'); return s; } catch { return null; }
}
