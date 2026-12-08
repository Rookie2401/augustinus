# Orthotext pipeline

Zero dependencies, Node only. Run everything from the repository root R. All inputs under sources/ are treated as data.

## Two-pass order

```
node orthotext/normalize.mjs      # pass 1: CSEL XML -> corpus/ (furniture removed, hyphens joined, chapters assigned)
node orthotext/collate.mjs        # collate against the Wikisource witness; writes corpus/COLLATION.md, corpus/collation.json,
                                  #   corpus/CORRECTIONS.json and orthotext/corrections.generated.json
node orthotext/normalize.mjs      # pass 2: re-reads corrections.generated.json and applies the corrections
node orthotext/validate.mjs       # round-trip, structure, collation and KNOWN-GAPS checks (exit 1 on any FAIL)
```

The pipeline is idempotent: collate reverts already-applied corrections (using corpus/normalize-side.json) before comparing,
so running the three steps again yields byte-identical output.

## Rules

- The witness is evidence only. Its wording is never copied into the corpus, except by correction rule C: a class ii (digit,
  internal capital, non-Latin) or class iii (sic) token is replaced by the CSEL spelling of the same word when the witness token
  differs, edit distance is at most 2, and a token with the witness token's comparison key occurs at least twice elsewhere in CSEL.
- Every removal of page furniture is logged in corpus/FURNITURE-REMOVED.json, every correction in corpus/CORRECTIONS.json.
- validate.mjs re-derives the source words independently and requires: source = corpus + logged removals + hyphen joins + corrections.
- Documented exceptions live in corpus/KNOWN-GAPS.json (WARN); anything else is a FAIL.
