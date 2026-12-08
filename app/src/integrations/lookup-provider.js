/**
 * LookupProvider interface (duck-typed):
 *
 *   lookup(key: string): Promise<LookupResult>
 *
 * where key is the normalised key from tokenize.js#normalizeKey, and
 *
 *   LookupResult = { status: 'found',       entries: Entry[] }
 *                | { status: 'not-found' }
 *                | { status: 'unavailable', reason?: string }
 *
 * Entry is opaque to the reader apart from these optional display fields:
 *   { headword?: string, pos?: string, gloss?: string, html?: never }
 * (Entries are rendered as escaped text; providers must not return HTML.)
 */
export const LOOKUP_STATUSES = ['found', 'not-found', 'unavailable'];

export class NullLookupProvider {
  async lookup(_key) { return { status: 'unavailable' }; }
}

/** Defensive wrapper: never throws, always returns a well-formed result. */
export async function safeLookup(provider, key) {
  try {
    const r = await provider.lookup(key);
    if (r && LOOKUP_STATUSES.includes(r.status)) {
      return r.status === 'found' && !Array.isArray(r.entries) ? { status: 'found', entries: [] } : r;
    }
  } catch { /* fall through */ }
  return { status: 'unavailable', reason: 'error' };
}
