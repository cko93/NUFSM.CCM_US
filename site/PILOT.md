# Module migration and review

> **Historical record (phase 1, 2026-12).** This page documents the one-time QMD → MDX migration. PR 8 (2026-12-20) removed the QMD sources and `docs/` from `main` and retired the conversion and snapshot commands below (`diff:modules`, `diff:m01`, `snapshot:anchors`, `snapshot:m01`, `snapshot:credits`, `convert:module`, `convert:case`); the build gates now validate MDX against the committed anchor snapshots and `content-baseline.json`. For current commands see `CLAUDE.md` → "Commands". The frozen QMD sources remain at tag `qmd-freeze-2026-12-15` and the published Quarto build at `rollback-quarto-pr0-2026-12-15`.

Run these commands from `site/` with the pinned toolchain in `.nvmrc` and `package.json`.

| Command | Output |
| --- | --- |
| `npm run count:content` | Per-module QMD media and quiz pairs, plus parity for converted MDX. The media column counts embeds from `modules/gifs/`, including stills. SVG figures have a separate media-sequence check. |
| `npm run check:assets` | Manifest, authored module metadata, exact filenames and intrinsic dimensions for QMD, MDX and the M02 fixture. |
| `npm run check` | Content counters and asset checks, followed by Astro type checking. |
| `npm run build` | Static Pages artifact, referenced media, module and Credits parity checks, and the Pagefind index. |
| `npm run diff:modules` | Review the current `dist/`. Add `-- 05-ivc` to review one module by stem. `npm run diff:m01` selects M01. |
| `npm run check:credits` | Check every QMD credit row and the rendered prose, published IDs and TOC links, pending-contributor count and clip credit destinations. |
| `npm run snapshot:credits` | Refresh `src/content/anchors/credits.json` from the read-only published Credits page. |
| `npm run test:progress` | Exercise device progress parsing, completion and undo, resume with stale sections, clear and unavailable storage. |
| `npm run test:quiz` | Mock quiz requests, response and retry states, and the 32 KiB request limit. |
| `npm run measure` | Check the built routes against the CSS, initial JS and first quiz activation budgets. |
| `npm run snapshot:anchors` | Refresh `src/content/anchors/<stem>.json` for each converted module from the read-only published HTML. Add `-- 05-ivc` for one module. `npm run snapshot:m01` selects M01. |
| `npm run convert:module -- 05-ivc` | Generate `.astro/pilot/05-ivc-draft.mdx` from QMD and the published anchors. Unsupported constructs report their source path and line. Review and edit the lesson MDX before building. |
| `npm run convert:case` | Check reproducibility of the M02 Case 1 fixture. Add `-- --write` to regenerate it. |
| `npm run check:case` | Build the fixture in `.astro/pilot/fixture-dist/` and check rendered case text, the disclosure and the copied clip. The fixture route only exists in this scratch build. |

Read `.astro/pilot/module-review-summary.md` and the nine linked `mNN-review.md` files after building. Each report checks the rendered lesson against QMD for ordered text blocks and media, links, original alt text, quiz pairs and legacy anchors. It also shows drift from the published Quarto baseline, including smart punctuation. The normalized QMD and rendered text files and the staged asset inventory are in the same directory.

All nine modules use their authored titles and subtitles at the manifest routes. `count:content` should show parity in every row, with 101 media references and 49 quiz pairs in both QMD and MDX. Heading, case, quiz, article, title and TOC anchors come from the published lessons. The same TOC links serve desktop and mobile, including with JavaScript disabled. Quiz items carry stable IDs and expose the authored pairs through `data-quiz-question` and `data-quiz-answer`. The original leading `Qn.` and `Answer` labels retain their bold formatting.

`src/content/credits.mdx` is the maintained attribution source. The build compares it to the frozen `credits.qmd` and the published anchor snapshot. The QMD baseline has 92 table rows, including 53 media rows labeled **Contributor pending** in the new Credits page. Unlisted media already embedded in the pilot retain stable rows with blank attribution shown as an em dash. The two artwork references remain in prose and have linkable rows. The alternate PSAX keeps its own row. Both embeds of the septal dyskinesis clip link to its M09 row, which also carries the former M02 fragment. Each module review lists its pending credits.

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
## Batch 3 review notes

Previous and next follow the manifest display order. M01 starts the sequence and M09 returns to the curriculum index. Home shows Start Module 01 before JavaScript runs. On browsers that can save progress, Home shows Resume and per-module completion as applicable. The only record is `nufsm-progress`, with completed module IDs and one last visited module and section. A stale section opens its module at the top. Mark complete can be undone, and Clear progress requires confirmation. If storage is blocked, the curriculum links remain available and progress controls hide when storage access fails. Check a direct section load, Back to Home, storage blocked, and an independent browser profile in the built preview.

Pagefind includes Credits and About. The Credits index, lesson navigation, progress controls and collapsed quiz answers are excluded. Spot-check a Credits source name and a phrase from About in Search.

### Cross-links for owner review

The declarations in `src/content/review-links.json` identify the source heading, exact link label and destination. The module review checks that each declared link appears once under its source heading, resolves to the declared anchor, and is excluded from the original QMD text and link comparisons.

| From | Target |
| --- | --- |
| [M04 Case 1](src/content/modules/04-pericardium.mdx#L203) | M01 `modules/01-windows.html#subcostal-four-chamber-view` |
| [M04 Case 2](src/content/modules/04-pericardium.mdx#L230) | M01 `modules/01-windows.html#parasternal-long-axis` |
| [M06 BLUE framework](src/content/modules/08-lung.mdx#L149) | M08 `modules/10-dvt.html#common-femoral-vein` |
| [M07 Case 4](src/content/modules/09-abdominal.mdx#L355) | M07 `modules/09-abdominal.html#suprapubic-pelvis` |
| [M08 common femoral vein compression](src/content/modules/10-dvt.mdx#L60) | M06 `modules/08-lung.html#the-blue-framework` |

The five M09 exam prompts use the general four-question exam wording. The targeted case links start at the M04 and M07 prompts that name a window.

### About owner inputs

About retains “About this site” and uses existing curriculum wording for audience, purpose, quizzes and proctored scans. The owner supplies authorship, a review date or cadence, and a contact channel for corrections and attribution.

## Quiz feedback

The build checks that the 49 quiz items each own one feedback mount. The native **Reveal answer** disclosure works with scripting disabled. **Get feedback** becomes available when the module script runs and loads its React and Astryx form on activation. Pagefind excludes the form and its status messages. The draft stays in memory, including when a request fails.

`PUBLIC_WORKER_ORIGIN` defaults to `https://ultrasoundguru.codykoress.workers.dev`. For a local fixture build, set it to an HTTP origin on `localhost` or `127.0.0.1`. Each submission sends `question`, `correctAnswer` and `userAnswer` to `/quiz`. The first two come from that item's rendered text, including the question number and with the leading **Answer** label stripped. As in the legacy widget, all three values are trimmed.

The launcher follows the native disclosure. Like the legacy widget, feedback keeps the Worker's line breaks and shows `**bold**` runs as bold; everything else is plain text. The form adds distinct rate-limit, connection and unavailable messages with manual retry and checks the serialized UTF-8 request against 32 KiB before sending. Answers are capped at 4,000 characters (the textarea's native UTF-16 limit), with the byte check as a backstop.
