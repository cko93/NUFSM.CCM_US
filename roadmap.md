# NUFSM CCM Ultrasound Curriculum — Roadmap

---

## 1. What's done

### Site structure
- [x] Astro + Astryx redesign live at https://cko93.github.io/NUFSM.CCM_US/ (cutover 2026-12-15): Astro static output with React 19 islands and Astryx Neutral, System/Light/Dark theme, sticky navigation with module TOCs, Pagefind search, device-only Mark complete / Resume, Home/About/Credits pages, and the React/Astryx quiz feedback and POCUS assistant chat over the existing Worker endpoints. Same URLs, legacy heading/quiz anchors and `nufsm-*` storage keys.
- [x] Lessons authored in MDX (`site/src/content/modules/<stem>.mdx`); `site/src/content/credits.mdx` is the canonical attribution table organized by module; `about.mdx` holds the About page.
- [x] All 9 modules linked in navigation, the home page and prev/next sequence links.
- [x] Quarto retired from `main` (PR 8, 2026-12-20): `_quarto.yml`, `index.qmd`, `about.qmd`, `credits.qmd`, `modules/*.qmd`, `quiz-widget.html`, `chatbot-widget.html`, `styles.css`, the `.quarto/` cache and the generated `docs/` folder removed. They remain restorable from tag `rollback-quarto-pr0-2026-12-15` (published build) and `qmd-freeze-2026-12-15` (frozen QMD sources).
- *Historical (2026-06 to 2026-12):* the site was a Quarto project (`_quarto.yml` navbar, `index.qmd`, `credits.qmd`, `modules/*.qmd`) rendered into the committed `docs/` folder.

### Module content (written)

- [x] Modules 01–05: all 17 adversarial-review findings remediated across teaching text, cases, quizzes, references, and the new PLAX landmark schematic; related Integration statements synchronized. See `reviews/modules-01-05-content-review-2026-09-14.md` (2026-09-14).
- [x] Module 06 lung ultrasound: all 12 adversarial-review findings remediated; BLUE profiles, acquisition, cases, quiz, references, and the related DVT/Integration statements were rebuilt or synchronized. The unverified Case 4 cine was withdrawn in favor of an explicit text case pending a faculty-verified static-bronchogram loop. See `reviews/lung-ultrasound-content-review-2026-09-14.md` (2026-09-14).
- [x] Module 05 quiz revised to six case-based reasoning questions covering fluid responsiveness versus tolerance, congestive AKI, discordant Doppler trends, incomplete studies, and ventilator effects; explanatory answers added (2026-09-06).

> **Restructured to 9 modules.** The site now ships **9 modules** (display numbers 01–09). The earlier *Basic Valve Assessment* and *Procedural Guidance* modules (from the old "modules 7–11" build) were dropped/consolidated. Display numbers no longer match the source filenames — the mapping is below.

| Display | Title | Source file (`site/src/content/`) | Published page |
|---|---|---|---|
| Module 01 | Windows & Image Acquisition | `modules/01-windows.mdx` | `modules/01-windows.html` |
| Module 02 | Left Ventricular Function | `modules/02-lv.mdx` | `modules/02-lv.html` |
| Module 03 | Right Ventricular Function | `modules/03-rv.mdx` | `modules/03-rv.html` |
| Module 04 | Pericardium | `modules/04-pericardium.mdx` | `modules/04-pericardium.html` |
| Module 05 | IVC & Volume Status | `modules/05-ivc.mdx` | `modules/05-ivc.html` |
| Module 06 | Lung Ultrasound | `modules/08-lung.mdx` | `modules/08-lung.html` |
| Module 07 | Abdominal Ultrasound | `modules/09-abdominal.mdx` | `modules/09-abdominal.html` |
| Module 08 | Vascular / DVT | `modules/10-dvt.mdx` | `modules/10-dvt.html` |
| Module 09 | Shock & Arrest Integration | `modules/06-integration.mdx` | `modules/06-integration.html` |

The display order lives in `site/src/lib/modules.ts`. Stems keep their old-build numbers so published URLs and anchors never change.

