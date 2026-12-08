# Integration seams

Augustinus ships with **no** dictionary and **no** review backend. Two small
interfaces let a host app plug them in without touching the reader.

## LookupProvider (`lookup-provider.js`)

```js
{ lookup(key: string): Promise<{status:'found', entries:Entry[]}
                              | {status:'not-found'}
                              | {status:'unavailable', reason?:string}> }
```

`key` is the normalised key from `tokenize.js#normalizeKey` (lowercase, no
diacritics/punctuation, `v`->`u`, `j`->`i`). Entries are rendered as plain
escaped text using optional `headword`, `pos`, `gloss` fields. Never return HTML.
The shipped `NullLookupProvider` always answers `unavailable`, which the panel
shows as "Dictionary not connected".

## ReviewSink (`review-sink.js`)

```js
{ isAvailable(): boolean,
  addItem({workId, ref, surface, key, context}): Promise<{ok:boolean, error?:string}> }
```

While `isAvailable()` is false the "Add to review" button is shown disabled with
an explanation. `NullReviewSink` is the default.

## Plugging in real providers

Before `src/main.js` runs, a host page can define:

```html
<script type="module">
  import { myDictionary } from './my-dictionary.js';
  import { myReview } from './my-review.js';
  window.AugustinusIntegrations = { lookup: myDictionary, review: myReview };
</script>
```

(or edit `defaultIntegrations()` in `index.js`). Both objects only need the
methods above; calls are wrapped by `safeLookup` / `safeAddItem`, so a throwing
provider degrades to "unavailable" instead of breaking the reader.
