import { mkdir, writeFile } from 'node:fs/promises';
import { parse } from 'parse5';
import { anchorFile, attr, elements, normalize, pilotStem, readText, repository, textContent } from './pilot-source.mjs';

export async function publishedModule() {
  return parse(await readText(new URL(`docs/modules/${pilotStem}.html`, repository)));
}

export async function snapshotAnchors() {
  const html = await publishedModule();
  const nodes = [...elements(html)];
  const main = nodes.find((node) => attr(node, 'id') === 'quarto-document-content');
  const toc = nodes.find((node) => attr(node, 'id') === 'TOC');
  const content = [...elements(main)];
  const headings = content.filter((node) => attr(node, 'data-anchor-id')).map((node) => ({
    id: attr(node, 'data-anchor-id'),
    depth: Number(node.tagName[1]),
    text: normalize(textContent(node)),
  }));
  const quiz = content.filter((node) => /^callout-\d+$/.test(attr(node, 'id') ?? '')).map((node) => attr(node, 'id'));
  const tocTargets = [...elements(toc)].filter((node) => attr(node, 'data-scroll-target')).map((node) => ({
    id: attr(node, 'id'),
    target: attr(node, 'data-scroll-target').slice(1),
  }));
  const tocIds = [...elements(toc)].map((node) => attr(node, 'id')).filter(Boolean);
  const links = content.filter((node) => node.tagName === 'a' && attr(node, 'href') !== undefined)
    .map((node) => attr(node, 'href'));
  const ids = [...headings.map(({ id }) => id), ...quiz, ...tocIds];
  if (new Set(ids).size !== ids.length || ids.some((id) => nodes.filter((node) => attr(node, 'id') === id).length !== 1)
      || tocTargets.some(({ target }) => !headings.some(({ id }) => id === target))) {
    throw new Error(`${pilotStem}: invalid IDs in published anchor baseline.`);
  }
  return { headings, quiz, tocIds, tocTargets, links };
}

export function legacyHeadings(inventory) {
  return () => ({
    name: 'pilot-legacy-heading-ids',
    element: {
      filter: ['h2', 'h3', 'h4', 'h5', 'h6'],
      visit(node, context) {
        if (!context.fileURL?.pathname.endsWith(`/content/modules/${pilotStem}.mdx`)) return;
        const heading = inventory.headings.find(({ text, depth }) =>
          text === normalize(context.textContent(node)) && depth === Number(node.tagName[1]));
        if (heading) context.setProperty(node, 'id', heading.id);
      },
    },
  });
}

if (import.meta.main) {
  const snapshot = await snapshotAnchors();
  await mkdir(new URL('.', anchorFile), { recursive: true });
  await writeFile(anchorFile, `${JSON.stringify(snapshot, null, 2)}\n`);
}
