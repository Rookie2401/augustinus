# Augustinus

A zero-dependency, static web reader for Augustine's *Confessiones* and *De civitate Dei* (Latin, CSEL editions). Vanilla ES modules, hash routing (`#/<work>/<book>/<chapter>[/<section>]`, `#/<work>/about`, site-wide `#/about`), per-work resume in localStorage. No npm dependencies.

## Commands

Run from this folder (Node 24).

| Command | What it does |
|---|---|
| `node orthotext/validate.mjs` | Validate `corpus/` against the raw sources in `sources/raw/csel/` (exit 1 on any FAIL) |
| `npm test` | Run the node:test suite (`app/test/*.test.js`) |
| `node build.mjs` | Build `dist/` from `app/` + `corpus/` (+ `build-manifest.json`) |
| `node build.mjs --pages` | Build the GitHub Pages site in `site/` (adds `.nojekyll`, `404.html`, `LICENSE-CORPUS.md`, `ATTRIBUTION.md`, `provenance/`) and fail if any html/css/js has a root-absolute URL or `index.html` references a missing file |
| `node serve.mjs --root dist --port 4173` | Serve a build locally |
| `node serve.mjs --root site --base /augustinus/ --port 4173` | Preview the Pages site mounted at a subpath, as on `https://<user>.github.io/<repo>/` (open `http://127.0.0.1:4173/augustinus/`; the bare prefix redirects; other paths 404) |

## Layout

- `app/` - the reader (`index.html`, `styles.css`, `src/`, `test/`)
- `corpus/` - the Latin texts as JSON plus the change logs (generated; do not edit by hand)
- `orthotext/`, `sources/`, `gather/` - corpus pipeline, raw sources, source/licence notes
- `build.mjs`, `pages.mjs` - build and Pages extras; `serve.mjs` - static server
- `dist/`, `site/` - build output (git-ignored)

## Licence and attribution

The Latin text is adapted from the CSEL digital editions published by Open Greek and Latin (OpenGreekAndLatin/csel-dev, commit `2813e3a52b4206df0324299e5110e5bd0d95cee4`): *Confessiones*, ed. Pius Knöll, CSEL 33 (1896); *De civitate Dei*, ed. Emanuel Hoffmann, CSEL 40 (1899-1900); digitised at the University of Leipzig. It is licensed **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/), and this adaptation is shared under the same licence. The text is corrected OCR and still contains OCR errors; De civitate Dei 1.7 has two lacunae. See `site/LICENSE-CORPUS.md` and `site/ATTRIBUTION.md` after a Pages build, and `gather/PROVENANCE.md`.

**The licence of the application code has not been decided** by the owner; no code licence file is included.

## Deploying to GitHub Pages

Deployment is **manual and not yet approved**. Nothing is published, no remote is configured, and `.github/workflows/pages.yml` runs only on `workflow_dispatch` (never on push). When approved: push the repository, enable Pages with source "GitHub Actions", then run the workflow from the Actions tab. The workflow validates the corpus, runs the tests, builds `site/` and deploys it; it therefore needs `sources/raw/csel/` (both XML files, about 5.6 MB) committed, because `orthotext/validate.mjs` reads them. `sources/raw/wikisource/` is not needed by validate or the build.

Note for Git Bash on Windows: it rewrites arguments that look like POSIX paths, so `--base /augustinus/` arrives as `C:/Program Files/Git/augustinus/` (and is rejected). Prefix the command with `MSYS_NO_PATHCONV=1`, or use PowerShell.
