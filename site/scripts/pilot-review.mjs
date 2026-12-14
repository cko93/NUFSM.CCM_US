import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { parse, parseFragment } from 'parse5';
import { markdownToHtml } from 'satteri';
import { countModules } from './module-counts.mjs';
import { publishedModule, snapshotAnchors } from './pilot-anchors.mjs';
import { moduleCredits } from './pilot-credits.mjs';
import {
  anchorFile, assetPath, attr, convertedModules, elements, frontmatter, hasAttr, normalize, normalizeQuotes, qmdMedia, qmdQuiz,
  readText, repository, site, textContent,
} from './pilot-source.mjs';

const base = '/NUFSM.CCM_US/';
const origin = 'https://static.invalid';
const ignoredChrome = new Set(['media attribution', 'playback status', 'playback control', 'answer disclosure', 'callout label']);
const block = new Set(['article', 'section', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'li', 'td', 'th', 'figcaption', 'summary', 'br', 'hr']);

function isChrome(node) {
  const classes = (attr(node, 'class') ?? '').split(/\s+/);
  return ['script', 'style'].includes(node.tagName) || ignoredChrome.has(attr(node, 'data-pilot-added'))
    || classes.some((name) => ['lecture-play', 'callout-title-container'].includes(name));
}

export function textBlocks(root, imageMarker) {
  const parts = [];
  function visit(node) {
    if (isChrome(node)) return;
    if (node.nodeName === '#text') {
      parts.push(node.value);
      return;
    }
    if (node.tagName === 'img' && imageMarker) {
      parts.push('\n\0', imageMarker(attr(node, 'src')), '\n\0');
      return;
    }
    const boundary = block.has(node.tagName) || (attr(node, 'class') ?? '').split(/\s+/).includes('lecture-card');
    if (boundary) parts.push('\n\0');
    if (attr(node, 'class') === 'lecture-src') parts.push(' ');
    for (const child of node.childNodes ?? []) visit(child);
    if (boundary) parts.push('\n\0');
  }
  visit(root);
  return parts.join('').split('\n\0').map(normalize).filter(Boolean);
}

const escaped = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

export async function sourceHtml(markdown) {
  const body = markdown
    .replace(/^:{3,}(?:[ \t]+\{(?:\.callout-(?:tip|note|caution|warning)(?: collapse="true")?|\.table-responsive tabindex="0" role="region" aria-label="Comparison table")\})?[ \t]*$/gm, '')
    .replace(/^(\*\*How does this change management\?\*\*)\n(?!\n)/gm, '$1\n\n')
    .replace(/^!\[([^\]\n]*)\]\((images\/[^)\n]+)\)\{fig-align="center" width="\d+"\}$/gm,
      (_, caption, file) => `<figure><img src="${escaped(file)}" alt="${escaped(caption)}">${caption ? `<figcaption>${escaped(caption)}</figcaption>` : ''}</figure>`);
  const { html } = markdownToHtml(body, { features: { gfm: true, smartPunctuation: false, rawHtml: true } });
  return parseFragment(html);
}

function differences(before, after) {
  const common = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      common[i][j] = before[i] === after[j]
        ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const changes = [];
  for (let i = 0, j = 0; i < before.length || j < after.length;) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      i++;
      j++;
    } else if (j < after.length && (i === before.length || common[i][j + 1] > common[i + 1][j])) {
      changes.push(`+ [${j + 1}] ${after[j++]}`);
    } else {
      changes.push(`- [${i + 1}] ${before[i++]}`);
    }
  }
  return changes;
}

function links(root) {
  return [...elements(root)].filter((node) => node.tagName === 'a' && !isChrome(node))
    .filter((node) => {
      for (let parent = node.parentNode; parent; parent = parent.parentNode) {
        if (isChrome(parent)) return false;
      }
      return hasAttr(node, 'href');
    }).map((node) => attr(node, 'href'));
}

const mediaNodes = (root) => [...elements(root)].filter(({ tagName }) => tagName === 'img');
function mediaName(src, lessonUrl) {
  const path = new URL(src, lessonUrl).pathname;
  return (path.startsWith(base) ? path.slice(base.length) : path).split('/').map(decodeURIComponent).join('/');
}

