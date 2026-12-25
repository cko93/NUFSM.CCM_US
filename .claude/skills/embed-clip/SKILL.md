---
name: embed-clip
description: Add, replace or remove an ultrasound clip or still in a curriculum lesson, with its credits row, count baseline, checks and roadmap entry. Use when embedding a GIF, AVIF, PNG or SVG in a module, filling an integration-case clip slot, or swapping in a better-matched clip.
argument-hint: "[filename] [module]"
effort: medium
---

# Embed a clip

`CLAUDE.md` holds the rules for formats, attribution and open case slots. This is the order to apply them in. Lesson stems do not match display numbers: display 06 is `08-lung`, 07 is `09-abdominal`, 08 is `10-dvt`, 09 is `06-integration`.

## 1. Confirm the clip is usable

- Collect the title, contributor, source URL, and license or permission status. If any is missing, ask. Never guess a contributor.
- View the clip and compare it with the teaching text around the slot. Do not claim a finding the source does not state or a faculty reviewer has not confirmed.
- For an integration case, the clip must match the scenario. If it does not, keep the text placeholder and stop.

Done when: all four metadata items are known and the match is confirmed.

## 2. Place the file

- Clips go in `modules/gifs/`, probe diagrams and other figures in `modules/images/`. Both are flat, with no subfolders.
- Check that the name is not already taken. Never overwrite an existing file without asking: normal clips are shared by several modules.

Done when: the file is in place and its exact name, including spaces, case and Unicode, is noted.

## 3. Add the credits row

In `site/src/content/credits.mdx`, under the table for the display module, copy a neighboring row. If the file is already credited, reuse that row's `id` and skip this step.

```mdx
<tr id="m02-short-name" data-files="Exact filename.gif">
  <th scope="row">Clip title</th>
  <td>Contributor, institution</td>
  <td><a href="https://source.example/page">Source name</a></td>
  <td>License or permission status</td>
</tr>
```

Separate several filenames in `data-files` with `|`.

Done when: one row lists the exact filename.

## 4. Embed it

In `site/src/content/modules/<stem>.mdx`:

```mdx
<Clip file="Exact filename.gif" alt="What the clip teaches" credit="m02-short-name" />
<Figure directory="gifs" file="Exact still.png" alt="What the still shows" credit="m02-short-name" />
```

- Use `<Clip>` for GIFs and `<Figure>` for stills. Never use raw `<img>` or Markdown images.
- Add `clickToPlay` only where the lesson already uses it. It needs a matching still in `modules/posters/`; `npm run check:assets` names the file it expects.
- When replacing a clip, search for other uses of the old file before removing it or its credits row.

Done when: the embed's `credit` matches the row from step 3.

## 5. Update counts and run the checks

From `site/`, update the reviewed counts and confirm that the diff shows only the change you intended:

```bash
npm run snapshot:counts && git diff src/content/content-baseline.json
```

Then run the checks. `check` and `build` go in order. The next group only reads the build, so it runs at the same time. Parity runs last.

```bash
npm run check && npm run build && {
  logs=$(mktemp -d); pids=()
  names=(measure check:modules check:credits check:case test:progress test:quiz test:chat)
  for n in "${names[@]}"; do npm run "$n" >"$logs/${n/:/-}.log" 2>&1 & pids+=($!); done
  failed=0
  for i in "${!names[@]}"; do
    if wait "${pids[$i]}"; then echo "PASS ${names[$i]}"
    else failed=1; echo "FAIL ${names[$i]}"; tail -30 "$logs/${names[$i]/:/-}.log"; fi
  done
  npm run check:parity || failed=1
  [ "$failed" -eq 0 ]
}
```

Done when: every check passes. Report any failure with its output.

## 6. Review and record

- Look at the page at phone and desktop widths: the clip plays, the pause control works, and the credit link lands on the right row.
- Update `roadmap.md`: check off the slot, move the clip to "What's done", and correct the totals. If the clip fills an open case or soft gap listed in `CLAUDE.md`, update that entry too.
- State whether a faculty reviewer still needs to confirm the clinical match.

Done when: the roadmap matches what was embedded. Commit or push only when asked.
