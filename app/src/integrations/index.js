import { NullLookupProvider } from './lookup-provider.js';
import { NullReviewSink } from './review-sink.js';
export { NullLookupProvider, safeLookup } from './lookup-provider.js';
export { NullReviewSink, safeAddItem } from './review-sink.js';

/** Default integrations: nothing connected. A host app may set window.AugustinusIntegrations = {lookup, review}. */
export function defaultIntegrations(host = {}) {
  return {
    lookup: host.lookup ?? new NullLookupProvider(),
    review: host.review ?? new NullReviewSink(),
  };
}
