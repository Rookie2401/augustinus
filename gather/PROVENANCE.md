# Orthotext Gather — Augustine, Latin sources

Recorded 2026-12-07. Everything below marked **verified** was checked in this
session against the files in `sources/`; anything marked **background** is
reference knowledge that was not checked against a source here.

## Base texts (the wording the reader shows)

| | Confessiones | De civitate Dei |
|---|---|---|
| Books | 13 | 22 |
| Print edition | Pius Knöll, *Sancti Aureli Augustini Opera* I.1, CSEL 33, Prague/Vienna/Leipzig: Tempsky & Freytag, 1896 | Emanuel Hoffmann (spelled "Emmanuel" in the source's TEI header), *Sancti Aureli Augustini Opera* V.1–2, CSEL 40.1–2, same publishers, 1899–1900 |
| Digital source | `OpenGreekAndLatin/csel-dev`, `data/stoa0040/stoa001/stoa0040.stoa001.opp-lat1.xml` | `OpenGreekAndLatin/csel-dev`, `data/stoa0040/stoa003/stoa0040.stoa003.opp-lat3.xml` |
| CTS URN | `urn:cts:latinLit:stoa0040.stoa001.opp-lat1` | `urn:cts:latinLit:stoa0040.stoa003.opp-lat3` |
| Revision | commit `2813e3a52b4206df0324299e5110e5bd0d95cee4` | same commit |
| SHA-256 | `733d179607989d38524875d65788644aab32114dd76bbd5c0a143ea14911f07c` | `ee65f8941721f4ccb9425ea90412581334c075238102986c9978fda503a716f4` |
| Licence | CC BY-SA 4.0, stated in the file's TEI header | CC BY-SA 4.0, stated in the file's TEI header |

All of the above is **verified** (edition statements and licence are read from
each file's TEI header and the repository's `__cts__.xml`; the repository
itself carries no top-level licence file, so the per-file statement is the
operative one).

Nature of the digital text (**verified**): OCR of the printed volumes,
machine-corrected and encoded as EpiDoc TEI at the University of Leipzig
(2014). It is not a proofread transcription; OCR errors remain in the main
text. The print orthography is kept (consonantal *u*, e.g. `uult`; unassimilated
prefixes, e.g. `adquiescere`).

### Redistribution terms

CC BY-SA 4.0: redistribution and adaptation are allowed, including
commercially, provided that (1) the edition and digital source are credited,
(2) changes are indicated, and (3) adaptations are shared under the same
licence. The normalized corpus in `corpus/` is an adaptation and therefore
CC BY-SA 4.0. The reader's colophon view shows the credit, commit, checksum,
licence link and a statement of changes for each work. The underlying 1896–1900
editions are public domain by age (**background**).

### Canon

Both works are undisputed authentic works of Augustine (**background**;
commonly cited as CPL 251 and CPL 313 — numbers not checked here). The complete
canonical extent is 13 books (Confessiones) and 22 books (De civitate Dei);
both counts are **verified** present in the source.

## Second witness (evidence only — never shown as text)

Latin Wikisource, 13 + 23 pages (Confessiones books; De civitate Dei prologus
and books), fetched with revision ids, timestamps, permalinks and SHA-256 in
`sources/raw/wikisource/manifest.json` (**verified**: 38 entries, all checksums
match). Licence CC BY-SA. Both index pages name thelatinlibrary.com as their
source and state no print edition, so this witness has no documented edition
and is not independent of the Latin Library. It is used only to (a) check
completeness unit by unit, (b) confirm chapter assignment in Confessiones, and
(c) license the correction of tokens that are impossible as Latin print or
flagged `<sic>` in the source. Its wording is never copied into the corpus.

## Sources considered and not used

- **The Latin Library** — complete, but no stated edition and no explicit
  redistribution licence. Rejected as a base text.
- **Perseus `canonical-latinLit`** — **verified** that its Augustine directory
  contains only the Epistulae, neither of these works.
- Modern critical editions (**background**: Skutella/Verheijen for the
  Confessiones, Dombart–Kalb for De civitate Dei, both reprinted in CCSL) are
  the current scholarly standard but no openly licensed, edition-verified
  digital text of them was found in this pass. The CSEL texts are therefore an
  older critical edition, chosen because edition, revision and licence are all
  verifiable.

## Edition variants and how they were reconciled

Full detail with source line numbers: `corpus/REPORT.md`,
`corpus/COLLATION.md`, `corpus/KNOWN-GAPS.json`.

- **Confessiones 6, chapter 16**: the source lacks the 16th chapter marker.
  Chapter 16 is placed at section 26 on the evidence of the printed numeral
  there (OCR "XYI."), and the witness agrees.
- **Confessiones 3.12.21**: the chapter-12 marker sits one word into section
  21; the section is assigned to chapter 12 (witness agrees).
- **Confessiones 12.4–12.5 and four other sections**: section boundaries differ
  between Knöll and the witness; Knöll's are kept.
- **De civitate Dei 14.28 and 17.24**: the source runs these into the previous
  chapter; they are split at their printed "CAPUT" headings.
- **De civitate Dei 8.17–8.19**: the witness divides these chapters differently.
  Hoffmann's division is kept (his chapter headings match his chapter contents)
  including his bracketed alternative marker "[XVII.]" inside 8.17.
- **Four empty unnumbered chapter divisions** (books 4, 7, 10, 13) are
  encoding artefacts after page breaks; dropped, no number consumed.
- **Chapter headings in books 15–22** are taken from the paragraph following
  each printed "CAPUT n" label (pattern-based inference, 189 chapters).

## Known gaps (reported; only 1.7 supplied, in angle brackets)

- **De civitate Dei 1.7**: two gaps where the digital source has an empty
  `<unclear/>`. Checked against the page image on 2026-12-07: they are scan
  damage, not lacunae in Augustine's text or in Hoffmann's edition. An ink
  blot at the top-left of p. 13 of the scanned Harvard copy
  (<https://archive.org/details/corpusscriptoru20wiengoog/page/n43/mode/1up>)
  covers the first letters of lines 1 and 2: line 1 shows only a trailing
  "e" before "mirabiliter temperauit", line 2 begins "isitabo". Hoffmann's
  apparatus for p. 13 records no variant at either place. Dombart's Teubner
  edition (2nd ed., 1877, vol. 1;
  <https://archive.org/details/decivitatedeilib01auguuoft/page/n23/mode/1up>)
  reads "ille frenavit, ille mirabiliter temperavit, qui per prophetam tanto
  ante dixit: Visitabo in virga ..." and the Wikisource witness agrees
  ("ille", "Visitabo"). By the project owner's decision of 2026-12-08 the lost letters are
  supplied as marked editorial supplements, "⟨ill⟩e mirabiliter" and
  "⟨V⟩isitabo" (`orthotext/supplements.json`; logged in
  `corpus/CORRECTIONS.json` with class "supplement"). Everything inside
  ⟨ ⟩ is not legible in the scan; the capital V follows Dombart.
  Separately, the source ends the preceding clause "ille frenauit." with a
  full stop where the print (p. 12, line 29) appears to have a comma.
- **De civitate Dei 18.32–18.46**: present in the base text, but the witness
  lacks these chapters, so they have had no completeness cross-check.
- **OCR errors remain.** 113 tokens were corrected by rule (logged in
  `corpus/CORRECTIONS.json`; 16 rule-generated corrections were rejected on
  review, `corpus/CORRECTIONS-REJECTED.json`). About 2,000 further word-level
  differences from the witness are unreconciled: they mix genuine edition
  variants with OCR damage and cannot be separated without the printed pages.
  Fused and split words, a few stray digits and 13 unjoined line-end hyphens
  also remain as printed in the source.
- Greek words are present in the source in Greek script and are kept, but were
  not collated.

## Adding another work

Add its verified source under `sources/raw/`, extend the work table at the top
of `orthotext/normalize.mjs` (which also writes `corpus/index.json`), then
rerun the pipeline in `orthotext/README.md`; the reader is driven entirely by
that index.
