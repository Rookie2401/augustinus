import test from 'node:test';
import assert from 'node:assert/strict';
import { NullLookupProvider, safeLookup, NullReviewSink, safeAddItem, defaultIntegrations } from '../src/integrations/index.js';

test('NullLookupProvider is unavailable', async () => assert.deepEqual(await new NullLookupProvider().lookup('deus'), { status: 'unavailable' }));
test('safeLookup passes good results and degrades bad ones', async () => {
  assert.deepEqual(await safeLookup({ lookup: async () => ({ status: 'found', entries: [{ gloss: 'x' }] }) }, 'k'), { status: 'found', entries: [{ gloss: 'x' }] });
  assert.deepEqual(await safeLookup({ lookup: async () => ({ status: 'not-found' }) }, 'k'), { status: 'not-found' });
  assert.deepEqual(await safeLookup({ lookup: async () => ({ status: 'found' }) }, 'k'), { status: 'found', entries: [] });
  assert.equal((await safeLookup({ lookup: async () => { throw new Error('x'); } }, 'k')).status, 'unavailable');
  assert.equal((await safeLookup({ lookup: async () => ({ status: 'weird' }) }, 'k')).status, 'unavailable');
  assert.equal((await safeLookup({ lookup: async () => null }, 'k')).status, 'unavailable');
});
test('NullReviewSink is unavailable and refuses items', async () => {
  const s = new NullReviewSink(); assert.equal(s.isAvailable(), false);
  assert.equal((await s.addItem({})).ok, false); assert.equal((await safeAddItem(s, {})).ok, false);
});
test('safeAddItem forwards when available and survives throws', async () => {
  let got; const ok = { isAvailable: () => true, addItem: async (i) => { got = i; return { ok: true }; } };
  assert.deepEqual(await safeAddItem(ok, { key: 'k' }), { ok: true }); assert.deepEqual(got, { key: 'k' });
  assert.equal((await safeAddItem({ isAvailable: () => true, addItem: async () => { throw new Error('x'); } }, {})).ok, false);
  assert.equal((await safeAddItem({ isAvailable: () => true, addItem: async () => 5 }, {})).ok, false);
});
test('defaultIntegrations uses host overrides', () => {
  const d = defaultIntegrations(); assert.ok(d.lookup instanceof NullLookupProvider); assert.ok(d.review instanceof NullReviewSink);
  const l = { lookup() {} }; assert.equal(defaultIntegrations({ lookup: l }).lookup, l);
});
