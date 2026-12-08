import { html } from './html.js';
import { renderCrumbs, workCrumbs } from './chrome.js';

/** Only http(s) URLs become links; anything else is shown as plain text. */
export function safeUrl(u) {
  try { const p = new URL(String(u)); return p.protocol === 'https:' || p.protocol === 'http:' ? p.href : null; }
  catch { return null; }
}

export function renderAbout(work) {
  const e = work.edition || {}; const s = work.source || {};
  const lic = safeUrl(s.licenceUrl);
  const repo = safeUrl(s.repo);
  return html`<section class="screen about">
  ${renderCrumbs(workCrumbs(work, [{ label: 'About' }]))}
  <h1>About this edition</h1>
  <h2>${work.title}</h2>
  <p>${work.author}</p>
  <dl>
    <dt>Edition</dt><dd>${[e.editor, e.series, e.volume && `vol. ${e.volume}`, e.publisher, e.year].filter(Boolean).join(', ')}</dd>
    <dt>Source repository</dt><dd>${repo ? html`<a href="${repo}" rel="noopener noreferrer">${s.repo}</a>` : (s.repo ?? '')}</dd>
    <dt>Commit</dt><dd><code>${s.commit}</code></dd>
    <dt>Source file</dt><dd><code>${s.file}</code></dd>
    <dt>Source SHA-256</dt><dd><code class="hash">${s.sha256}</code></dd>
    <dt>Licence</dt><dd>${lic ? html`<a href="${lic}" rel="license noopener noreferrer">${s.licence}</a>` : s.licence}</dd>
  </dl>
  ${work.modifications ? html`<h3>Changes from the source</h3><p>${work.modifications}</p>` : ''}
  <p class="muted">The text is reproduced under the licence above. If you reuse it, you must credit the edition and source named here and share adaptations under the same licence.</p>
</section>`;
}
