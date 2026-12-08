import { html } from './html.js';
import { hrefWork, hrefChapter } from '../router.js';
import { renderEditionLine } from './chrome.js';
import { formatCitation, chapterLabel } from '../refs.js';

/**
 * @param {{entry:{id,title}, work:object|null}[]} items  work is null if its work.json failed to load
 * @param {(workId:string)=>{book,chapter,section}|null} resumeFor
 */
export function renderLibrary(items, resumeFor = () => null) {
  if (!items.length) return html`<section class="screen"><h1>Library</h1><p class="muted">No works available.</p></section>`;
  return html`<section class="screen library">
  <h1>Augustinus</h1>
  <ul class="cards">${items.map(({ entry, work }) => {
    const id = entry.id;
    const r = resumeFor(id);
    const title = work?.title ?? entry.title;
    return html`<li class="card">
      <h2><a href="${hrefWork(id)}">${title}</a></h2>
      ${work ? html`<p class="author">${work.author}</p><p class="edition muted">${renderEditionLine(work)}</p>`
             : html`<p class="muted">Details unavailable.</p>`}
      <p class="actions">
        <a class="btn" href="${hrefWork(id)}">Open</a>
        ${r ? html`<a class="btn primary" data-action="resume" href="${hrefChapter(id, r.book, r.chapter, r.section)}">Resume (${formatCitation(r)}${r.chapter === 'pr' ? ' ' + chapterLabel('pr') : ''})</a>` : ''}
      </p></li>`;
  })}</ul></section>`;
}
