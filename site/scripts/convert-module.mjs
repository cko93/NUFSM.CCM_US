import { mkdir, writeFile } from 'node:fs/promises';
import { parseFragment } from 'parse5';
import { snapshotAnchors } from './pilot-anchors.mjs';
import { mediaCredit } from './pilot-credits.mjs';
import {
  attr, decodeHtml, elements, frontmatter, modules, normalizeQuotes,
  qmdQuiz, readText, repository, site,
} from './pilot-source.mjs';

const props = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const quizOpener = '::: {.callout-note}';
const lectureRow = /^<a class="lecture-card" href="([^"]+)" target="_blank" rel="noopener"><span class="lecture-play">&#9654;<\/span><span><span class="lecture-title">([^<]+)<\/span><span class="lecture-src">([^<]+)<\/span><\/span><\/a>$/;

export async function convertModule(stem) {
  const module = modules.find((entry) => entry.stem === stem);
  if (!module) throw new Error(`Unknown module: ${stem}`);
  const filename = `modules/${stem}.qmd`;
  const source = await readText(new URL(filename, repository));
  const metadataBlock = /^---\n([\s\S]+?)\n---\n/.exec(source);
  if (!metadataBlock) throw new Error(`${filename}:1: expected module frontmatter.`);
  const unsupportedFields = metadataBlock[1].split('\n').flatMap((line, index) =>
    /^(title|subtitle): "[^"]+"$/.test(line) ? [] : [`${filename}:${index + 2}: unsupported metadata: ${line}`]);
  if (unsupportedFields.length) throw new Error(unsupportedFields.join('\n'));
  const { body, fields } = frontmatter(source);
  if (!fields.title) throw new Error(`${filename}:1: missing module title.`);
  const bodyOffset = source.length - body.length;
  const lines = body.split('\n');
  const firstLine = source.slice(0, bodyOffset).split('\n').length;
  const anchors = await snapshotAnchors(stem);
  const imports = new Set();
  const output = [];
  const errors = [];
  let inCase = false;
  let interpretation = false;
  let teachingCallout = false;
  let tableWrapper = false;
  let lectures = false;
  let inQuiz = false;
  let skipMediaFence = -1;
  const pairs = qmdQuiz(source, filename);
  const lineNumberAt = (offset) => source.slice(0, offset).split('\n').length - firstLine;
  const quizByLine = new Map(pairs.map((pair, index) => [lineNumberAt(pair.start), { ...pair, legacyId: anchors.quiz[index] }]));
  const unsupported = (index, message) => errors.push(`${filename}:${firstLine + index}: ${message}`);
  const open = (component, attributes = '') => {
    imports.add(component);
    output.push(`<${component}${attributes}>`, '');
  };
  const close = (component) => output.push('', `</${component}>`, '');
  const closeCase = () => {
    if (interpretation) close('details');
    if (inCase) close('CaseCard');
    inCase = interpretation = false;
  };
  function prose(line, index) {
    if (/^\s*(?:`{3,}|~{3,})|<\/?[A-Za-z!]|[{}]|!\[/.test(line)) {
      unsupported(index, `unsupported construct: ${line.trim()}`);
    }
    return line.replaceAll('<', '&lt;').replace(/\[([^\]\n]+)\]\(([^)\s]+\.qmd)(?:#([^)]+))?\)/g,
      (match, label, file, hash) => {
        const target = modules.find(({ stem }) => file === `${stem}.qmd`);
        if (!target) {
          unsupported(index, `unrecognized module link: ${match}`);
          return match;
        }
        imports.add('ModuleLink');
        return `<ModuleLink module="${target.number}"${hash ? ` section="${props(decodeURIComponent(hash))}"` : ''}>${label}</ModuleLink>`;
      });
  }

  if (anchors.quiz.length !== pairs.length) unsupported(0, 'the published quiz IDs cannot be paired to QMD questions');
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const pair = quizByLine.get(index);
    if (pair && inQuiz) {
      open('QuizItem', ` id="m${module.number}-q${pair.number}"`);
      open('Question');
      output.push(...pair.question.split('\n').map((line, offset) => prose(line, index + offset)));
      close('Question');
      open('Answer', ` legacyId="${pair.legacyId}"`);
      const answerLine = lineNumberAt(source.indexOf(pair.answer, pair.start));
      output.push(...pair.answer.split('\n').map((line, offset) => prose(line, answerLine + offset)));
      close('Answer');
      close('QuizItem');
      index = lineNumberAt(pair.end);
    } else if (line === quizOpener && quizByLine.has(index + 1)) {
      open('Quiz');
      inQuiz = true;
    } else if (line === ':::' && inQuiz) {
      close('Quiz');
      inQuiz = false;
    } else if (line === ':::' && index === skipMediaFence) {
      skipMediaFence = -1;
    } else if (line === ':::' && teachingCallout) {
      close('Callout');
      teachingCallout = false;
    } else if (line === ':::' && tableWrapper) {
      close('div');
      tableWrapper = false;
    } else if (/^### Case \d+: /.test(line)) {
      closeCase();
      const heading = anchors.headings.find(({ text, depth }) =>
        depth === 3 && normalizeQuotes(text) === normalizeQuotes(line.slice(4)));
      if (!heading) unsupported(index, 'cannot match this case heading to a published ID');
      open('CaseCard', ` id="${heading?.id}"`);
      output.push(prose(line, index), '');
      inCase = true;
    } else if (line === '**How does this change management?**' && inCase && !interpretation) {
      output.push('<details class="lesson-answer">', '<summary>How does this change management?</summary>', '');
      interpretation = true;
    } else if (/^::: \{\.callout-(tip|note|caution|warning)\}$/.test(line) && !teachingCallout) {
      const kind = /^::: \{\.callout-(\w+)/.exec(line)[1];
      const end = lines.indexOf(':::', index + 1);
      const contents = lines.slice(index + 1, end).filter(Boolean);
      if (end < 0 || !contents.length) unsupported(index, 'empty or unterminated callout');
      if (kind === 'tip' && contents.every((line) => line.startsWith('<img '))) {
        skipMediaFence = end;
      } else {
        open('Callout', ` kind="${kind}"`);
        teachingCallout = true;
      }
    } else if (line === '::: {.table-responsive tabindex="0" role="region" aria-label="Comparison table"}' && !tableWrapper) {
      output.push('<div class="lesson-table-region" tabIndex="0" role="region" aria-label="Comparison table">', '');
      tableWrapper = true;
    } else if (/^<img src="(?:gifs|images)\/[^"]+" style="[^"]+" alt="[^"]+"\s*\/?>$/.test(line)) {
      const [img] = elements(parseFragment(line));
      const [, directory, file] = /^(gifs|images)\/(.+)$/.exec(attr(img, 'src'));
      const alt = attr(img, 'alt');
      const credit = mediaCredit(module.number, file);
      const style = attr(img, 'style');
      if (!['width:100%; border-radius:4px;', 'max-width:100%;', 'max-width:400px; width:100%; border-radius:4px;',
        'width:100%;', 'width:100%; margin-top:16px;'].includes(style)) unsupported(index, `unmapped image styling: ${style}`);
      if (!credit) unsupported(index, `no temporary credit assignment for ${file}`);
      const component = file.endsWith('.gif') ? 'Clip' : 'Figure';
      imports.add(component);
      const folder = component === 'Figure' && directory === 'gifs' ? ' directory="gifs"' : '';
      const maxWidth = style.startsWith('max-width:400px') ? ' maxWidth={400}' : '';
      output.push('', `<${component}${folder} file="${props(file)}" alt="${props(alt)}" credit="${credit}"${maxWidth} />`, '');
    } else if (line === '<div class="lecture-list">' && !lectures) {
      lectures = true;
    } else if (lectures && line === '</div>') {
      lectures = false;
    } else if (lectures && lectureRow.test(line)) {
      const [, href, title, source] = lectureRow.exec(line);
      const property = (value) => props(decodeHtml(value));
      imports.add('ResourceLink');
      output.push(`<ResourceLink href="${property(href)}" title="${property(title)}" source="${property(source)}" />`, '');
    } else if ((lectures || inQuiz) && !line.trim()) {
      continue;
    } else if (line.startsWith(':::') || lectures || inQuiz) {
      unsupported(index, `unsupported block: ${line.trim()}`);
    } else {
      if (line === '---' || line.startsWith('## ')) closeCase();
      output.push(prose(line, index));
    }
  }
  closeCase();
  if (teachingCallout || tableWrapper || lectures || inQuiz) unsupported(lines.length - 1, 'unterminated block');
  if (errors.length) throw new Error(errors.join('\n'));
  const metadata = ['---', `module: "${module.number}"`, ...Object.entries(fields).map(([key, value]) => `${key}: ${JSON.stringify(value)}`), '---'];
  const components = [...imports].sort().map((name) => `import ${name} from '../../components/lesson/${name}.astro';`);
  return {
    mdx: `${metadata.join('\n')}\n\n${components.join('\n')}\n\n${output.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`,
    anchors,
  };
}

if (import.meta.main) {
  const [stem] = process.argv.slice(2);
  const { mdx } = await convertModule(stem);
  const draft = new URL(`.astro/pilot/${stem}-draft.mdx`, site);
  await mkdir(new URL('.', draft), { recursive: true });
  await writeFile(draft, mdx);
  console.log(`Review the draft at ${draft.pathname}. Lesson files are edited separately.`);
}
