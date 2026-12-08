/**
 * ReviewSink interface (duck-typed):
 *
 *   isAvailable(): boolean
 *   addItem({workId, ref, surface, key, context}): Promise<{ok: boolean, error?: string}>
 *
 *     workId   work id, e.g. "confessiones"
 *     ref      citation string, e.g. "1.2.3"
 *     surface  the word as printed
 *     key      normalised lookup key
 *     context  the text of the containing section
 */
export class NullReviewSink {
  isAvailable() { return false; }
  async addItem(_item) { return { ok: false, error: 'Review is not connected.' }; }
}

export async function safeAddItem(sink, item) {
  try {
    if (!sink.isAvailable()) return { ok: false, error: 'Review is not connected.' };
    const r = await sink.addItem(item);
    return r && typeof r.ok === 'boolean' ? r : { ok: false, error: 'Unexpected response.' };
  } catch (e) { return { ok: false, error: 'Review failed.' }; }
}
