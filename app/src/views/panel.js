import { html, raw } from './html.js';

/**
 * Bottom panel for a tapped word.
 * @param {{surface,key,ref}} word
 * @param {{status, entries?}|null} result  null while loading
 * @param {{available:boolean, note?:string}} review
 */
export function renderPanel(word, result, review = { available: false }) {
  let body;
  if (!result) body = html`<p class="muted">Looking up…</p>`;
  else if (result.status === 'found') {
    body = html`<ul class="entries">${(result.entries || []).map((e) => html`<li>
      ${e.headword ? html`<strong>${e.headword}</strong> ` : ''}${e.pos ? html`<em>${e.pos}</em> ` : ''}${e.gloss ?? ''}</li>`)}</ul>`;
  } else if (result.status === 'not-found') body = html`<p>No dictionary entry found.</p>`;
  else body = html`<p class="muted">Dictionary not connected</p>`;
  return html`<div class="panel-inner" role="dialog" aria-label="Word lookup">
  <button class="close" data-action="close-panel" aria-label="Close">\u00d7</button>
  <p class="surface" lang="la">${word.surface}</p>
  <dl class="meta">
    <dt>Lookup key</dt><dd><code>${word.key}</code></dd>
    <dt>Reference</dt><dd>${word.ref}</dd>
  </dl>
  ${body}
  <p class="actions"><button class="btn" data-action="add-review" ${review.available ? '' : raw('disabled aria-disabled="true"')}>Add to review</button>
  ${review.available ? '' : html`<span class="muted small">${review.note ?? 'Review app not connected.'}</span>`}</p>
</div>`;
}
