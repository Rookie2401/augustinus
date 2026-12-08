import { html } from './html.js';
import { safeUrl } from './about.js';
import { renderEditionLine } from './chrome.js';

/** Files shipped in site/provenance/ by `node build.mjs --pages` (relative to the page, never root-absolute). */
export const PROVENANCE_FILES = [
  ['REPORT.md', 'Corpus report (structure, decisions, gaps)'],
  ['COLLATION.md', 'Collation against the second witness'],
  ['CORRECTIONS.json', 'Every OCR correction applied'],
  ['CORRECTIONS-REJECTED.json', 'Candidate corrections that were rejected'],
  ['FURNITURE-REMOVED.json', 'Apparatus, page and line furniture removed'],
  ['KNOWN-GAPS.json', 'Documented gaps and inferences'],
  ['PROVENANCE.md', 'Source and licence facts'],
];
export const provenanceHref = (name) => `provenance/${name}`;

/** "Owner/repo" shorthand (as in work.json) -> GitHub URL pinned to the commit; full URLs pass through safeUrl. */
export function sourceRepoUrl(source = {}) {
  const repo = String(source.repo ?? '');
  if (/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    const base = `https://github.com/${repo}`;
    return /^[0-9a-f]{7,40}$/i.test(source.commit ?? '') ? `${base}/tree/${source.commit}` : base;
  }
  return safeUrl(repo);
}

function renderWorkFacts(work) {
  const s = work.source || {};
  const lic = safeUrl(s.licenceUrl);
  const repoUrl = sourceRepoUrl(s);
  return html`<section class="card work-facts" lang="en">
    <h2 lang="la">${work.title}</h2>
    <dl>
      <dt>Edition</dt><dd>${renderEditionLine(work)}</dd>
      <dt>Source repository</dt><dd>${repoUrl ? html`<a href="${repoUrl}" rel="noopener noreferrer">${s.repo}</a>` : (s.repo ?? '')}</dd>
      <dt>Commit</dt><dd><code class="hash">${s.commit}</code></dd>
      <dt>Source file</dt><dd><code>${s.file}</code></dd>
      <dt>Licence</dt><dd>${lic ? html`<a href="${lic}" rel="license noopener noreferrer">${s.licence}</a>` : s.licence}</dd>
      <dt>Modifications</dt><dd>${work.modifications ?? 'Not stated.'}</dd>
    </dl>
  </section>`;
}

export function renderSiteAbout(works) {
  return html`<section class="screen site-about">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="#/">Library</a><span class="sep" aria-hidden="true">/</span><span aria-current="page">About &amp; sources</span></nav>
  <h1>About &amp; sources</h1>
  <p>The Latin text shown here is adapted from the digital CSEL editions published by Open Greek and Latin (digitised at the University of Leipzig). It is licensed
  <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license noopener noreferrer">CC BY-SA 4.0</a>; this adaptation is shared under the same licence.</p>
  ${works.length ? works.map(renderWorkFacts) : html`<p class="muted">No works could be loaded.</p>`}
  <h2>Known limitations</h2>
  <ul>
    <li>The text is corrected OCR of the printed editions. It is not a proofread transcription and still contains OCR errors.</li>
    <li>De civitate Dei 1.7 has two gaps caused by an ink blot on the scanned page (not lacunae in the edition): the scan shows only &ldquo;e mirabiliter&rdquo; and &ldquo;isitabo&rdquo;. The lost letters are supplied in angle brackets, &ldquo;⟨ill⟩e&rdquo; and &ldquo;⟨V⟩isitabo&rdquo;, from Dombart&rsquo;s Teubner edition; see the provenance record.</li>
    <li>Apparatus, footnotes, page and line numbers were removed; chapter and section numbering follows the source markup.</li>
  </ul>
  <h2>Provenance files</h2>
  <p class="muted small">Logs of every change made to the source text (included in the published site).</p>
  <ul class="provenance">${PROVENANCE_FILES.map(([f, label]) => html`<li><a href="${provenanceHref(f)}">${f}</a> <span class="muted">&mdash; ${label}</span></li>`)}</ul>
  <p class="muted">The licence of the application code itself has not yet been decided by its owner.</p>
</section>`;
}