function checkIds(nodes, inventory, errors) {
  const ids = new Map();
  for (const node of nodes.filter((item) => hasAttr(item, 'id'))) {
    const id = attr(node, 'id');
    if (!id || ids.has(id)) errors.push(`Empty or duplicate ID: ${JSON.stringify(id)}`);
    ids.set(id, node);
  }
  for (const { id, depth, text } of inventory.headings) {
    const heading = ids.get(id);
    if (heading?.tagName !== `h${depth}` || normalizeQuotes(normalize(textContent(heading))) !== normalizeQuotes(text)) {
      errors.push(`Missing or incorrect heading target: ${id}`);
    }
  }
  for (const id of inventory.quiz) {
    if (ids.get(id)?.tagName !== 'details') errors.push(`Missing quiz disclosure ID: ${id}`);
  }
  for (const id of inventory.extraIds) {
    if (!ids.has(id)) errors.push(`Missing lesson ID: ${id}`);
  }
  for (const id of inventory.tocIds) {
    if (!ids.has(id)) errors.push(`Missing legacy TOC ID: ${id}`);
  }
  for (const { id, target } of inventory.tocTargets) {
    if (attr(ids.get(id) ?? {}, 'href') !== `#${encodeURIComponent(target)}`) errors.push(`Legacy TOC link ${id} must target #${target}.`);
  }
  for (const node of nodes) {
    const href = attr(node, 'href');
    if (href?.startsWith('#') && !ids.has(decodeURIComponent(href.slice(1)))) errors.push(`Unresolvable link: ${href}`);
  }
}

async function identityViolations(root) {
  const matches = [];
  for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !/\.(?:html|mdx?|[cm]?[jt]sx?|json|css|svg|astro|txt|xml)$/i.test(file.name)) continue;
    const path = `${file.parentPath}/${file.name}`;
    if (/northwestern/i.test(await readText(path))) matches.push(path);
  }
  return matches;
}

