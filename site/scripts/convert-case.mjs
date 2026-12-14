import { mkdir, writeFile } from 'node:fs/promises';
import { caseMdx, decodeHtml, readText, repository } from './pilot-source.mjs';

const filename = 'modules/02-lv.qmd';
const caseTitle = 'Case 1: Hypotension after STEMI';
export const caseId = 'case-1-hypotension-after-stemi';

export async function caseSource() {
  const lines = (await readText(new URL(filename, repository))).split('\n');
  const start = lines.indexOf(`### ${caseTitle}`);
  const end = lines.indexOf('---', start + 1);
  if (start === -1 || end === -1 || !/^### Case 2:/.test(lines.slice(end + 1).find((line) => line.trim()) ?? '')) {
    throw new Error(`${filename}:${Math.max(1, start + 1)}: cannot identify the Case 1 boundaries.`);
  }
  return { title: caseTitle, lines: lines.slice(start + 1, end), startLine: start + 2 };
}

const prop = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

export async function convertCase() {
  const { lines, startLine, title } = await caseSource();
  const output = [];
  const unsupported = [];
  let interpretation = false;
  let clips = 0;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line === '::: {.callout-tip}') {
      const media = /^<img src="gifs\/([^"]+\.gif)" style="width:100%; border-radius:4px;" alt="([^"]+)"\/>$/.exec(lines[index + 1]);
      if (media && lines[index + 2] === ':::') {
        const [, file, alt] = media;
        output.push(`<Clip file="${prop(decodeHtml(file))}" alt="${prop(decodeHtml(alt))}" credit="Contributor pending" />`);
        clips++;
        index += 2;
        continue;
      }
    }
    if (line === '**How does this change management?**' && !interpretation) {
      output.push('<details class="lesson-answer">', '<summary>How does this change management?</summary>', '');
      interpretation = true;
    } else if (/^\s*(?:::{1,}|`{3,}|~~~|#+\s)|[<>{}]|\]\([^)]*\.qmd/.test(line)) {
      unsupported.push(`${filename}:${startLine + index}: unsupported case construct: ${line.trim()}`);
    } else {
      output.push(line);
    }
  }
  if (unsupported.length) throw new Error(unsupported.join('\n'));
  if (!interpretation || clips !== 1) throw new Error(`${filename}:${startLine}: expected one clip and one interpretation.`);

  return [
    "import CaseCard from '../src/components/lesson/CaseCard.astro';",
    "import Clip from '../src/components/lesson/Clip.astro';",
    '',
    `<CaseCard id="${caseId}" title="${title}">`,
    '',
    output.join('\n').trim(),
    '',
    '</details>',
    '',
    '</CaseCard>',
    '',
  ].join('\n');
}

if (import.meta.main) {
  const converted = await convertCase();
  if (process.argv.includes('--write')) {
    await mkdir(new URL('.', caseMdx), { recursive: true });
    await writeFile(caseMdx, converted);
  } else if (converted !== await readText(caseMdx)) {
    throw new Error('M02 case fixture differs from its conversion. Review changes with npm run convert:case -- --write.');
  }
  console.log('M02 Case 1 converted with no unsupported constructs in the selected case.');
}
