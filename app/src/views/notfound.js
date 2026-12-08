import { html } from './html.js';

export function renderNotFound({ reason = '', workId = null, workTitle = null } = {}) {
  return html`<section class="screen notfound" role="alert">
  <h1>Not found</h1>
  <p>${reason || 'That place does not exist in this corpus.'}</p>
  <p class="actions">${workId ? html`<a class="btn" href="#/${encodeURIComponent(workId)}">Back to ${workTitle ?? workId}</a>` : ''}<a class="btn" href="#/">Library</a></p>
</section>`;
}

export function renderError(message) {
  return html`<section class="screen notfound" role="alert"><h1>Something went wrong</h1><p>${message}</p><p class="actions"><a class="btn" href="#/">Library</a></p></section>`;
}
