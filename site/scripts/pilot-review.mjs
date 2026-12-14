import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { parse, parseFragment } from 'parse5';
import { markdownToHtml } from 'satteri';
import { countModules } from './module-counts.mjs';
import { publishedModule } from './pilot-anchors.mjs';
import {
  anchorFile, assetPath, attr, elements, frontmatter, hasAttr, normalize, pilotStem, qmdMedia,
  readText, repository, site, textContent,
} from './pilot-source.mjs';

const base = '/NUFSM.CCM_US/';
const origin = 'https://static.invalid';
const lessonUrl = new URL(`${base}modules/${pilotStem}.html`, origin);
const ignoredChrome = new Set(['media attribution', 'playback status', 'playback control', 'answer disclosure']);
const block = new Set(['article', 'section', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'li', 'td', 'th', 'figcaption', 'summary', 'br', 'hr']);

function isChrome(node) {
  const classes = (attr(node, 'class') ?? '').split(/\s+/);
  return ['script', 'style'].includes(node.tagName) || ignoredChrome.has(attr(node, 'data-pilot-added'))
    || classes.some((name) => ['lecture-play', 'callout-title-container'].includes(name));
}

export function textBlocks(root) {
  const parts = [];
  function visit(node) {
    if (isChrome(node)) return;
    if (node.nodeName === '#text') {
      parts.push(node.value);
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
    .replace(/^:{3,}(?:\s+\{\.callout-(?:tip|note|caution|warning)(?: collapse="true")?\})?[ \t]*$/gm, '')
    .replace(/^!\[([^\]\n]*)\]\((images\/[^)\n]+)\)\{fig-align="center" width="\d+"\}$/gm,
      (_, caption, file) => `<figure><img src="${escaped(file)}" alt="${escaped(caption)}">${caption ? `<figcaption>${escaped(caption)}</figcaption>` : ''}</figure>`);
  const { html } = await markdownToHtml(body, { features: { gfm: true, smartPunctuation: false, rawHtml: true } });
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

const resolveLink = (href) => new URL(href.replace(/\.qmd(?=[#?]|$)/, '.html'), lessonUrl).href;
const mediaNodes = (root) => [...elements(root)].filter(({ tagName }) => tagName === 'img');
function mediaName(src) {
  const path = new URL(src, lessonUrl).pathname;
  return path.slice(base.length).split('/').map(decodeURIComponent).join('/');
}

function checkIds(nodes, inventory, errors) {
  const ids = new Map();
  for (const node of nodes.filter((item) => hasAttr(item, 'id'))) {
    const id = attr(node, 'id');
    if (!id || ids.has(id)) errors.push(`Empty or duplicate ID: ${JSON.stringify(id)}`);
    ids.set(id, node);
  }
  for (const { id, depth } of inventory.headings) {
    if (ids.get(id)?.tagName !== `h${depth}`) errors.push(`Missing heading ID: ${id}`);
  }
  for (const id of inventory.quiz) {
    if (ids.get(id)?.tagName !== 'details') errors.push(`Missing quiz disclosure ID: ${id}`);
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

export async function reviewPilotBuild(dist) {
  const errors = [];
  const [source, html, published, credits, anchors, assets, counts] = await Promise.all([
    readText(new URL(`modules/${pilotStem}.qmd`, repository)),
    readText(new URL(`modules/${pilotStem}.html`, dist)).then(parse),
    publishedModule(),
    readText(new URL('credits.html', dist)).then(parse),
    readText(anchorFile).then(JSON.parse),
    readText(new URL('.astro/pilot/assets.json', site)).then(JSON.parse),
    countModules(),
  ]);
  const nodes = [...elements(html)];
  const article = nodes.find((node) => hasAttr(node, 'data-pilot-text'));
  const publishedArticle = [...elements(published)].find((node) => attr(node, 'id') === 'quarto-document-content');
  if (!article || !publishedArticle) throw new Error('Could not locate the M01 teaching article in both rendered pages.');
  checkIds(nodes, anchors, errors);

  const { fields, body } = frontmatter(source);
  const parsedSource = await sourceHtml(body);
  const expectedText = [fields.title, fields.subtitle, ...textBlocks(parsedSource)];
  const mdxText = textBlocks(article);
  const oldText = textBlocks(publishedArticle);
  const textDiff = differences(expectedText, mdxText);
  if (textDiff.length) errors.push('QMD and rendered MDX text differ.');

  const expectedLinks = links(parsedSource).map(resolveLink);
  const mdxLinks = links(article).map(resolveLink);
  const oldLinks = anchors.links.map(resolveLink);
  const linkDiff = differences(expectedLinks, mdxLinks);
  if (linkDiff.length) errors.push('QMD and rendered MDX authored links differ.');

  const expectedAssets = qmdMedia(source);
  const sourceImages = mediaNodes(parsedSource);
  const renderedImages = mediaNodes(article);
  const mdxPaths = renderedImages.map((node) => mediaName(attr(node, 'src')));
  const expectedPaths = expectedAssets.map(({ directory, file }) => `modules/${directory}/${file}`);
  const mediaDiff = differences(expectedPaths, mdxPaths);
  if (mediaDiff.length) errors.push('QMD and rendered MDX media paths or sequence differ.');
  const oldPaths = mediaNodes(publishedArticle).map((node) => mediaName(attr(node, 'src')));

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

  const creditIds = new Set([...elements(credits)].map((node) => attr(node, 'id')).filter(Boolean));
  const clips = nodes.filter((node) => hasAttr(node, 'data-clip'));
  const quizzes = nodes.filter((node) => hasAttr(node, 'data-quiz-item'));
  const numbers = counts.find(({ stem }) => stem === pilotStem);
  if (numbers.media !== numbers.mdxMedia || clips.length !== numbers.media
      || numbers.quiz !== numbers.mdxQuiz || quizzes.length !== numbers.quiz) errors.push('M01 media or quiz counts differ.');
  for (const clip of clips) {
    const children = [...elements(clip)];
    const credit = children.find((node) => attr(node, 'data-pilot-added') === 'media attribution');
    const link = credit && [...elements(credit)].find((node) => node.tagName === 'a');
    const url = new URL(attr(link ?? {}, 'href') ?? '', lessonUrl);
    if (!children.some((node) => hasAttr(node, 'data-clip-toggle'))
        || url.origin !== origin || url.pathname !== `${base}credits.html`
        || !creditIds.has(decodeURIComponent(url.hash.slice(1))) || url.hash === '#curriculum-media') {
      errors.push('An M01 clip lacks playback controls or its specific credits anchor.');
    }
  }
  for (const item of quizzes) {
    const children = [...elements(item)];
    for (const attrName of ['data-quiz-question', 'data-quiz-answer']) {
      const parts = children.filter((node) => hasAttr(node, attrName));
      if (parts.length !== 1 || !normalize(textContent(parts[0]))) errors.push(`Invalid quiz content: ${attr(item, 'id')} ${attrName}`);
    }
  }
  if (!nodes.some((node) => hasAttr(node, 'data-pause-all'))) errors.push('Missing page-level Pause all clips control.');
  const branding = (await Promise.all([identityViolations(new URL('src/', site)), identityViolations(dist)])).flat();
  if (branding.length) errors.push(`Disallowed institutional name in ${branding.join(', ')}`);

  const section = (title, lines) => [`## ${title}`, '', lines.length ? `\`\`\`diff\n${lines.join('\n')}\n\`\`\`` : 'No differences.', ''].join('\n');
  const generated = new URL('.astro/pilot/', site);
  const report = new URL('m01-review.md', generated);
  await mkdir(generated, { recursive: true });
  await writeFile(report, [
    '# M01 conversion review', '',
    `QMD ${expectedText.length} blocks, Astro ${mdxText.length} blocks, published Quarto ${oldText.length} blocks.`, '',
    'Playback controls, credit links, disclosure controls, navigation, probe alt text and Quarto-generated callout labels are outside the authored prose comparison. Links and image sequence are checked separately. The two authored PSAX clip labels are visible captions.', '',
    section('QMD → rendered MDX text', textDiff),
    section('QMD → rendered MDX links', linkDiff),
    section('QMD → rendered MDX media', mediaDiff),
    section('Published Quarto → QMD text drift', differences(oldText, expectedText)),
    section('Published Quarto → QMD link drift', differences(oldLinks, expectedLinks)),
    section('Published Quarto → QMD media drift', differences(oldPaths, expectedPaths)),
    section('Validation errors', errors),
  ].join('\n'));
  await Promise.all([
    writeFile(new URL('m01-qmd-text.txt', generated), expectedText.join('\n') + '\n'),
    writeFile(new URL('m01-mdx-text.txt', generated), mdxText.join('\n') + '\n'),
  ]);
  if (errors.length) throw new Error(`${errors.join('\n')}\nSee ${report.pathname}`);
  console.log(`M01 text, links, media, quizzes, and legacy anchors match. Report: ${report.pathname}`);
}

if (import.meta.main) await reviewPilotBuild(new URL('dist/', site));
