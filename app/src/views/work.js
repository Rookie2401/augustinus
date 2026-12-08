import { html } from './html.js';
import { hrefBook, hrefChapter, hrefAbout } from '../router.js';
import { renderCrumbs, workCrumbs, renderEditionLine } from './chrome.js';
import { formatCitation } from '../refs.js';

export function renderWork(work, resume = null) {
  return html`<section class="screen work">
  ${renderCrumbs(workCrumbs(work))}
  <h1>${work.title}</h1>
  <p class="author">${work.author}</p>
  <p class="edition muted">${renderEditionLine(work)}</p>
  <p class="actions">
    ${resume ? html`<a class="btn primary" data-action="resume" href="${hrefChapter(work.id, resume.book, resume.chapter, resume.section)}">Resume (${formatCitation(resume)})</a>` : ''}
    <a class="btn" href="${hrefAbout(work.id)}">About this edition</a>
  </p>
  <h2 class="visually-hidden">Books</h2>
  <ol class="grid books">${work.books.map((b) => html`<li><a class="tile" href="${hrefBook(work.id, b.n)}" title="${b.title ?? ''}"><span class="num">${b.n}</span><span class="sub">${b.chapters} ch.</span></a></li>`)}</ol>
</section>`;
}
