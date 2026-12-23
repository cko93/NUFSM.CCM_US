# CLAUDE.md — NUFSM CCM Ultrasound Curriculum

## Project overview

Point-of-care ultrasound (POCUS) curriculum for critical care medicine fellows, built as an **Astro static site with React 19 islands and Astryx Neutral components**, with lessons authored in **MDX**. 9 standalone modules (display numbers 01–09) covering cardiac windows through shock/arrest integration, each with embedded GIF/AVIF clips, integration cases, and a quiz. Display numbers do **not** match source filenames — see the mapping table in `roadmap.md`.

The site moved off Quarto at the 2026-12-15 cutover. MDX under `site/src/content/` is the only authoring source. The Quarto sources and the generated `docs/` folder were removed from `main` in PR 8; they survive only in the tagged rollback snapshot (see "Hosting, release and rollback").

**Root:** `C:\Users\codyk\Projects\GitHub\NUFSM.CCM_US`
**Live site:** https://cko93.github.io/NUFSM.CCM_US/

---

## File layout

```
site/                      # Astro project — run all npm commands here
  astro.config.mjs         # base /NUFSM.CCM_US, physical .html routes, build-time gates
  src/content/
    modules/<stem>.mdx     # the 9 lessons (stems below)
    credits.mdx            # canonical attribution source, organized by module
    about.mdx
    anchors/<stem>.json    # published heading/quiz/TOC IDs — bookmark contract
    anchors/credits.json
    content-baseline.json  # reviewed per-module media/figure/quiz counts and quiz IDs
    review-links.json      # reviewed cross-module "Review:" links
    published-inventory.json        # rollback snapshot record + dispositions for old URLs
    rollback-baseline.sha256.txt    # exact per-file manifest of the Quarto rollback snapshot
  src/components/lesson/   # Clip, Figure, Callout, CaseCard, Quiz/QuizItem/Question/Answer, ...
  src/lib/modules.ts       # module manifest: display number, stem, title, order
  src/pages/               # curriculum routes plus case-logbook.astro and competency-dashboard.astro
  src/lib/logbook/, src/lib/registry/  # framework-free app logic (test:logbook, test:registry)
  public/                  # static files copied as-is (no apps)
  scripts/                 # check, measure, credits, parity and rollback gates
  fixtures/                # CaseCard regression fixture
modules/
  gifs/                    # ALL clips live here — flat folder, no subfolders
  images/                  # SVG probe placement diagrams and other stills
cloudflare-worker/         # Worker + D1 schema + mock-api.py (quiz, chat, logbook/registry API)
reviews/                   # historical clinical content review records — keep
.github/workflows/         # site-ci.yml (PR/push checks), deploy-pages.yml (gated Pages deploy)
```

Lesson stems: `01-windows` (display 01), `02-lv` (02), `03-rv` (03), `04-pericardium` (04), `05-ivc` (05), `08-lung` (06), `09-abdominal` (07), `10-dvt` (08), `06-integration` (09).

Stems are leftovers from the old 11-module build (valves `07` and procedural `11` were dropped); do not renumber them — published URLs (`modules/<stem>.html`), bookmarks, anchors, the chatbot's `MODULE:XX` paths and cross-references depend on the current names.

---

## Editing lessons

1. Open `site/src/content/modules/<stem>.mdx` for the display module. Edit prose in Markdown and copy a nearby component pattern for clips, figures, callouts, cases and quiz items.
2. **Headings keep their published IDs.** A heading gets its legacy ID by matching the depth and text recorded in `src/content/anchors/<stem>.json`. To rename a heading, change its `text` in that file in the same PR and keep its `id`. Never drop a published ID: the build fails on any missing heading, TOC or quiz anchor.
3. Link to another module with `<ModuleLink>` or its `modules/<stem>.html#<id>` URL — never a `.qmd` path.
4. Run the checks below, then review the page at phone and desktop widths, including anchors, references and media. Include a faculty reviewer when a change affects clinical meaning.

