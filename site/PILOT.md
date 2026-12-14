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

Read `.astro/pilot/module-review-summary.md` and the nine linked `mNN-review.md` files after building. Each report checks the rendered lesson against QMD for ordered text blocks and media, links, original alt text, quiz pairs and legacy anchors. It also shows drift from the published Quarto baseline, including smart punctuation. The normalized QMD and rendered text files and the staged asset inventory are in the same directory.

All nine modules use their authored titles and subtitles at the manifest routes. `count:content` should show parity in every row, with 101 media references and 49 quiz pairs in both QMD and MDX. Heading, case, quiz, article, title and TOC anchors come from the published lessons. The same TOC links serve desktop and mobile, including with JavaScript disabled. Quiz items carry stable IDs and expose the authored pairs through `data-quiz-question` and `data-quiz-answer`. The original leading `Qn.` and `Answer` labels retain their bold formatting.

The temporary credits lookup reads `credits.qmd` for M01–M09. It matches reused media by exact filename and uses the current module's row where available. Pending contributors with a source link retain that link. Each review report lists the pending rows used by its lesson.

The switchover uses lazy-loaded original GIFs with per-clip Pause/Play and Pause all, including reduced motion. Safari verification covers warm-cache and throttled lazy loading, late-loading clips under Pause all, reduced motion and JavaScript disabled.

## Batch 1 review notes

- Move the case-format reminders outside the final case disclosures when reviewing regenerated drafts. The source reminders start at `modules/02-lv.qmd:296`, `modules/03-rv.qmd:241` and `modules/04-pericardium.qmd:310`. The M05 waveform figures precede the separate teaching tip from the mixed block at `modules/05-ivc.qmd:88–94`. The four scrollable VExUS table wrappers retain their keyboard focus and region labels.
- The M02 EPSS PNG and M04 Doppler AVIF count in the `gifs/` media column. The M02 coronary territories PNG, M04 fat pad JPG and M05 waveform SVGs count in the full media sequence. M03 uses the authored TAPSE cursor alignment GIF. The published-only TAPSE measurement JPG belongs to the release inventory review.
- The alternate normal PSAX file used in M02 and M03 has a pending credit row of its own.
- The two M01 PSAX labels remain visible captions, and its probe descriptions follow the SVG labels. The original M02 Case 1 scratch fixture remains available for checking the disclosure, authored text and staged clip.

## Batch 2 review notes

- Display order maps M06 to `08-lung`, M07 to `09-abdominal`, M08 to `10-dvt` and M09 to `06-integration`. Their authored `ModuleLink` targets follow the same manifest. The M09 bedside-echo links go to the four module pages. The M08 quiz link to M06 keeps `#the-blue-framework`.
- Convert the Quarto figure at `modules/08-lung.qmd:41` by hand to a centered `Figure` with the authored caption, 900 px maximum width and the original artwork credit. The SVG appears in the full media sequence. Keep the case and integration reminders outside the final disclosures when reviewing drafts from `modules/09-abdominal.qmd:314`, `modules/10-dvt.qmd:238` and `modules/06-integration.qmd:231`.
- Keep the supplied findings, original callouts and decisions in the text-only M06 Case 4 and M09 Case 5. The post-surgical windows callout is prose inside Case 5. The three M06 case clips, all seven M07 clips, all four M08 clips and all five M09 clips carry pending credits.
- The published Quarto pages flatten the non-traumatic free-fluid list in M07, the patient-positioning list in M08 and the numbered case findings in M09. The MDX lessons retain the authored lists, wording and order. The review reports show this formatting drift in the published comparison.
- Batch 3 covers canonical Credits and About, previous/next links, new cross-links, and device-local Mark complete and Resume.
