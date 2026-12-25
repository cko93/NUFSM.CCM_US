import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import { checkCounts, countModules, total } from './module-counts.mjs';
import { moduleCredits } from './credits.mjs';
import reviewLinks from '../src/content/review-links.json' with { type: 'json' };
import {
  anchorFile, assetPath, attr, clickToPlayPilotStems, convertedModules, elements, frontmatter, hasAttr, mdxMedia, normalize, normalizeQuotes,
  modules as manifest, posterPath, readText, site, textContent,
} from './pilot-source.mjs';

const base = '/NUFSM.CCM_US/';
const origin = 'https://static.invalid';
const ignoredChrome = new Set(['media attribution', 'playback status', 'playback control', 'clip caption', 'answer disclosure', 'callout label', 'quiz feedback']);
const block = new Set(['article', 'section', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'li', 'td', 'th', 'figcaption', 'summary', 'br', 'hr']);

function isChrome(node) {
  const classes = (attr(node, 'class') ?? '').split(/\s+/);
  return ['script', 'style'].includes(node.tagName) || ignoredChrome.has(attr(node, 'data-pilot-added'))
    || classes.some((name) => ['lecture-play', 'callout-title-container'].includes(name));
}

export function textBlocks(root, imageMarker, approvedLinks = new Set()) {
  const parts = [];
  function visit(node) {
    if (isChrome(node) || approvedLinks.has(node)) return;
    if (node.nodeName === '#text') {
      parts.push(node.value);
      return;
    }
    if (node.tagName === 'img' && imageMarker) {
      parts.push('\n\0', imageMarker(attr(node, 'src'), node), '\n\0');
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

function links(root, approvedLinks = new Set()) {
  return [...elements(root)].filter((node) => node.tagName === 'a' && !isChrome(node))
    .filter((node) => {
      for (let parent = node.parentNode; parent; parent = parent.parentNode) {
        if (isChrome(parent) || approvedLinks.has(parent)) return false;
      }
      return hasAttr(node, 'href');
    }).map((node) => attr(node, 'href'));
}

function checkReviewLinks(article, stem, htmlByPath, errors) {
  const expected = new Map(Object.entries(reviewLinks).filter(([, link]) => link.from === stem));
  const approved = new Set();
  const reviewed = [];
  let section;
  for (const node of elements(article)) {
    if (/^h[2-6]$/.test(node.tagName)) section = attr(node, 'id');
    if (!hasAttr(node, 'data-review-link')) continue;
    const id = attr(node, 'data-review-link');
    const link = expected.get(id);
    const destination = manifest.find(({ number }) => number === link?.module);
    const path = destination && `${base}modules/${destination.stem}.html`;
    const href = path && `${path}#${encodeURIComponent(link.section)}`;
    const rendered = [...elements(node)];
    if (!link || section !== link.fromSection || node.tagName !== 'p' || rendered.length !== 2
        || rendered[1].tagName !== 'a' || attr(rendered[1], 'href') !== href
        || normalize(textContent(node)) !== `Review: ${link.label}`
        || !hasAttr(node, 'data-pagefind-ignore')
        || !htmlByPath.get(path)?.some((target) => attr(target, 'id') === link.section)) {
      errors.push(`Invalid or undeclared review link: ${id}`);
      continue;
    }
    approved.add(node);
    reviewed.push(`- ${section} → ${href}`);
    expected.delete(id);
  }
  if (expected.size) errors.push(`Missing declared review links: ${[...expected.keys()].join(', ')}`);
  return { approved, reviewed };
}

function checkSequence(nodes, stem, errors) {
  const index = manifest.findIndex((module) => module.stem === stem);
  const previous = manifest[index - 1];
  const next = manifest[index + 1];
  const nav = nodes.find((node) => node.tagName === 'nav' && attr(node, 'aria-label') === 'Module sequence');
  const expected = [
    ...(previous ? [[`${base}modules/${previous.stem}.html`, `Previous · ${previous.number} ${previous.title}`, 'prev']] : []),
    next ? [`${base}modules/${next.stem}.html`, `Next · ${next.number} ${next.title}`, 'next']
      : [`${base}index.html#modules`, 'Back to curriculum', null],
  ];
  const rendered = nav && [...elements(nav)].filter(({ tagName }) => tagName === 'a')
    .map((node) => [attr(node, 'href'), normalize(textContent(node)), attr(node, 'rel') ?? null]);
  if (!nav || !hasAttr(nav, 'data-pagefind-ignore') || JSON.stringify(rendered) !== JSON.stringify(expected)) {
    errors.push('Module sequence links differ from the display order.');
  }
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

function enclosingClip(node) {
  for (let current = node?.parentNode; current; current = current.parentNode) {
    if (current.tagName === 'figure' && hasAttr(current, 'data-clip')) return current;
  }
}

async function reviewModuleBuild(dist, number, stem, mdx, { htmlByPath, creditIds, creditData, assets, counts, branding, generated }) {
  const lessonUrl = new URL(`${base}modules/${stem}.html`, origin);
  const orderedMedia = (src, node) => {
    const clip = enclosingClip(node);
    const canonical = clip && attr(clip, 'data-clip-mode') === 'click-to-play' ? attr(clip, 'data-clip-src') : src;
    return `[Image] ${mediaName(canonical, lessonUrl)}`;
  };
  const label = `src/content/modules/${stem}.mdx`;
  const errors = [];
  const anchors = JSON.parse(await readText(anchorFile(stem)));
  const nodes = htmlByPath.get(lessonUrl.pathname);
  const article = nodes.find((node) => hasAttr(node, 'data-pilot-text'));
  if (!article) throw new Error(`Could not locate the ${stem} teaching article in the built page.`);
  checkIds(nodes, anchors, errors);
  checkSequence(nodes, stem, errors);
  const { approved, reviewed } = checkReviewLinks(article, stem, htmlByPath, errors);

  // Title and subtitle come from the MDX frontmatter and must render as the page heading.
  const { fields } = frontmatter(mdx);
  const mdxText = textBlocks(article, undefined, approved);
  if (mdxText[0] !== normalize(fields.title) || mdxText[1] !== normalize(fields.subtitle)) {
    errors.push('The rendered lesson does not start with the MDX title and subtitle.');
  }
  if (mdxText.length < 10) errors.push('The rendered lesson has almost no teaching text.');

  const mdxLinks = links(article, approved).map((href) => new URL(href, lessonUrl).href);
  for (const href of mdxLinks) {
    const target = new URL(href);
    if (target.origin !== origin) continue;
    if (/\.qmd$/i.test(target.pathname)) errors.push(`Link to a retired QMD source: ${target.pathname}`);
    if (!target.pathname.startsWith(`${base}modules/`)) continue;
    const targetNodes = htmlByPath.get(target.pathname);
    if (!(await stat(new URL(target.pathname.slice(base.length), dist)).catch(() => undefined))?.isFile()
        || (target.hash && targetNodes && !targetNodes.some((node) => attr(node, 'id') === decodeURIComponent(target.hash.slice(1))))) {
      errors.push(`Broken lesson link: ${target.pathname}${target.hash}`);
    }
  }

  // Every authored Clip/Figure renders in source order, with real dimensions, lazy loading and its alt text.
  const expectedAssets = mdxMedia(mdx, label);
  const renderedImages = mediaNodes(article);
  if (renderedImages.length !== expectedAssets.length) {
    errors.push(`Rendered ${renderedImages.length} images but the MDX authors ${expectedAssets.length}.`);
  }
  for (const [index, { component, directory, file, darkFile, alt, clickToPlay }] of expectedAssets.entries()) {
    const path = assetPath(directory, file);
    const element = renderedImages[index];
    const asset = assets[path];
    const clipFigure = enclosingClip(element);
    const expectedPilot = component === 'Clip' && clickToPlayPilotStems.has(stem);
    if (component === 'Clip' && Boolean(clickToPlay) !== expectedPilot) {
      errors.push(`Unexpected clickToPlay scope for ${stem}: ${path}`);
    }
    if (expectedPilot) {
      const pPath = posterPath(file);
      const pAsset = assets[pPath];
      if (!element || !asset || !pAsset || !clipFigure
          || attr(clipFigure, 'data-clip-mode') !== 'click-to-play'
          || attr(clipFigure, 'data-clip-state') !== 'stopped'
          || attr(clipFigure, 'data-clip-src') !== base + path
          || attr(element, 'src') !== base + pPath
          || attr(element, 'width') !== String(asset.width) || attr(element, 'height') !== String(asset.height)
          || pAsset.width !== asset.width || pAsset.height !== asset.height
          || attr(element, 'loading') !== 'lazy' || attr(element, 'decoding') !== 'async' || !attr(element, 'alt')?.trim()
          || !(await stat(new URL(pPath, dist)).catch(() => undefined))?.isFile()
          || !(await stat(new URL(path, dist)).catch(() => undefined))?.isFile()) {
        errors.push(`Invalid, missing or unpaired click-to-play asset: ${path}`);
      }
    } else if (!element || !asset || attr(element, 'src') !== base + path
        || (clipFigure && attr(clipFigure, 'data-clip-mode') === 'click-to-play')
        || attr(element, 'width') !== String(asset.width) || attr(element, 'height') !== String(asset.height)
        || attr(element, 'loading') !== 'lazy' || attr(element, 'decoding') !== 'async' || !attr(element, 'alt')?.trim()
        || !(await stat(new URL(path, dist)).catch(() => undefined))?.isFile()) {
      errors.push(`Invalid, missing or out-of-order rendered asset: ${path}`);
    }
    if (darkFile) {
      const dPath = assetPath(directory, darkFile);
      const picture = element?.parentNode;
      const source = picture?.tagName === 'picture'
        ? [...elements(picture)].find((node) => node.tagName === 'source' && hasAttr(node, 'data-theme-source'))
        : undefined;
      if (!source || !hasAttr(picture, 'data-themed-figure')
          || attr(source, 'media') !== 'screen and (prefers-color-scheme: dark)'
          || attr(source, 'srcset') !== base + dPath
          || !(await stat(new URL(dPath, dist)).catch(() => undefined))?.isFile()) {
        errors.push(`Invalid or missing dark themed figure source: ${dPath}`);
      }
    }
    if (element && normalize(alt) !== normalize(attr(element, 'alt') ?? '')) {
      errors.push(`Rendered alt text differs from the MDX: ${path}`);
    }
  }

  const clips = nodes.filter((node) => hasAttr(node, 'data-clip'));
  const quizzes = nodes.filter((node) => hasAttr(node, 'data-quiz-item'));
  const numbers = counts.find((row) => row.stem === stem);
  if (clips.length !== expectedAssets.filter(({ file }) => /\.gif$/i.test(file)).length
      || quizzes.length !== numbers.quiz) errors.push('Rendered clip or quiz counts differ from the MDX.');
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
    if (row?.pending) {
      pending.add(`${row.title} (${creditId})`);
      if (!credit || !textContent(credit).includes('Contributor pending')) errors.push(`Missing pending-credit label for ${creditId}.`);
    }
  }

  // Quiz items render in MDX order with their own closed answer disclosure.
  for (const [index, item] of quizzes.entries()) {
    const children = [...elements(item)];
    const id = numbers.quizIds[index];
    const disclosure = children.find(({ tagName }) => tagName === 'details');
    if (!new RegExp(`^m${number}-q\\d+$`).test(id ?? '') || attr(item, 'id') !== id || !disclosure || hasAttr(disclosure, 'open')
        || (hasAttr(disclosure, 'id') && !anchors.quiz.includes(attr(disclosure, 'id')))) {
      errors.push(`Incorrect quiz ID or disclosure for ${attr(item, 'id') ?? `item ${index + 1}`}.`);
    }
    for (const role of ['question', 'answer']) {
      const attrName = `data-quiz-${role}`;
      const parts = children.filter((node) => hasAttr(node, attrName));
      if (parts.length !== 1 || !normalize(textContent(parts[0]))
          || (role === 'answer' && !hasAttr(parts[0], 'data-pagefind-ignore'))) {
        errors.push(`Invalid quiz content: ${attr(item, 'id')} ${attrName}`);
      }
    }
  }
  const cases = nodes.filter((node) => hasAttr(node, 'data-case'));
  const expectedCases = anchors.headings.filter(({ depth, text }) => depth === 3 && /^Case \d+: /.test(text));
  if (cases.length !== expectedCases.length || expectedCases.some(({ id }, index) =>
    attr(cases[index] ?? {}, 'aria-labelledby') !== id || ![...elements(cases[index] ?? {})].some((node) => attr(node, 'id') === id))) {
    errors.push('Case cards or their labelled headings differ from the legacy integration cases.');
  }
  if (clips.length && !nodes.some((node) => hasAttr(node, 'data-pause-all'))) errors.push('Missing page-level Pause all clips control.');
  if (branding.length) errors.push(`Disallowed institutional name in ${branding.join(', ')}`);

  const readingOrder = textBlocks(article, orderedMedia, approved);
  await writeFile(new URL(`m${number}-review.md`, generated), [
    `# M${number} lesson review`, '',
    `${mdxText.length} text blocks, ${expectedAssets.length} media references (${clips.length} clips), ${numbers.quiz} quiz items.`, '',
    `${anchors.headings.length} legacy headings, ${anchors.quiz.length} quiz IDs, ${anchors.tocIds.length} TOC IDs and ${anchors.extraIds.length} other lesson IDs checked.`, '',
    `Pending credits on this page: ${pending.size ? [...pending].join('; ') : 'none'}.`, '',
    '## Separately reviewed links', '', ...(reviewed.length ? reviewed : ['None.']), '',
    '## Validation errors', '', ...(errors.length ? errors.map((error) => `- ${error}`) : ['None.']), '',
    `The rendered reading order (text and media) is in m${number}-mdx-text.txt. Diff it against a previous build to review a content change.`, '',
  ].join('\n'));
  await writeFile(new URL(`m${number}-mdx-text.txt`, generated), readingOrder.join('\n') + '\n');
  return errors;
}

export async function reviewModuleBuilds(dist, selected) {
  const modules = await convertedModules();
  const targets = selected ? modules.filter(({ stem }) => stem === selected) : modules;
  if (!targets.length) throw new Error(`No module: ${selected}`);
  const generated = new URL('.astro/pilot/', site);
  await mkdir(generated, { recursive: true });
  const [creditIds, creditData, assets, counts, branding] = await Promise.all([
    readText(new URL('credits.html', dist)).then((html) => new Set(
      [...elements(parse(html))].filter(({ tagName }) => tagName === 'tr').map((node) => attr(node, 'id')).filter(Boolean),
    )),
    moduleCredits(),
    readText(new URL('assets.json', generated)).then(JSON.parse),
    countModules().then(checkCounts),
    Promise.all([
      identityViolations(new URL('src/', site)),
      identityViolations(dist),
    ]).then((matches) => matches.flat()),
  ]);
  const htmlByPath = new Map(await Promise.all(modules.map(async ({ stem }) => {
    const path = `modules/${stem}.html`;
    const html = await readText(new URL(path, dist)).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    return [base + path, [...elements(parse(html))]];
  })));
  const summary = ['# Module lesson review', '',
    '| Module | Media/quiz | Result |', '| --- | ---: | --- |'];
  const failures = [];
  for (const { number, stem, mdx } of targets) {
    const report = `m${number}-review.md`;
    const errors = await reviewModuleBuild(dist, number, stem, mdx, { htmlByPath, creditIds, creditData, assets, counts, branding, generated })
      .catch(async (error) => {
        await writeFile(new URL(report, generated), `# M${number} lesson review\n\nReview failed: ${error.message}\n`);
        return [error.message];
      });
    const row = counts.find((item) => item.stem === stem);
    summary.push(`| M${number} | ${row.media}/${row.quiz} | [${errors.length ? 'Failed' : 'Passed'}](${report}) |`);
    if (errors.length) failures.push(`M${number}: ${errors.join(' ')}`);
  }
  const summaryFile = new URL(selected ? `m${targets[0].number}-summary.md` : 'module-review-summary.md', generated);
  await writeFile(summaryFile, summary.join('\n') + '\n');
  if (failures.length) throw new Error(`${failures.join('\n')}\nSee ${summaryFile.pathname}`);
  console.log(`Legacy anchors, links, media, credits, quiz items and counts verified for ${targets.length} module(s). See ${summaryFile.pathname}`);
}

export async function checkQuizFeedbackMounts(dist) {
  const files = await readdir(dist, { recursive: true, withFileTypes: true });
  let count = 0;
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.html')) continue;
    const path = join(file.parentPath, file.name);
    const nodes = [...elements(parse(await readText(path)))];
    const items = nodes.filter((node) => hasAttr(node, 'data-quiz-item'));
    const mounts = nodes.filter((node) => hasAttr(node, 'data-quiz-feedback'));
    const hosts = nodes.filter((node) => hasAttr(node, 'data-quiz-feedback-host'));
    if (hosts.some((host) => !hasAttr(host.parentNode, 'data-quiz-feedback'))) {
      throw new Error(`${path}: feedback host exists outside a feedback mount.`);
    }
    for (const mount of mounts) {
      const item = mount.parentNode;
      const id = attr(item, 'id');
      if (!hasAttr(item, 'data-quiz-item') || !id || attr(mount, 'data-quiz-feedback') !== id
          || !hasAttr(mount, 'data-pagefind-ignore') || !hasAttr(mount, 'hidden')) {
        throw new Error(`${path}: feedback mounts must be hidden, excluded from Pagefind and bound to their own QuizItem ID.`);
      }
      if (mount.childNodes.filter((node) => hasAttr(node, 'data-quiz-feedback-host')).length !== 1) {
        throw new Error(`${path}: expected one feedback host for ${id}.`);
      }
    }
    for (const item of items) {
      if (item.childNodes.filter((node) => hasAttr(node, 'data-quiz-feedback')).length !== 1) {
        throw new Error(`${path}: expected one feedback mount for ${attr(item, 'id')}.`);
      }
    }
    count += items.length;
  }
  const expected = total(await countModules().then(checkCounts), 'quiz');
  if (count !== expected) throw new Error(`Expected ${expected} quiz items with feedback mounts, found ${count}.`);
  console.log(`${count} quiz feedback mounts match their QuizItem IDs.`);
}

if (import.meta.main) await reviewModuleBuilds(new URL('dist/', site), process.argv[2]);