## Embedding clips and stills

Use the lesson components — never raw `<img>` tags or Markdown image syntax. They emit real dimensions, lazy loading, URL encoding, playback controls and the credit link.

```mdx
<Clip file="exact filename.gif" alt="What the clip teaches" credit="m02-anterior-wall" />
<Figure file="plax-landmarks.svg" alt="What the diagram teaches" credit="m01-plax-landmarks" maxWidth={500} />
<Figure directory="gifs" file="Abnormal EPSS M-mode.png" alt="What the still shows" credit="m02-epss" />
```

- Accepted formats: **GIF** (primary, via `<Clip>`) and **AVIF** (when the source exists only in that format). Stills (PNG, JPG, SVG, AVIF) use `<Figure>`; `<Figure>` defaults to `modules/images/`.
- `file` is the exact filename in `modules/gifs/` or `modules/images/`: keep spaces, case, `+`, em dashes and other Unicode literally. The build copies the flat folders to the same public paths.
- `credit` is the `id` of the matching row in `credits.mdx`. A few original M01 probe diagrams have no individual row and omit `credit`; every clip needs one.
- Normal acquisition clips are **intentionally duplicated** across Modules 1, 2, and 3 so each module is self-contained.

---

## Media attribution workflow

`site/src/content/credits.mdx` is the sole source of truth for media attribution. No external tracking sheet is required.

1. Confirm the media title, contributor or author, source URL, and license or permission status.
2. Add or update the row under the correct module table in `credits.mdx`: a stable `id` (`mNN-short-name`) and `data-files` listing every filename the row credits (`|`-separated).
3. Embed the media with that `credit` ID in the same change, and run `npm run build` and `npm run check:credits`. The build fails if a clip links to a missing row or a row that does not list its file.

Existing clips without confirmed metadata read "Contributor pending" on the credits page (see `roadmap.md` for the current unresolved count). New media should have a complete credits row when embedded.