- [x] **01 Windows & Acquisition** — four windows, machine setup, normal anatomy, normal variants, quiz
- [x] **02 Left Ventricular Function** — systolic dysfunction, RWMA, Takotsubo, cardiogenic shock, quiz
- [x] **03 Right Ventricular Function** — RV strain, D-sign, McConnell's sign, TAPSE, PE, ARDS cor pulmonale, quiz
- [x] **04 Pericardium** — completed 2026-08-31: acquisition clips filled, effusion sizing and mimics tightened, tamponade/Doppler caveats expanded, cases and quiz updated to current guidance, constriction explicitly scoped out, references added
- [x] **05 IVC & Volume Status** — completed 2026-09-04: four-vessel VExUS acquisition and grading, corrected hepatic systolic reversal and fluid-responsiveness claims, updated four cases and six-question quiz, references and POCUS 101 guided-practice links
- [x] **06 Lung Ultrasound** — B-lines, effusion, pneumothorax, consolidation, BLUE protocol, quiz
- [x] **07 Abdominal Ultrasound** — FAST, free fluid grading, bladder volume, hydronephrosis, ruptured ectopic, quiz
- [x] **08 Vascular / DVT** — two-point compression, augmentation, catheter-associated DVT, quiz
- [x] **09 Shock & Arrest Integration** — 4-question framework, hemodynamic phenotypes, complex integration cases, quiz

### Visual assets
- [x] Module 05: three original SVG waveform illustrations comparing normal, mild, and severe hepatic, portal, and intrarenal venous patterns; added captions and credits (2026-09-04).
- [x] Probe placement SVG diagrams (×4) for Module 01: subcostal, PLAX, PSAX (with rotation arrow), apical 4C — chest wall redrawn with life-like shading (skin gradients, pec contours, clavicle ridges, nipples on MCL, umbilicus)
- [x] **127 media references from `modules/gifs/` (125 GIF clips, plus the M02 EPSS PNG still and the M04 mitral inflow AVIF), 21 figure references from `modules/images/`, and 49 quiz pairs currently embedded** (`site/src/content/content-baseline.json`, verified 2026-12-25), by display module: 01=9, 02=24, 03=21, 04=15, 05=8, 06 Lung=8, 07 Abdominal=23, 08 DVT=11, 09 Integration=8. Module 06 Case 4 and Module 09 Case 5 intentionally use text-based interpretation callouts until scenario-matched loops are sourced.
- [x] Module 07 (Abdominal) & Module 08 (DVT) teaching/acquisition GIFs (16 new POCUS Atlas clips + local reuses) and Module 09 mixed-shock paired clips + pre-/post-pericardiocentesis serial-exam GIF embedded across MDX and `credits.mdx`; remaining non-Atlas DVT/post-op placeholders converted to clean teaching callouts (2026-12-25).
- [x] Original PLAX-landmark and lung-survey SVG teaching diagrams added, credited, rendered, and checked at desktop/mobile widths (2026-09-14).
- [x] Normal acquisition clips intentionally duplicated across Modules 01, 02, 03 for module self-containment — learner can study each module standalone
- [x] Media attribution maintained directly in `credits.mdx` (transferred from `credits.qmd` at cutover), with contributor names, source links, and license notes where available. Each row has a stable `id` and `data-files`; the build checks every clip's credit link against its row.
- [x] Module 02 integration cases (1–4) — all loops embedded
- [x] Module 03 Case 2 (submassive PE) — loops embedded
- [x] Module 04 PLAX/subcostal effusion variants and normal mitral inflow Doppler (AVIF) — embedded
- [x] Module 04 annotated epicardial fat-pad PLAX still — embedded from Bronshteyn et al. under CC BY 4.0 (2026-08-31)
- [x] Module 04 duplicate chronic and loculated effusion GIF embeds and redundant files removed (2026-08-31)
- [x] Module 04 Case 2 large effusion without visible chamber collapse — replaced the swinging-heart clip with a CC BY 4.0 POCUS Journal PLAX loop and added its attribution to `credits.qmd` (2026-08-31)
- [ ] 53 credit rows read "Contributor pending" (formerly flagged `*`), plus 3 unrecorded rows (M01 RV inflow, M02 normal PSAX, M02 coronary territories) — missing individual contributor metadata, to be resolved. Includes the 32 integration-case clips added 2026-07-06, credited to their POCUS Atlas galleries but without per-clip contributor names yet.

### Video resources
- [x] **18 external teaching resource link-out cards** across all nine modules. Most are full-length lectures from the University of Utah Echo & Perioperative Ultrasound FoCUS program; Module 4 adds focused resources from Yale School of Medicine and ACEP. Rendered as `<ResourceLink>` rows (originally `.lecture-card` blocks styled in `styles.css`) and linked out rather than hosted. Attribution is maintained in `credits.mdx`.
- [x] Module 5: POCUS 101 VExUS tutorial selected for acquisition videos and waveform examples; external resource card and attribution added (2026-09-04).
- [ ] Utah has a `FoCUS for Valve Disease` lecture with no corresponding module — add if a valve module is created

