// Browser entry point: wires the pure modules to the DOM. All markup comes from escaped view functions.
import { parseHash } from './router.js';
import { createCorpus, CorpusError } from './corpus.js';
import { createResumeStore, safeLocalStorage } from './resume.js';
import { adjacentChapters, formatCitation } from './refs.js';
import { normalizeKey } from './tokenize.js';
import { defaultIntegrations, safeLookup, safeAddItem } from './integrations/index.js';
import { hrefChapter } from './router.js';
import { renderLibrary } from './views/library.js';
import { renderWork } from './views/work.js';
import { renderBook } from './views/book.js';
import { renderReader } from './views/reader.js';
import { renderAbout } from './views/about.js';
import { renderSiteAbout } from './views/siteabout.js';
import { renderNotFound, renderError } from './views/notfound.js';
import { renderPanel } from './views/panel.js';

export function startApp({ win = window, doc = document } = {}) {
  const app = doc.getElementById('app');
  const panelEl = doc.getElementById('panel');
  const corpus = createCorpus({ fetch: win.fetch.bind(win), base: 'corpus/' });
  const resume = createResumeStore(safeLocalStorage(win));
  const { lookup, review } = defaultIntegrations(win.AugustinusIntegrations);

  let token = 0;          // guards against out-of-order async renders
  let reader = null;      // {workId, book, chapter, prev, next} for the visible chapter
  let currentWord = null;

  const show = (view) => { app.innerHTML = String(view); };

  async function render() {
    const my = ++token;
    closePanel();
    reader = null;
    const route = parseHash(win.location.hash);
    try {
      switch (route.name) {
        case 'library': {
          const entries = await corpus.loadIndex();
          const items = await Promise.all(entries.map(async (entry) => ({ entry, work: await corpus.loadWork(entry.id).catch(() => null) })));
          if (my !== token) return;
          doc.title = 'Augustinus';
          show(renderLibrary(items, (id) => resume.get(id)));
          break;
        }
        case 'siteabout': {
          const entries = await corpus.loadIndex();
          const works = (await Promise.all(entries.map((entry) => corpus.loadWork(entry.id).catch(() => null)))).filter(Boolean);
          if (my !== token) return;
          doc.title = 'About & sources · Augustinus';
          show(renderSiteAbout(works));
          win.scrollTo(0, 0);
          break;
        }
        case 'work': {
          const work = await corpus.loadWork(route.workId);
          if (my !== token) return;
          doc.title = `${work.title} · Augustinus`;
          show(renderWork(work, resume.get(work.id)));
          break;
        }
        case 'about': {
          const work = await corpus.loadWork(route.workId);
          if (my !== token) return;
          doc.title = `About ${work.title} · Augustinus`;
          show(renderAbout(work));
          break;
        }
        case 'book': {
          const [work, book] = await Promise.all([corpus.loadWork(route.workId), corpus.loadBook(route.workId, route.book)]);
          if (my !== token) return;
          doc.title = `${work.title} ${route.book} · Augustinus`;
          show(renderBook(work, book));
          break;
        }
        case 'chapter': {
          const work = await corpus.loadWork(route.workId);
          const { book, chapter } = await corpus.loadChapter(route.workId, route.book, route.chapter);
          const bookNos = work.books.map((b) => b.n).sort((a, b) => a - b);
          const adj = await adjacentChapters(bookNos, book.book, corpus.chapterIds(book), String(chapter.n),
            (n) => corpus.loadChapterIds(route.workId, n));
          if (my !== token) return;
          doc.title = `${work.title} ${formatCitation({ book: book.book, chapter: chapter.n })} · Augustinus`;
          show(renderReader({ work, book, chapter, prev: adj.prev, next: adj.next }));
          reader = { workId: work.id, book: book.book, chapter: String(chapter.n), prev: adj.prev, next: adj.next };
          const target = route.section && app.querySelector(`.sec[data-section="${CSS.escape(route.section)}"]`);
          const first = chapter.sections.find((s) => s.n != null);
          if (route.section && !target) {
            // Unknown section: stay on the chapter, but say so rather than silently ignoring it.
            app.querySelector('.chapter-head')?.insertAdjacentHTML('beforeend', '<p class="notice" role="status">Section not found in this chapter; showing the start.</p>');
          }
          resume.save(work.id, { book: book.book, chapter: String(chapter.n), section: target ? route.section : (first ? first.n : null) });
          if (target) target.scrollIntoView({ block: 'start' }); else win.scrollTo(0, 0);
          break;
        }
        default:
          doc.title = 'Not found · Augustinus';
          show(renderNotFound({ reason: route.reason, workId: route.workId }));
      }
      app.focus({ preventScroll: true });
    } catch (e) {
      if (my !== token) return;
      reader = null;
      if (e instanceof CorpusError && e.kind === 'missing') {
        doc.title = 'Not found · Augustinus';
        show(renderNotFound({ reason: 'That book, chapter or work does not exist in this corpus.', workId: route.workId && route.name !== 'library' && !/^Unknown work/.test(e.message) ? route.workId : null }));
      } else show(renderError(e instanceof CorpusError ? e.message : 'Unexpected error.'));
    }
  }

  // ---- navigation helpers
  const go = (hash) => { if (win.location.hash === hash) render(); else win.location.hash = hash; };

  // ---- scroll tracking -> resume section
  let ticking = false;
  win.addEventListener('scroll', () => {
    if (!reader || ticking) return;
    ticking = true;
    win.requestAnimationFrame(() => {
      ticking = false;
      if (!reader) return;
      const line = win.innerHeight * 0.3;
      let cur = null;
      for (const el of app.querySelectorAll('.sec[data-section]:not([data-section=""])')) {
        if (el.getBoundingClientRect().top <= line) cur = el.dataset.section; else break;
      }
      if (cur == null) cur = app.querySelector('.sec[data-section]:not([data-section=""])')?.dataset.section ?? null;
      resume.updateSection(reader.workId, { book: reader.book, chapter: reader.chapter, section: cur });
    });
  }, { passive: true });

  // ---- word lookup panel
  function closePanel() { doc.body.classList.remove('panel-open'); panelEl.hidden = true; panelEl.innerHTML = ''; currentWord = null; }
  async function openWord(el) {
    const surface = el.textContent;
    const secEl = el.closest('.sec');
    const word = { surface, key: normalizeKey(surface), ref: secEl?.dataset.ref ?? '', context: secEl?.querySelector('.stext')?.textContent ?? surface };
    currentWord = word;
    const rv = { available: review.isAvailable(), note: 'Review app not connected.' };
    panelEl.innerHTML = String(renderPanel(word, null, rv)); panelEl.hidden = false; doc.body.classList.add('panel-open');
    const result = await safeLookup(lookup, word.key);
    if (currentWord === word) panelEl.innerHTML = String(renderPanel(word, result, rv));
  }

  app.addEventListener('click', (e) => { const w = e.target.closest?.('.w'); if (w) openWord(w); });
  app.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('w')) { e.preventDefault(); openWord(e.target); }
  });
  panelEl.addEventListener('click', async (e) => {
    const act = e.target.closest?.('[data-action]')?.dataset.action;
    if (act === 'close-panel') closePanel();
    if (act === 'add-review' && currentWord && reader) {
      const r = await safeAddItem(review, { workId: reader.workId, ref: currentWord.ref, surface: currentWord.surface, key: currentWord.key, context: currentWord.context });
      panelEl.querySelector('.actions')?.insertAdjacentText('beforeend', r.ok ? ' Added.' : ` ${r.error ?? 'Failed.'}`);
    }
  });

  // ---- reference picker
  app.addEventListener('change', async (e) => {
    const kind = e.target.dataset?.pick;
    if (!kind || !reader) return;
    if (kind === 'book') {
      const n = Number(e.target.value);
      try { const ids = await corpus.loadChapterIds(reader.workId, n); go(hrefChapter(reader.workId, n, ids[0])); }
      catch { go(`#/${reader.workId}/${n}`); }
    } else go(hrefChapter(reader.workId, reader.book, e.target.value));
  });

  // ---- keyboard arrows
  win.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closePanel(); return; }
    if (!reader || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const t = e.target;
    if (t?.matches?.('input, textarea, select, [contenteditable]')) return;
    const dest = e.key === 'ArrowLeft' ? reader.prev : e.key === 'ArrowRight' ? reader.next : null;
    if (dest) { e.preventDefault(); go(hrefChapter(reader.workId, dest.book, dest.chapter)); }
  });

  win.addEventListener('hashchange', render);
  render();
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') startApp();