Primary clip source: [The POCUS Atlas](https://www.thepocusatlas.com).

---

## Quiz blocks

Each module ends with a quiz. Keep each question and its authored answer together in one `<QuizItem id="mNN-qK">` with one `<Question>` and one `<Answer>`; match the existing style. Existing answers carry `legacyId="callout-N"` (their published disclosure anchor) — keep it. Quiz feedback (`QuizFeedback.tsx`) and the POCUS assistant chat (`ChatAssistant.tsx`) post to the production Worker. Do not change their behavior without `npm run test:quiz` / `npm run test:chat`, and never test against the production Worker (intercept `fetch`, or build with `PUBLIC_WORKER_ORIGIN=http://localhost:<port>` and a fixture).

Adding or removing media or quiz items changes the counts in `src/content/content-baseline.json`. Run `npm run snapshot:counts` and include the baseline change in the same PR so the reviewer sees it.

---

## Commands (run in `site/`)

| Command | Checks |
| --- | --- |
| `npm run dev` | Local editing server at `/NUFSM.CCM_US/` |
| `npm run check` | Counts vs `content-baseline.json`, exact asset filenames and dimensions, `astro check` |
| `npm run build` | Astro build plus Pagefind; the build itself fails on lost anchors, broken lesson links, media/alt/credit/quiz errors or Northwestern text |
| `npm run measure` | Render-blocking CSS and JS budgets |
| `npm run check:modules` | Re-runs the per-module build gate; writes reading-order text to `site/.astro/pilot/` for reviewing diffs |
| `npm run check:credits` | Credits rows, IDs, pending labels and clip-to-row matching |
| `npm run test:progress` / `test:quiz` / `test:chat` | Device progress, quiz feedback and chat |
| `npm run check:case` | CaseCard fixture |
| `npm run check:parity` | Routes, legacy app copies, Pagefind pages, internal links, and every URL the Quarto site published (`-- --release` adds the owner sign-off gates) |
| `npm run check:rollback` | The tagged rollback snapshot still matches its recorded digest (needs the tag fetched) |
| `npm run count:content` / `snapshot:counts` | Print / deliberately update the reviewed counts |

CI (`site-ci.yml`) runs the full suite on Ubuntu and Windows for every PR and push that touches `site/`, `modules/`, the apps or the workflows.

---

## Hosting, release and rollback

- **Hosting:** GitHub Pages at the same URL, published by GitHub Actions (`deploy-pages.yml`). Every push to `main` builds, runs the full check suite, uploads the artifact and records its SHA-256, then **waits at the `github-pages` environment gate** for the owner's approval. Compare the digest (and the downloadable preview artifact) before approving. Manual releases use `workflow_dispatch` with `mode=release` and an immutable `ref` (40-character SHA or `refs/tags/<tag>`).
- **Rollback:** the last Quarto build is preserved at tag `rollback-quarto-pr0-2026-12-15` (its `docs/` Git-blob SHA-256 is `38664eb8d4f49495683782cf4c2ce94e926d1d088924ddd0351f55687e5231cc`, 138 files). First reject any push-triggered run waiting at the gate and hold merges to `main`. Then dispatch from `main`:
  ```
  gh workflow run deploy-pages.yml --ref main -f mode=rollback -f ref=refs/tags/rollback-quarto-pr0-2026-12-15 -f expected_rollback_sha256=38664eb8d4f49495683782cf4c2ce94e926d1d088924ddd0351f55687e5231cc
  ```
  and approve the gate. Never move or delete the rollback tag, the release tags (`release-astro-2026-12-15`) or the frozen QMD tag (`qmd-freeze-2026-12-15`).

---

## Key decisions (do not reverse without good reason)

| Topic | Decision |
|---|---|
| Site framework | Astro static output, React 19 islands, Astryx Neutral 0.7.16; no Northwestern name in site text, metadata or figures |
| Authoring | MDX in `site/src/content/` is the only source; Quarto retired (PR 8) |
| Clip format | GIF primary; AVIF accepted |
| Clip embedding | `<Clip>` / `<Figure>` components with exact filenames — never raw `<img>` or Markdown images |
| Clip storage | `modules/gifs/` flat folder (stills and diagrams in `modules/images/`) |
| Normal clips | Duplicated across M1/M2/M3 intentionally |
| Integration case clips | Text-only placeholder until scenario-matched clip is sourced — never use a mismatched clip |
| Module 4 scope | Constrictive pericarditis is **out of scope** (the orphaned constrictive GIFs were deleted 2026-07-09) |
| Probe placement diagrams | Custom SVGs only (not photos) — Module 01 (`01-windows.mdx`) |
| Published URLs | Keep `/NUFSM.CCM_US/`, `modules/<stem>.html`, legacy anchors and `nufsm-*` storage keys |
| Hosting | GitHub Pages via the gated Actions workflow; rollback from the tagged Quarto snapshot |
| Git LFS | Not yet implemented; revisit if GIF total exceeds ~500 MB (about 123 MB as of 2026-12-20) |

---

## Outstanding work (summary)

See `roadmap.md` for the full breakdown. Top priorities:

- **2 integration cases intentionally use text placeholders** — M09 Case 5 and M06 Case 4. The latter avoids an unverified static/dynamic bronchogram claim (2026-09-14).
- Resolve the 53 "Contributor pending" clip rows and 3 unrecorded rows in credits (missing per-clip contributor metadata)
- Clinical references are present in display Modules 01–06 and 09; finish the remaining standalone reference sections.
- Phase 2 of the redesign: Logbook and Registry rebuilds, the M02 click-to-play clip pilot, and redrawn diagrams.

### Open case clips

**M06 Case 4 (fever, hypoxemia, and static bronchograms):** The previous PLAPS loop was withdrawn on 2026-09-14 because it was not verified to demonstrate static bronchograms. Keep the complete text-based case until a faculty-reviewed, scenario-matched static-bronchogram cine is sourced, credited, and embedded.

**M09 Case 5 (post-surgical, won't wean):**

Source: a post-surgical loop with a small effusion and mildly weak LV — hard to find cleanly on The POCUS Atlas; OK to leave the text placeholder until a good match turns up. When sourced:

1. Save as `M9 Case 5 Post-surgical — small effusion mild LV dysfunction.gif` in `modules/gifs/`
2. Add a row with its contributor, source URL, and license or permission status to the Module 9 table in `site/src/content/credits.mdx`, for example `<tr id="m09-case-5" data-files="M9 Case 5 Post-surgical — small effusion mild LV dysfunction.gif">`
3. In `site/src/content/modules/06-integration.mdx`, replace the `Loops for interpretation — post-surgical windows` callout under Case 5 with:

```mdx
<Clip file="M9 Case 5 Post-surgical — small effusion mild LV dysfunction.gif" alt="Post-surgical windows: small anterior effusion with mildly reduced LV function" credit="m09-case-5" />
```

4. Run `npm run snapshot:counts` (M09 media 5 → 6) and the full check suite.

### Soft-gap clip upgrades (a clip is embedded, but a better match exists)

| Where | Embedded now | Ideal replacement/addition |
|---|---|---|
| M04 Case 2 (cancer-associated effusion) | Large effusion without visible RV collapse; replaced 2026-08-31 | Current clip retained; suspected malignant involvement is not a confirmed fluid diagnosis |
| M05 Case 2 (congested CHF) | Plethoric IVC only | Add hepatic-vein/portal-vein PW Doppler waveform clips (not on the Atlas IVC page) |
| M06 Case 4 (ICU fever/hypoxia) | Text-based case with supplied static-bronchogram findings; unverified clip withdrawn 2026-09-14 | Faculty-verified *static* air-bronchogram cine; retain the text case until sourced |
| M08 Case 3 (catheter-associated DVT) | Generic partially-compressible CFV clip | Explicitly-labeled catheter-associated DVT |

- ~~Scan logbook for fellows~~ done — `case-logbook.html` + `competency-dashboard.html` (Astro pages with React islands, at their original URLs) are backed by the Cloudflare Worker's `/api` (D1 database `pocus-logbook`). Fellows sign in with PD-issued access codes (generated in the registry roster); faculty signs in with the `FACULTY_CODE` worker secret. Proctored counts flow live from logbook to registry. One-time deployment steps are in `cloudflare-worker/worker.js` header; `mock-api.py` mocks the API locally for testing. Fellow data lives only in D1 — never commit it here, and keep real fellow or patient data out of test fixtures and artifacts.
- ~~Decide hosting platform~~ done — GitHub Pages at https://cko93.github.io/NUFSM.CCM_US/, built and published by GitHub Actions since the 2026-12-15 cutover (originally deployed from `docs/` 2026-06-12). The Worker's `ALLOWED_ORIGIN` (a Cloudflare dashboard variable, exact string match) is `https://cko93.github.io` since 2026-12-20; it must stay equal to the Pages origin.

---

## After completing any work

Always update `roadmap.md` to reflect what was done:
- Check off completed items (`- [ ]` → `- [x]`)
- Move newly embedded clips from the "Missing clips" table to the "What's done" section
- Update the rough clip count totals if they change (and `content-baseline.json` via `npm run snapshot:counts`)

---

## Do not

- Change the flat `modules/gifs/` structure — the asset inventory, public URLs and every `<Clip>`/`<Figure>` depend on it
- Embed clips with raw `<img>` tags or Markdown image syntax — use `<Clip>` / `<Figure>`
- Embed integration case clips without a scenario-matched source
- Add media to a module without adding or updating its attribution row in `credits.mdx`
- Rename lesson stems, drop a published anchor ID, or reintroduce `.qmd` sources or a committed `docs/` folder
- Move or delete the rollback, release or QMD-freeze tags
- Send test traffic to the production Worker
