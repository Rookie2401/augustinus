import { html, raw } from './html.js';
import { hrefWork, hrefBook, hrefAbout } from '../router.js';

/** Breadcrumb trail: Library / Work / Book N. crumbs = [{label, href?}] */
export function renderCrumbs(crumbs) {
  return html`<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map((c, i) =>
    c.href && i < crumbs.length - 1
      ? html`<a href="${c.href}">${c.label}</a><span class="sep" aria-hidden="true">/</span>`
      : html`<span aria-current="page">${c.label}</span>`)}</nav>`;
}

export function workCrumbs(work, extra = []) {
  return [{ label: 'Library', href: '#/' }, { label: work.title, href: hrefWork(work.id) }, ...extra];
}

export function renderEditionLine(work) {
  const e = work.edition || {};
  const bits = [e.editor, e.series && (e.volume ? `${e.series} ${e.volume}` : e.series), e.publisher, e.year].filter(Boolean);
  return bits.join(', ');
}

export { hrefWork, hrefBook, hrefAbout, raw };