---

## 2. Outstanding

### Clips — integration case slots

**26 of the 28 integration-case slots are embedded.** Module 06 Case 4 intentionally reverted to a text-based case on 2026-09-14 because its prior loop was not verified to show the decisive static bronchograms. Embedded clips are credited in `credits.mdx` (some contributors remain "Contributor pending").

- [x] 03 RV (`03-rv.mdx`) — Cases 1, 3, 4
- [x] 04 Pericardium (`04-pericardium.mdx`) — Cases 1–6
- [x] 05 IVC (`05-ivc.mdx`) — Cases 1–4 *(Case 4 reuses the Module 2 myocarditis clip for the reduced-EF LV)*
- [x] 06 Lung (`08-lung.mdx`) — Cases 1–3; Case 4 is an explicit text case pending a verified matching cine
- [x] 07 Abdominal (`09-abdominal.mdx`) — Cases 1–4
- [x] 08 Vascular / DVT (`10-dvt.mdx`) — Cases 1–3
- [x] 09 Integration (`06-integration.mdx`) — Cases 1, 3, 4

**Still open (2 clips):**
- [ ] **M06 Case 4** — faculty-verified consolidation cine with static bronchograms; the text-based case is clinically complete and should remain until a scenario-matched loop is confirmed
- [ ] **M09 Case 5** — post-surgical windows; clip not yet sourced (lowest priority, placeholder left in place; target filename + embed snippet in `CLAUDE.md` → Outstanding work)

Soft gaps for later refinement (a clip is embedded but a better match exists): M05 Case 2 (optional future local Doppler clips; supplied waveform data and POCUS 101 examples now linked) and M08 Case 3 (explicitly labeled catheter-associated DVT). Details in `CLAUDE.md` → Outstanding work.

### Metadata — credits page
- [ ] Resolve the 53 "Contributor pending" rows and the 3 unrecorded rows in `credits.mdx` (see Visual assets above). *(An older note listed 22 `*` clips; the count grew as integration-case clips were added and was re-audited at the 2026-12 cutover.)*
- [ ] Evaluate two previously identified Module 4 candidates not yet sourced or embedded: *Pericardial Effusion vs Fat Pad* and *Pericardial Tamponade*
- [x] Use `credits.qmd` as the sole attribution source for all future media; no external tracking sheet required (2026-08-31). Superseded at cutover by `credits.mdx`, which is now the sole source (2026-12-15).

### Unused files
- [x] Repo cleanup 2026-07-09 — deleted five orphaned GIFs (`constrictive pericarditis.gif`, `constrictive pericarditis subcostal.gif`, `severe aortic stenosis PSX.gif`, and the duplicate normals `Normal PLAX.gif`, `parasternal+long+axis+normal.gif`), the stale `_site/` render (superseded by `docs/`), and `debug.log`; `_site/` and `*.log` now gitignored
- [ ] `credits.mdx` still has rows for two clips no module embeds (`Normal PLAX`, `severe aortic stenosis`) — decide whether to drop the rows or keep them for future re-use

### Per-module content gaps
- [x] Modules 01–05: resolved all 17 findings in `reviews/modules-01-05-content-review-2026-09-14.md`; synchronized anatomy, cases, quizzes, references, and related Integration statements (2026-09-14).
- [x] Module 06 lung ultrasound: resolved all 12 findings in `reviews/lung-ultrasound-content-review-2026-09-14.md`; synchronized cases, quiz, media policy, DVT and Integration statements (2026-09-14).
- [ ] References & further reading sections — display Modules 01–06 and 09 complete; Modules 07–08 remaining
- [ ] Integration case video slots: replace "Loops for interpretation" with actual clips as they are sourced (see Clips table above)
- [x] Module 9 (formerly listed as Module 6): "Before/after" serial exam comparison clip — embedded pre-/post-pericardiocentesis comparison GIF (2026-12-25)
- [ ] Credits page: Curriculum development section (currently "Content coming soon.") and Acknowledgments
- [ ] About page: authorship, review cadence and a correction/contact channel

