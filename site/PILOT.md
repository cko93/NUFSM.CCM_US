# MDX pilot review

Run these commands from `site/` with the pinned toolchain in `.nvmrc` and `package.json`.

| Command | Output |
| --- | --- |
| `npm run count:content` | Per-module QMD media and quiz pairs, plus parity for converted MDX. The media column counts embeds from `modules/gifs/`, including stills. SVG figures have a separate media-sequence check. |
| `npm run check:assets` | Manifest, exact source filenames and intrinsic dimensions for QMD, MDX, and the M02 fixture. |
| `npm run check` | Content counters and asset checks, followed by Astro type checking. |
| `npm run build` | Static Pages artifact, referenced media, M01 build validation and the Pagefind index. The build writes `.astro/pilot/assets.json` and the M01 review report. |
| `npm run diff:m01` | Repeat the reading-order, link, media, anchor and quiz review against the current `dist/`. Read `.astro/pilot/m01-review.md` and the two normalized text files beside it. |
| `npm run measure` | Check the built routes against the CSS and initial JS budgets. |
| `npm run snapshot:m01` | Regenerate the checked-in anchor and link snapshot from published Quarto HTML. Run this when intentionally refreshing the baseline. |
| `npm run convert:case` | Check reproducibility of the M02 Case 1 fixture. Add `-- --write` to regenerate it. |
| `npm run check:case` | Build the fixture in `.astro/pilot/fixture-dist/` and check rendered case text, the disclosure and the copied clip. The fixture route only exists in this scratch build. |

M01 uses its authored title and subtitle, with the module ID and routes validated against the PR 2 manifest. The anchor inventory contains 13 lesson headings, six quiz disclosures and the published TOC IDs and targets. M01 has no integration case heading. The mobile TOC uses the same links as desktop and can be opened with JavaScript disabled.

The two PSAX labels become visible captions above their clips. The probe descriptions follow the existing SVG labels. The temporary Credits table uses the eight M01 clip rows and PLAX schematic provenance from `credits.qmd`. The RV inflow clip has no M01 source row, so its credit is marked pending. Quiz items carry stable IDs. Each item exposes its question and answer through `data-quiz-question` and `data-quiz-answer`. The original leading `Qn.` and `Answer` labels are retained as bold text.

The fixture converter handles the selected Case 1 heading, Markdown prose, the exact media callout shape, and the management interpretation. It reports file and line for unsupported case constructs. Review other cases before extending it.

Before accepting the pilot, review the QMD and published drift sections of the report, and test the built module on Safari with a warm cache, throttled lazy loads, reduced motion, Pause all before the lower clips load, and JavaScript disabled. Start the content freeze from the owner-approved revision after the pilot passes.