async function reviewModuleBuild(dist, number, stem, { htmlByPath, creditIds, creditData, assets, counts, branding, generated }) {
  const lessonUrl = new URL(`${base}modules/${stem}.html`, origin);
  const resolveLink = (href) => new URL(href.replace(/\.qmd(?=[#?]|$)/, '.html'), lessonUrl).href;
  const orderedMedia = (src) => `[Image] ${mediaName(src, lessonUrl)}`;
  const errors = [];
  const [source, published, anchors] = await Promise.all([
    readText(new URL(`modules/${stem}.qmd`, repository)),
    publishedModule(stem),
    readText(anchorFile(stem)).then(JSON.parse),
  ]);
  const nodes = htmlByPath.get(lessonUrl.pathname);
  const article = nodes.find((node) => hasAttr(node, 'data-pilot-text'));
  const publishedArticle = [...elements(published)].find((node) => attr(node, 'id') === 'quarto-document-content');
  if (!article || !publishedArticle) throw new Error(`Could not locate the ${stem} teaching article in both rendered pages.`);
  checkIds(nodes, anchors, errors);
  if (JSON.stringify(anchors) !== JSON.stringify(await snapshotAnchors(stem, published))) {
    errors.push('The checked-in snapshot differs from the published lesson. Review and refresh the baseline.');
  }

  const { fields, body } = frontmatter(source);
  const parsedSource = await sourceHtml(body);
  const metadata = [fields.title, fields.subtitle].filter(Boolean);
  const expectedText = [...metadata, ...textBlocks(parsedSource)];
  const mdxText = textBlocks(article);
  const oldText = textBlocks(publishedArticle);
  const textDiff = differences(expectedText, mdxText);
  if (textDiff.length) errors.push('QMD and rendered MDX text differ.');
  const orderDiff = differences([...metadata, ...textBlocks(parsedSource, orderedMedia)], textBlocks(article, orderedMedia));
  if (orderDiff.length) errors.push('QMD and rendered MDX interleaving of text and media differs.');

  const expectedLinks = links(parsedSource).map(resolveLink);
  const mdxLinks = links(article).map((href) => new URL(href, lessonUrl).href);
  const oldLinks = anchors.links.map(resolveLink);
  const linkDiff = differences(expectedLinks, mdxLinks);
  if (linkDiff.length) errors.push('QMD and rendered MDX authored links differ.');
  for (const href of mdxLinks) {
    const target = new URL(href);
    if (target.origin !== origin || !target.pathname.startsWith(`${base}modules/`)) continue;
    const targetNodes = htmlByPath.get(target.pathname);
    if (!(await stat(new URL(target.pathname.slice(base.length), dist)).catch(() => undefined))?.isFile()
        || (target.hash && targetNodes && !targetNodes.some((node) => attr(node, 'id') === decodeURIComponent(target.hash.slice(1))))) {
      errors.push(`Broken lesson link: ${target.pathname}${target.hash}`);
    }
  }

  const expectedAssets = qmdMedia(source);
  const sourceImages = mediaNodes(parsedSource);
  const renderedImages = mediaNodes(article);
  const mdxPaths = renderedImages.map((node) => mediaName(attr(node, 'src'), lessonUrl));
  const expectedPaths = expectedAssets.map(({ directory, file }) => `modules/${directory}/${file}`);
  const mediaDiff = differences(expectedPaths, mdxPaths);
  if (mediaDiff.length) errors.push('QMD and rendered MDX media paths or sequence differ.');
  const oldPaths = mediaNodes(publishedArticle).map((node) => mediaName(attr(node, 'src'), lessonUrl));

  for (const [index, { directory, file }] of expectedAssets.entries()) {
    const path = assetPath(directory, file);
    const element = renderedImages[index];
    const asset = assets[path];
    if (!element || !asset || attr(element, 'src') !== base + path
        || attr(element, 'width') !== String(asset.width) || attr(element, 'height') !== String(asset.height)
        || attr(element, 'loading') !== 'lazy' || attr(element, 'decoding') !== 'async' || !attr(element, 'alt')?.trim()
        || !(await stat(new URL(path, dist)).catch(() => undefined))?.isFile()) {
      errors.push(`Invalid or missing rendered asset: ${path}`);
    }
    const sourceAlt = sourceImages[index] && attr(sourceImages[index], 'alt');
    if (sourceAlt && normalize(sourceAlt) !== normalize(attr(element ?? {}, 'alt') ?? '')) {
      errors.push(`Authored alt text differs: ${path}`);
    }
  }

  const clips = nodes.filter((node) => hasAttr(node, 'data-clip'));
  const quizzes = nodes.filter((node) => hasAttr(node, 'data-quiz-item'));
  const numbers = counts.find((row) => row.stem === stem);
  if (numbers.media !== numbers.mdxMedia || clips.length !== expectedAssets.filter(({ file }) => /\.gif$/i.test(file)).length
      || numbers.quiz !== numbers.mdxQuiz || quizzes.length !== numbers.quiz) errors.push('Media or quiz counts differ.');
  const pending = new Set();
  for (const figure of [...elements(article)].filter((node) => (attr(node, 'class') ?? '').split(/\s+/).includes('lesson-media'))) {
    const children = [...elements(figure)];
    const clip = hasAttr(figure, 'data-clip');
    const credit = children.find((node) => attr(node, 'data-pilot-added') === 'media attribution');
    if (!credit && !clip && number === '01') continue; // Several original M01 diagrams have no individual row.
    const link = credit && [...elements(credit)].find((node) => node.tagName === 'a');
    const url = new URL(attr(link ?? {}, 'href') ?? '', lessonUrl);
    const creditId = decodeURIComponent(url.hash.slice(1));
    const row = creditData[creditId];
    if ((clip && !children.some((node) => hasAttr(node, 'data-clip-toggle')))
        || url.origin !== origin || url.pathname !== `${base}credits.html` || !row || !creditIds.has(creditId)) {
      errors.push(`Missing specific credit or clip controls: ${attr(mediaNodes(figure)[0] ?? {}, 'src')}`);
    }
    if (row?.contributor === 'Contributor pending') {
      pending.add(`${row.title} (${creditId})`);
      if (!textContent(credit).includes('Credit pending')) errors.push(`Missing pending-credit label for ${creditId}.`);
    }
  }

  const quizDiff = [];
  const pairs = qmdQuiz(source, `modules/${stem}.qmd`);
  for (const [index, item] of quizzes.entries()) {
    const children = [...elements(item)];
    const pair = pairs[index];
    if (!pair) continue;
    const id = `m${number}-q${pair.number}`;
    const disclosure = children.find(({ tagName }) => tagName === 'details');
    if (attr(item, 'id') !== id || !disclosure || hasAttr(disclosure, 'open')
        || attr(disclosure, 'id') !== anchors.quiz[index]) {
      errors.push(`Incorrect quiz ID or disclosure for ${id}.`);
    }
    for (const role of ['question', 'answer']) {
      const attrName = `data-quiz-${role}`;
      const parts = children.filter((node) => hasAttr(node, attrName));
      if (parts.length !== 1 || !normalize(textContent(parts[0]))) errors.push(`Invalid quiz content: ${attr(item, 'id')} ${attrName}`);
      const before = textBlocks(await sourceHtml(pair[role]));
      const after = parts[0] ? textBlocks(parts[0]) : [];
      const changes = differences(before, after);
      if (changes.length) quizDiff.push(`  ${id} ${role}`, ...changes);
    }
  }
  if (quizDiff.length) errors.push('QMD and rendered MDX quiz pairs differ.');
  const cases = nodes.filter((node) => hasAttr(node, 'data-case'));
  const expectedCases = anchors.headings.filter(({ depth, text }) => depth === 3 && /^Case \d+: /.test(text));
  if (cases.length !== expectedCases.length || expectedCases.some(({ id }, index) =>
    attr(cases[index] ?? {}, 'aria-labelledby') !== id || ![...elements(cases[index] ?? {})].some((node) => attr(node, 'id') === id))) {
    errors.push('Case cards or their labelled headings differ from the legacy integration cases.');
  }
  if (clips.length && !nodes.some((node) => hasAttr(node, 'data-pause-all'))) errors.push('Missing page-level Pause all clips control.');
  if (branding.length) errors.push(`Disallowed institutional name in ${branding.join(', ')}`);

  // Quarto joins the management label and the first paragraph. The MDX
  // disclosure gives that label its own block.
  const publishedBaseline = expectedText.join('\n').replace(/^How does this change management\?\n/gm,
    'How does this change management? ').split('\n');
  const section = (title, lines) => [`## ${title}`, '', lines.length ? `\`\`\`diff\n${lines.join('\n')}\n\`\`\`` : 'No differences.', ''].join('\n');
  await writeFile(new URL(`m${number}-review.md`, generated), [
    `# M${number} conversion review`, '',
    `QMD ${expectedText.length} blocks, Astro ${mdxText.length} blocks, published Quarto ${oldText.length} blocks.`, '',
    'The prose comparison omits generated playback controls, credit links, disclosure labels, navigation and callout labels. Management prompts retain their wording as disclosure summaries. Published text drift ignores curly and straight quote differences.', '',
    `${anchors.headings.length} lesson headings, ${anchors.quiz.length} quiz IDs, ${anchors.tocIds.length} TOC IDs and ${anchors.extraIds.length} other lesson IDs checked.`, '',
    `Pending credits on this page: ${pending.size ? [...pending].join('; ') : 'none'}.`, '',
    section('QMD → rendered MDX text', textDiff),
    section('QMD → rendered MDX links', linkDiff),
    section('QMD → rendered MDX media', mediaDiff),
    section('QMD → rendered MDX reading order (including media)', orderDiff),
    section('QMD → rendered MDX quiz pairs', quizDiff),
    section('Published Quarto → QMD text drift', differences(oldText.map(normalizeQuotes), publishedBaseline.map(normalizeQuotes))),
    section('Published Quarto → QMD link drift', differences(oldLinks, expectedLinks)),
    section('Published Quarto → QMD media drift', differences(oldPaths, expectedPaths)),
    section('Validation errors', errors),
  ].join('\n'));
  await Promise.all([
    writeFile(new URL(`m${number}-qmd-text.txt`, generated), expectedText.join('\n') + '\n'),
    writeFile(new URL(`m${number}-mdx-text.txt`, generated), mdxText.join('\n') + '\n'),
  ]);
  return errors;
}

export async function reviewModuleBuilds(dist, selected) {
  const modules = await convertedModules();
  const targets = selected ? modules.filter(({ stem }) => stem === selected) : modules;
  if (!targets.length) throw new Error(`No converted module: ${selected}`);
  const generated = new URL('.astro/pilot/', site);
  await mkdir(generated, { recursive: true });
  const [creditIds, creditData, assets, counts, branding] = await Promise.all([
    readText(new URL('credits.html', dist)).then((html) => new Set([...elements(parse(html))].map((node) => attr(node, 'id')).filter(Boolean))),
    moduleCredits(),
    readText(new URL('assets.json', generated)).then(JSON.parse),
    countModules(),
    Promise.all([identityViolations(new URL('src/', site)), identityViolations(dist)]).then((matches) => matches.flat()),
  ]);
  const htmlByPath = new Map(await Promise.all(modules.map(async ({ stem }) => {
    const path = `modules/${stem}.html`;
    const html = await readText(new URL(path, dist)).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    return [base + path, [...elements(parse(html))]];
  })));
  const summary = ['# Module conversion review', '',
    '| Module | QMD media/quiz | MDX media/quiz | Result |', '| --- | ---: | ---: | --- |'];
  const failures = [];
  for (const { number, stem } of targets) {
    const report = `m${number}-review.md`;
    const errors = await reviewModuleBuild(dist, number, stem, { htmlByPath, creditIds, creditData, assets, counts, branding, generated })
      .catch(async (error) => {
        await writeFile(new URL(report, generated), `# M${number} conversion review\n\nReview failed: ${error.message}\n`);
        return [error.message];
      });
    const row = counts.find((item) => item.stem === stem);
    summary.push(`| M${number} | ${row.media}/${row.quiz} | ${row.mdxMedia}/${row.mdxQuiz} | [${errors.length ? 'Failed' : 'Passed'}](${report}) |`);
    if (errors.length) failures.push(`M${number}: ${errors.join(' ')}`);
  }
  const summaryFile = new URL(selected ? `m${targets[0].number}-summary.md` : 'module-review-summary.md', generated);
  await writeFile(summaryFile, summary.join('\n') + '\n');
  if (failures.length) throw new Error(`${failures.join('\n')}\nSee ${summaryFile.pathname}`);
  console.log(`Text, links, media, reading order, quiz pairs and legacy anchors match for ${targets.length} module(s). See ${summaryFile.pathname}`);
}

if (import.meta.main) await reviewModuleBuilds(new URL('dist/', site), process.argv[2]);
