# Augustinus

Augustine's *Confessiones* and *De civitate Dei* in Latin (CSEL editions): the verified corpus, the pipeline that made it, and the reader published at https://rookie2401.github.io/augustinus/.

**The published reader** (since 2026-12-08) is the Augustinus edition of Biblia, read through GoLearn: every word can be tapped for its meaning and grammar, and, when you sign in with your GoLearn account, what you look up is recorded under your Latin enrolment for review in GoReview. It is built from the go-v0 source (`packages/biblia`, `npm run biblia:build-standalone-augustinus`, which reads the text from this repository's `corpus/`) and committed here as built, in `edition/`; `edition/BUILD.json` names the source commit and the build. Its addresses are `#/read/Conf01/1` … `#/read/Conf13/<chapter>` and `#/read/Civ01/1` … `#/read/Civ22/<chapter>` (book, then chapter). `node edition.mjs` assembles the Pages site from it in `site/` and refuses when the edition's text files were not made from this corpus.

**The first reader** (`app/`, `build.mjs`) is a zero-dependency static reader of the same corpus: vanilla ES modules, hash routing (`#/<work>/<book>/<chapter>[/<section>]`, `#/<work>/about`, site-wide `#/about`), per-work resume in localStorage, no npm dependencies. It was the published site until 2026-12-08 and is kept here; it is no longer deployed.

## Commands

Run from this folder (Node 24).

| Command | What it does |
|---|---|
| `node orthotext/validate.mjs` | Validate `corpus/` against the raw sources in `sources/raw/csel/` (exit 1 on any FAIL) |
| `npm test` | Run the node:test suite (`app/test/*.test.js`) |
| `node edition.mjs` | Assemble the Pages site in `site/` from the published reader in `edition/` (adds `.nojekyll`, `404.html`, `LICENSE-CORPUS.md`, `provenance/`); fails if the edition's text files were not made from this corpus, if any html/css/js has a root-absolute URL, or if `index.html` references a missing file |
| `node build.mjs` | Build the first reader into `dist/` from `app/` + `corpus/` (+ `build-manifest.json`) |
| `node build.mjs --pages` | Build the first reader as a Pages site in `site/` (no longer what is deployed) |
| `node serve.mjs --root dist --port 4173` | Serve a build locally |
| `node serve.mjs --root site --base /augustinus/ --port 4173` | Preview the Pages site mounted at a subpath, as on `https://<user>.github.io/<repo>/` (open `http://127.0.0.1:4173/augustinus/`; the bare prefix redirects; other paths 404) |

## Layout

- `edition/` - the published reader, as built from go-v0 (do not edit by hand; replace it whole with a new build)
- `edition.mjs` - assembles the Pages site from `edition/`
- `app/` - the first reader (`index.html`, `styles.css`, `src/`, `test/`)
- `corpus/` - the Latin texts as JSON plus the change logs (generated; do not edit by hand)
- `orthotext/`, `sources/`, `gather/` - corpus pipeline, raw sources, source/licence notes
- `build.mjs`, `pages.mjs` - build and Pages extras; `serve.mjs` - static server
- `dist/`, `site/` - build output (git-ignored)

## Licence and attribution

The Latin text is adapted from the CSEL digital editions published by Open Greek and Latin (OpenGreekAndLatin/csel-dev, commit `2813e3a52b4206df0324299e5110e5bd0d95cee4`): *Confessiones*, ed. Pius Knöll, CSEL 33 (1896); *De civitate Dei*, ed. Emanuel Hoffmann, CSEL 40 (1899-1900); digitised at the University of Leipzig. It is licensed **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/), and this adaptation is shared under the same licence. The text is corrected OCR and still contains OCR errors; De civitate Dei 1.7 has two places where the digital source lost letters to ink blots, supplied from the print and marked ⟨ ⟩ (`orthotext/supplements.json`). See `site/LICENSE-CORPUS.md` after `node edition.mjs`, the reader's own "Sources and limits" page, `edition/data/la/SOURCES.json` and `gather/PROVENANCE.md`.

**The licence of the application code has not been decided** by the owner; no code licence file is included. The published reader's type is EB Garamond, under the SIL Open Font License 1.1 (`edition/fonts/`).

## Deploying to GitHub Pages

Deployment is **manual**: `.github/workflows/pages.yml` runs only on `workflow_dispatch` (never on push), from the Actions tab, and each run needs the owner's approval. The workflow validates the corpus, runs the tests, assembles `site/` from `edition/` with `node edition.mjs` and deploys it; it needs `sources/raw/csel/` (both XML files, about 5.6 MB) committed, because `orthotext/validate.mjs` reads them. `sources/raw/wikisource/` is not needed.

To publish a new build of the reader: build it in go-v0 with the Repository service's address (`BIBLIA_SERVICE_URL=https://go-v0.onrender.com npm run biblia:build-standalone-augustinus`), replace `edition/` with `packages/biblia/dist-standalone-augustinus`, write `edition/BUILD.json`, run `node edition.mjs` and `npm test`, commit naming the go-v0 source commit and the build id, push, and run the workflow.

Note for Git Bash on Windows: it rewrites arguments that look like POSIX paths, so `--base /augustinus/` arrives as `C:/Program Files/Git/augustinus/` (and is rejected). Prefix the command with `MSYS_NO_PATHCONV=1`, or use PowerShell.