### Site / infrastructure
- [x] **Build:** Astro project in `site/`. `npm run check` and `npm run build` gate every change: exact asset filenames and dimensions, reviewed media/quiz counts (`content-baseline.json`), published heading/TOC/quiz anchors (`src/content/anchors/`), internal links and fragments, alt text, clip-to-credit-row matching, quiz feedback mounts, Pagefind pages, render-blocking CSS/JS budgets, and no Northwestern text. CI (`.github/workflows/site-ci.yml`) runs the full suite on Ubuntu and Windows.
- [x] **Hosting:** GitHub Pages at https://cko93.github.io/NUFSM.CCM_US/ published by GitHub Actions (`.github/workflows/deploy-pages.yml`) since the 2026-12-15 cutover (release `release-astro-2026-12-15`, run 49648235538, artifact SHA-256 `380161914b98eb0eb4419fffa7ff6e6e78f92211b7f34e2f6e21d7fe2325b47e`). Every push to `main` builds, runs the checks and waits at the `github-pages` environment gate (required reviewer: owner) with its artifact digest for review.
- [x] **Rollback:** tag `rollback-quarto-pr0-2026-12-15` preserves the last Quarto build including the PR 0 logbook queue fix; its `docs/` Git-blob SHA-256 is `38664eb8d4f49495683782cf4c2ce94e926d1d088924ddd0351f55687e5231cc` (138 files). Restore with `gh workflow run deploy-pages.yml --ref main -f mode=rollback -f ref=refs/tags/rollback-quarto-pr0-2026-12-15 -f expected_rollback_sha256=<digest>` and approve the gate, after rejecting any push-triggered run waiting at the gate. `site/src/content/rollback-baseline.sha256.txt` keeps the snapshot's exact file manifest so `npm run check:parity` still verifies every previously published URL, and `npm run check:rollback` (run in CI) confirms the tag still matches its digest.
- [x] **Worker `ALLOWED_ORIGIN`:** the GitHub account moved from `codykoress` to `cko93`, so Pages serves from `https://cko93.github.io`. The Worker's dashboard variable `ALLOWED_ORIGIN` was changed from `https://codykoress.github.io` to `https://cko93.github.io` (exact match, no trailing slash) and the owner verified quiz feedback, chat, Logbook and Registry sign-in on the live site (2026-12-20). The Worker is managed in the Cloudflare dashboard; if it is ever deployed with Wrangler, set `vars.ALLOWED_ORIGIN` first so the deploy does not overwrite it.
- [x] **Phase 2 rebuilds:** Case Logbook (PR 9) and Competency Registry (PR 10) rebuilt in React/Astryx Neutral at the same URLs, with return links to the curriculum; the legacy `site/public/` and root copies are removed. The registry serializes saves per fellow (assessment autosave and access-code changes can no longer overwrite each other), shows an explicit save status with Retry, and has a phone layout (`npm run test:registry`).
- [ ] **After phase 2:** the M02 click-to-play clip pilot (PR 11) and redrawn diagrams (PR 12).
- [x] Competency assessment tool — `competency-dashboard.html` (POCUS Competency Registry: fellows × competencies matrix per ACCP/SRLF + LUCC + ACGME 2024; faculty sign in with `FACULTY_CODE`; data lives in Cloudflare D1 via the worker `/api`; edits autosave (debounced); proctored scan counts update live from fellows' logged cases — manual raise allowed, never lowered below the logbook count; roster section manages fellows and their access codes; CSV/JSON export; "Import legacy registry" migrates an old GitHub/localStorage backup)
- [x] Scan logbook for fellows — `case-logbook.html` (fellow-facing case entry: date, domain, views, findings, proctored flag + supervisor; per-domain progress bars vs sign-off targets; fellows sign in once with a PD-issued access code; cases save straight to D1 with an offline queue + retry when the worker is unreachable; faculty code opens a read-only all-fellows view; "Import old logbook" migrates a pre-API JSON backup; linked from navbar and home page)
- [x] Backend — `cloudflare-worker/worker.js` extended with `/api` (cases + fellows + access-code auth) on Cloudflare D1; `schema.sql` for the one-time database setup; `mock-api.py` for local testing. Worker migrated from service-worker to ES-module syntax (required for D1); chatbot + quiz routes unchanged. **Deployed 2026-06-12**: D1 `pocus-logbook` created + schema run, bound as `DB`, `FACULTY_CODE` secret set, `RATE_LIMITER` binding (30 req/60 s per IP, namespace 1001) verified live (429s confirmed). `ALLOWED_ORIGIN` temporarily `*` while the site is undeployed — **tighten to the site origin once hosting is decided**.
- [x] Hosting decided & deployed 2026-06-12 — GitHub Pages serving `docs/` at https://codykoress.github.io/NUFSM.CCM_US/ ; worker `ALLOWED_ORIGIN` locked to `https://codykoress.github.io` *(historical; superseded by the Actions-published site above)*
- [x] Chatbot fixed for the 9-module structure (2026-07-09) — worker `SYSTEM_PROMPT` and the widget's `MODULE:XX` path map still described the old 11-module build, so valve/procedural questions produced 404 links; the bot now states those topics have no module. Worker also hardened: CORS fails closed if `ALLOWED_ORIGIN` is unset, and the unauthenticated chat/quiz routes now reject requests from disallowed origins (they proxy the Anthropic API). Worker redeployed 2026-07-12 and verified live: origin enforcement returns 403, chatbot declines valve/procedural questions without dead links, and current topics map to correct display modules.
- [x] Claude Code guardrails (2026-12-21) — `.claude/settings.json` denies Claude reads of `.env*`, `.dev.vars*`, `*.pem`, `*.key`, `credentials*`; a `PreToolUse` hook (`.claude/hooks/guard_main_push.py`) blocks any `git push` that would update `main`/`master` (a main push deploys the site), so changes go through PRs; `.gitignore` now excludes the same secret files; CLAUDE.md root path corrected
- [x] `embed-clip` project skill (2026-12-25) — `.claude/skills/embed-clip/SKILL.md` walks a clip change through metadata, file placement, credits row, `<Clip>`/`<Figure>` embed, count baseline, checks and roadmap update
- [ ] Add `.gitignore` entry for large GIF files if repo size becomes an issue; consider Git LFS

---

## 3. Key decisions

| Decision | Choice made | Rationale |
|---|---|---|
| **Clip format** | GIF primary; AVIF accepted | Files sourced as GIFs from POCUS Atlas; GIFs autoplay and loop without controls using a plain `<img>` tag. AVIF works identically in modern browsers and is accepted when source material is only available in that format (e.g., mitral inflow PW Doppler clip). |
| **Site framework** | Astro static output + React 19 islands + Astryx Neutral; MDX authoring (2026-12) | Real components with device theme, search and progress, physical `.html` routes that preserve every published URL and anchor, and build-time content gates. Quarto was retired after the cutover observation window (PR 8). |
| **Hosting and rollback** | GitHub Pages via a gated GitHub Actions workflow; rollback from the tagged Quarto snapshot | Same URL and Worker origin. The owner approves each deploy after checking its digest; the exact preserved Quarto build can be redeployed through the same gate. Vercel was rejected (URL and Worker-origin change, Hobby plan limits). |
| **Clip embedding** | `<Clip>` / `<Figure>` MDX components with exact filenames | Centralizes real dimensions, lazy loading, URL encoding, playback controls and the credit link. *(Quarto era: raw HTML `<img>` inside callout-tip blocks, to avoid pandoc path-encoding issues with spaces in filenames.)* |
| **Clip storage** | `modules/gifs/` flat folder | The build copies the flat folders to the same public paths (`modules/gifs/<file>`); no subfolders needed |
| **Media attribution** | `credits.mdx` only (formerly `credits.qmd`) | Contributor, source, and license or permission details are maintained directly beside the curriculum in the module-organized credits page; each row lists the files it credits. |
| **Normal acquisition clips** | Intentionally duplicated across Modules 1, 2, and 3 acquisition sections | Each module is designed to be self-contained — a learner reviewing only Module 2 (LV) or Module 3 (RV) should still see the normal reference clips without having to navigate back to Module 1. The few KB cost of duplicate `<img>` references is worth the pedagogical benefit. |
| **Module 1 scope** | Acquisition + anatomy only — no pathology | Pericardial content fully moved to Module 4; Module 1 quiz focuses on window/structure identification |
| **Module 4 scope** | Effusion and tamponade physiology | Constrictive pericarditis remains out of scope; the dedicated acute pericarditis/myopericarditis subsection was removed 2026-08-31. |
| **Probe placement diagrams** | Custom SVGs (not GIFs or photos) | Allows precise anatomical annotation, indicator arrows, and rotation cues that no single photograph can convey; SVGs scale perfectly at any resolution |
| **PSAX SVG** | Ghost probe + blue rotation arrow | Shows the PLAX-to-PSAX transition explicitly — the 90° CW rotation is the most common technique error |
| **Integration case clips** | Text-only until scenario-matched clips are sourced | Using a mismatched clip is pedagogically worse than no clip; placeholder callouts preserved so slots are easy to fill. M2 cases 1–4 and M3 Case 2 now have scenario-matched clips embedded. |
| **Git LFS** | Not yet implemented | Repo is currently manageable (`modules/gifs/` about 123 MB as of 2026-12-20); revisit if total GIF weight exceeds ~500 MB |
