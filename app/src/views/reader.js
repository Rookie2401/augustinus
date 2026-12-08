import { html, raw } from './html.js';
const raw_selected = raw('selected');
import { tokenize } from '../tokenize.js';
import { hrefChapter } from '../router.js';
import { chapterLabel, formatCitation } from '../refs.js';
import { renderCrumbs, workCrumbs } from './chrome.js';

/** Section text -> paragraphs (split on \n) with each Latin word wrapped in a tappable span. */
export function renderText(text) {
  return raw(String(text ?? '').split('\n').map((line) =>
    html`<p>${tokenize(line).map((t) => t.type === 'word'
      ? html`<span class="w" role="button" tabindex="0">${t.value}</span>` : t.value)}</p>`).join(''));
}

export function renderSection(sec) {
  const numbered = sec.n != null && sec.n !== '';
  return html`<div class="sec ${numbered ? '' : 'nonum'}" data-ref="${sec.ref}" data-section="${numbered ? sec.n : ''}">
    <span class="secno" aria-hidden="${numbered ? 'false' : 'true'}">${numbered ? sec.n : ''}</span>
    <div class="stext" lang="la">${renderText(sec.text)}</div></div>`;
}

function navLink(cls, label, work, target) {
  return target
    ? html`<a class="btn ${cls}" rel="${cls}" href="${hrefChapter(work.id, target.book, target.chapter)}">${label}</a>`
    : html`<span class="btn disabled ${cls}" aria-disabled="true">${label}</span>`;
}

/**
 * @param {object} p
 * @param {object} p.work   work.json
 * @param {object} p.book   book data
 * @param {object} p.chapter chapter object
 * @param {{book,chapter}|null} p.prev
 * @param {{book,chapter}|null} p.next
 */
export function renderReader({ work, book, chapter, prev, next }) {
  const cid = String(chapter.n);
  const title = `${work.title} ${book.book}.${cid === 'pr' ? 'Praefatio' : cid}`;
  const picker = html`<form class="picker" aria-label="Go to">
    <label>Book <select data-pick="book">${work.books.map((b) => html`<option value="${b.n}" ${b.n === book.book ? raw_selected : ''}>${b.n}</option>`)}</select></label>
    <label>Chapter <select data-pick="chapter">${book.chapters.map((c) => html`<option value="${String(c.n)}" ${String(c.n) === cid ? raw_selected : ''}>${chapterLabel(String(c.n))}</option>`)}</select></label>
  </form>`;
  const controls = (pos) => html`<div class="pager ${pos}">${navLink('prev', '\u2039 Previous', work, prev)}${navLink('next', 'Next \u203a', work, next)}</div>`;
  return html`<article class="screen reader" data-work="${work.id}" data-book="${book.book}" data-chapter="${cid}" aria-label="${title}">
  ${renderCrumbs(workCrumbs(work, [{ label: `Book ${book.book}`, href: `#/${encodeURIComponent(work.id)}/${book.book}` }, { label: chapterLabel(cid) }]))}
  <div class="toolbar">${picker}${controls('top')}</div>
  <header class="chapter-head">
    <p class="cite">${formatCitation({ book: book.book, chapter: cid })}</p>
    <h1>${cid === 'pr' ? 'Praefatio' : `Caput ${cid}`}</h1>
    ${chapter.heading ? html`<p class="heading" lang="la">${chapter.heading}</p>` : ''}
  </header>
  <div class="text" lang="la">${chapter.sections.map(renderSection)}</div>
  ${controls('bottom')}
</article>`;
}

