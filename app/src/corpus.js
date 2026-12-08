// Corpus loading with an injectable fetch and relative base URL. Results are cached.

export class CorpusError extends Error {
  constructor(message, kind = 'error') { super(message); this.name = 'CorpusError'; this.kind = kind; }
}

export function createCorpus({ fetch: fetchFn = globalThis.fetch?.bind(globalThis), base = 'corpus/' } = {}) {
  const b = base.endsWith('/') ? base : base + '/';
  const cache = new Map();

  async function getJson(rel) {
    const url = b + rel;
    if (!cache.has(url)) {
      const p = (async () => {
        let res;
        try { res = await fetchFn(url); }
        catch (e) { throw new CorpusError(`Network error loading ${rel}`, 'network'); }
        if (res.status === 404) throw new CorpusError(`${rel} not found`, 'missing');
        if (!res.ok) throw new CorpusError(`Failed to load ${rel} (${res.status})`, 'network');
        try { return await res.json(); }
        catch { throw new CorpusError(`${rel} is not valid JSON`, 'invalid'); }
      })();
      cache.set(url, p);
      p.catch(() => cache.delete(url));   // don't cache failures
    }
    return cache.get(url);
  }

  const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');

  async function loadIndex() {
    const idx = await getJson('index.json');
    if (!idx || !Array.isArray(idx.works)) throw new CorpusError('index.json has no works array', 'invalid');
    return idx.works;
  }

  /** Returns the work.json object (plus `_dir`, its path relative to base). */
  async function loadWork(workId) {
    const works = await loadIndex();
    const entry = works.find((w) => w.id === workId);
    if (!entry) throw new CorpusError(`Unknown work "${workId}"`, 'missing');
    const w = await getJson(entry.path);
    if (!w || !Array.isArray(w.books)) throw new CorpusError(`${entry.path} has no books array`, 'invalid');
    return { ...w, _dir: dirOf(entry.path) };
  }

  async function loadBook(workId, bookNo) {
    const w = await loadWork(workId);
    const entry = w.books.find((x) => x.n === bookNo);
    if (!entry) throw new CorpusError(`Work "${workId}" has no book ${bookNo}`, 'missing');
    const data = await getJson(w._dir + entry.file);
    if (!data || !Array.isArray(data.chapters)) throw new CorpusError(`${entry.file} has no chapters`, 'invalid');
    return data;
  }

  async function loadChapter(workId, bookNo, chapterId) {
    const book = await loadBook(workId, bookNo);
    const chapter = book.chapters.find((c) => String(c.n) === String(chapterId));
    if (!chapter) throw new CorpusError(`Book ${bookNo} has no chapter ${chapterId}`, 'missing');
    return { book, chapter };
  }

  const chapterIds = (book) => book.chapters.map((c) => String(c.n));
  async function loadChapterIds(workId, bookNo) { return chapterIds(await loadBook(workId, bookNo)); }

  return { loadIndex, loadWork, loadBook, loadChapter, loadChapterIds, chapterIds };
}
