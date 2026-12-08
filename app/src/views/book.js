import { html } from './html.js';
import { hrefChapter } from '../router.js';
import { renderCrumbs, workCrumbs } from './chrome.js';
import { chapterLabel } from '../refs.js';

export function renderBook(work, book) {
  return html`<section class="screen book">
  ${renderCrumbs(workCrumbs(work, [{ label: `Book ${book.book}` }]))}
  <h1>Book ${book.book}</h1>
  ${book.title ? html`<p class="muted">${book.title}</p>` : ''}
  <h2 class="visually-hidden">Chapters</h2>
  <ol class="grid chapters">${book.chapters.map((c) => html`<li><a class="tile ${c.n === 'pr' ? 'wide' : ''}" href="${hrefChapter(work.id, book.book, String(c.n))}"><span class="num">${chapterLabel(String(c.n))}</span></a></li>`)}</ol>
</section>`;
}
