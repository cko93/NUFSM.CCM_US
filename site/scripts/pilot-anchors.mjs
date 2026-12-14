import { mkdir, writeFile } from 'node:fs/promises';
import { parse } from 'parse5';
import {
  anchorFile, attr, convertedModules, elements, normalize, normalizeQuotes, readText, repository, textContent,
} from './pilot-source.mjs';

export async function publishedModule(stem) {
  return parse(await readText(new URL(`docs/modules/${stem}.html`, repository)));
}

export async function snapshotAnchors(stem, html) {
  html ??= await publishedModule(stem);
  const nodes = [...elements(html)];
  const main = nodes.find((node) => attr(node, 'id') === 'quarto-document-content');
  const toc = nodes.find((node) => attr(node, 'id') === 'TOC');
  if (!main || !toc) throw new Error(`${stem}: missing the published lesson or TOC.`);
  const content = [...elements(main)];
  const headings = content.filter((node) => attr(node, 'data-anchor-id')).map((node) => ({
    id: attr(node, 'data-anchor-id'),
    depth: Number(node.tagName[1]),
    text: normalize(textContent(node)),
  }));
  const quiz = content.filter((node) => /^callout-\d+$/.test(attr(node, 'id') ?? '')
    && (attr(node, 'class') ?? '').split(/\s+/).includes('callout-collapse')).map((node) => attr(node, 'id'));
  const tocTargets = [...elements(toc)].filter((node) => attr(node, 'data-scroll-target')).map((node) => ({
    id: attr(node, 'id'),
    target: attr(node, 'data-scroll-target').slice(1),
  }));
  const tocIds = [...elements(toc)].map((node) => attr(node, 'id')).filter(Boolean);
  const links = content.filter((node) => node.tagName === 'a' && attr(node, 'href') !== undefined)
    .map((node) => attr(node, 'href'));
  const covered = new Set([...headings.map(({ id }) => id), ...quiz]);
  const extraIds = content.map((node) => attr(node, 'id')).filter((id) => id && !covered.has(id));
  const ids = [...covered, ...extraIds, ...tocIds];
  if (covered.size !== headings.length + quiz.length || new Set(ids).size !== ids.length
      || ids.some((id) => nodes.filter((node) => attr(node, 'id') === id).length !== 1)
      || tocTargets.some(({ target }) => !headings.some(({ id }) => id === target))) {
    throw new Error(`${stem}: invalid IDs in published anchor baseline.`);
  }
  return { headings, quiz, extraIds, tocIds, tocTargets, links };
}

export function legacyHeadings(inventory) {
  return () => ({
    name: 'pocus-legacy-heading-ids',
    element: {
      filter: ['h2', 'h3', 'h4', 'h5', 'h6'],
      visit(node, context) {
        const stem = context.fileURL?.pathname.match(/\/content\/modules\/([^/]+)\.mdx$/)?.[1];
        const heading = inventory[stem]?.headings.find(({ text, depth }) =>
          normalizeQuotes(text) === normalizeQuotes(normalize(context.textContent(node)))
          && depth === Number(node.tagName[1]));
        if (heading) context.setProperty(node, 'id', heading.id);
      },
    },
  });
}

if (import.meta.main) {
  const [selected] = process.argv.slice(2);
  const stems = (await convertedModules()).map(({ stem }) => stem);
  if (selected && !stems.includes(selected)) throw new Error(`No converted module: ${selected}`);
  for (const stem of selected ? [selected] : stems) {
    const file = anchorFile(stem);
    await mkdir(new URL('.', file), { recursive: true });
    await writeFile(file, `${JSON.stringify(await snapshotAnchors(stem), null, 2)}\n`);
  }
}
