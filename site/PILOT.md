# Module migration and review

Run these commands from `site/` with the pinned toolchain in `.nvmrc` and `package.json`.

| Command | Output |
| --- | --- |
| `npm run count:content` | Per-module QMD media and quiz pairs, plus parity for converted MDX. The media column counts embeds from `modules/gifs/`, including stills. SVG figures have a separate media-sequence check. |
| `npm run check:assets` | Manifest, authored module metadata, exact filenames and intrinsic dimensions for QMD, MDX and the M02 fixture. |
| `npm run check` | Content counters and asset checks, followed by Astro type checking. |
| `npm run build` | Static Pages artifact, referenced media, review of all converted lessons and the Pagefind index. |
| `npm run diff:modules` | Review the current `dist/`. Add `-- 05-ivc` to review one module by stem. `npm run diff:m01` selects M01. |
| `npm run measure` | Check the built routes against the CSS and initial JS budgets. |
| `npm run snapshot:anchors` | Refresh `src/content/anchors/<stem>.json` for each converted module from the read-only published HTML. Add `-- 05-ivc` for one module. `npm run snapshot:m01` selects M01. |
| `npm run convert:module -- 05-ivc` | Generate `.astro/pilot/05-ivc-draft.mdx` from QMD and the published anchors. Unsupported constructs report their source path and line. Review and edit the lesson MDX before building. |
| `npm run convert:case` | Check reproducibility of the M02 Case 1 fixture. Add `-- --write` to regenerate it. |
| `npm run check:case` | Build the fixture in `.astro/pilot/fixture-dist/` and check rendered case text, the disclosure and the copied clip. The fixture route only exists in this scratch build. |

Read `.astro/pilot/module-review-summary.md` and the linked `mNN-review.md` files after building. Each report checks the rendered lesson against QMD for ordered text blocks and media, links, original alt text, quiz pairs and legacy anchors. It also shows drift from the published Quarto baseline. The normalized QMD and rendered text files and the staged asset inventory are in the same directory.

M01–M05 use their authored titles and subtitles at the manifest routes. Heading, case, quiz, article, title and TOC anchors come from the published lessons. The same TOC links serve desktop and mobile, including with JavaScript disabled. Quiz items carry stable IDs and expose the authored pairs through `data-quiz-question` and `data-quiz-answer`. The original leading `Qn.` and `Answer` labels retain their bold formatting.

## Batch 1 review notes

- Move the case-format reminders outside the final case disclosures when reviewing regenerated drafts. The source reminders start at `modules/02-lv.qmd:296`, `modules/03-rv.qmd:241` and `modules/04-pericardium.qmd:310`. The M05 waveform figures precede the separate teaching tip from the mixed block at `modules/05-ivc.qmd:88–94`. The four scrollable VExUS table wrappers retain their keyboard focus and region labels.
- The M02 EPSS PNG and M04 Doppler AVIF count in the `gifs/` media column. The M02 coronary territories PNG, M04 fat pad JPG and M05 waveform SVGs count in the full media sequence. M03 uses the authored TAPSE cursor alignment GIF. The published-only TAPSE measurement JPG belongs to the release inventory review.
- The temporary credits table reads `credits.qmd` for M01–M05. Reused media follow the exact filename. The alternate normal PSAX file used in M02 and M03 has a pending row of its own. Pending contributors with an existing source link retain that link. Each review report lists the pending rows used by its lesson.
- The two M01 PSAX labels remain visible captions, and its probe descriptions follow the SVG labels. The original M02 Case 1 scratch fixture remains available for checking the disclosure, authored text and staged clip.
- This batch uses the switchover behavior with lazy-loaded original GIFs, per-clip Pause/Play and Pause all, including reduced motion. Safari verification covers warm-cache and throttled lazy loading, late-loading clips under Pause all, reduced motion and JavaScript disabled.
