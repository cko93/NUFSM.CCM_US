import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { parse, parseFragment } from 'parse5';
import { attr, elements, frontmatter, modules, normalize, readText, repository, site, textContent } from './pilot-source.mjs';

export const creditsMdx = new URL('src/content/credits.mdx', site);
const anchorFile = new URL('src/content/anchors/credits.json', site);
const pendingLabel = 'Contributor pending';
const cells = (row) => row.childNodes.filter(({ tagName }) => tagName === 'th' || tagName === 'td');
const label = (node) => normalize(textContent(node));
const links = (node) => [...elements(node)].filter(({ tagName }) => tagName === 'a')
  .map((link) => [label(link), attr(link, 'href')]);

// Credit metadata is authored on the same rows that render at credits.html.
export async function moduleCredits() {
  const source = await readText(creditsMdx);
  const tables = source.match(/<table\b[\s\S]*?<\/table>/g) ?? [];
  const rows = [...elements(parseFragment(tables.join('\n')))]
    .filter((node) => node.tagName === 'tr' && attr(node, 'id'));
  const credits = Object.create(null);
  for (const row of rows) {
    const id = attr(row, 'id');
    const [title, contributor] = cells(row).map(label);
    if (!/^m\d{2}-[a-z\d-]+$/.test(id) || !title || !contributor || Object.hasOwn(credits, id)) {
      throw new Error(`credits.mdx: invalid or duplicate credit row ${id}`);
    }
    credits[id] = {
      title, contributor, pending: contributor === pendingLabel || attr(row, 'data-credit-status') === 'unrecorded',
    };
  }
  if (!rows.length) throw new Error('No credit rows found in credits.mdx.');
  return credits;
}

async function publishedAnchors() {
  const published = [...elements(parse(await readText(new URL('docs/credits.html', repository))))];
  const toc = published.find((node) => attr(node, 'id') === 'TOC');
  const ids = published.map((node) => attr(node, 'id')).filter(Boolean);
  if (!toc || ids.length !== new Set(ids).size) throw new Error('Invalid published Credits anchors.');
  const tocTargets = [...elements(toc)].filter((node) => attr(node, 'data-scroll-target'))
    .map((node) => {
      const target = attr(node, 'data-scroll-target').slice(1);
      if (attr(node, 'href') !== `#${target}` || !ids.includes(target)) throw new Error(`Invalid Credits TOC target ${target}`);
      return { id: attr(node, 'id'), target, text: label(node) };
    });
  return { ids, tocTargets };
}

const tablesIn = (root) => [...elements(root)].filter(({ tagName }) => tagName === 'table');
const rowsIn = (table) => [...elements(table)].filter(({ tagName }) => tagName === 'tr').slice(1);
const content = (node) => [label(node), links(node)];

export async function checkCredits(dist) {
  const [qmd, html, snapshot, { markdownToHtml }] = await Promise.all([
    readText(new URL('credits.qmd', repository)),
    readText(new URL('credits.html', dist)),
    readText(anchorFile).then(JSON.parse),
    import('satteri'),
  ]);
  if (JSON.stringify(snapshot) !== JSON.stringify(await publishedAnchors())) {
    throw new Error('The Credits anchor snapshot differs from docs/credits.html.');
  }
  const nodes = [...elements(parse(html))];
  const ids = new Map();
  for (const node of nodes) {
    const id = attr(node, 'id');
    if (id === undefined) continue;
    if (!id || ids.has(id)) throw new Error(`Empty or duplicate Credits ID: ${id}`);
    ids.set(id, node);
  }
  for (const id of snapshot.ids) {
    if (!ids.has(id)) throw new Error(`Missing published Credits ID: ${id}`);
  }
  for (const { id, target } of snapshot.tocTargets) {
    if (attr(ids.get(id), 'href') !== `#${encodeURIComponent(target)}`) throw new Error(`Incorrect Credits TOC link: ${id}`);
  }
  const source = parseFragment(markdownToHtml(
    frontmatter(qmd).body.replace(/^:::(?: \{\.callout-note\})?$/gm, ''),
    { features: { gfm: true, smartPunctuation: false } },
  ).html);
  const article = ids.get('quarto-document-content');
  const sourceTables = tablesIn(source);
  const builtTables = tablesIn(article);
  if (sourceTables.length !== builtTables.length) throw new Error('The number of Credits tables differs from credits.qmd.');
  let rowCount = 0;
  let sourcePending = 0;
  for (const [index, table] of sourceTables.entries()) {
    const built = builtTables[index];
    const sourceRows = rowsIn(table);
    const builtRows = rowsIn(built).filter((row) => !attr(row, 'data-credit-status'));
    const isMedia = attr(built, 'data-credit-table') === 'media';
    if (sourceRows.length !== builtRows.length) throw new Error(`Credits table ${index + 1} has the wrong row count.`);
    for (const [rowIndex, row] of sourceRows.entries()) {
      const expected = cells(row).map(content);
      if (isMedia && expected[1][0] === '*') {
        sourcePending++;
        expected[1][0] = pendingLabel;
      }
      const actual = builtRows[rowIndex];
      if (JSON.stringify(cells(actual).slice(0, expected.length).map(content)) !== JSON.stringify(expected)
          || (isMedia && (!attr(actual, 'id') || cells(actual).length !== expected.length + 1))) {
        throw new Error(`Credits row differs from credits.qmd: ${expected[0][0]}`);
      }
      rowCount++;
    }
  }
  const prose = (root) => [...elements(root)].filter(({ tagName }) => ['h2', 'h3', 'p', 'hr'].includes(tagName))
    .filter((node) => {
      for (let parent = node.parentNode; parent; parent = parent.parentNode) {
        if (parent.tagName === 'nav' || parent.tagName === 'table') return false;
      }
      return attr(node, 'data-pilot-added') !== 'callout label';
    }).map((node) => [node.tagName, ...content(node)]);
  if (JSON.stringify(prose(source)) !== JSON.stringify(prose(article))) {
    throw new Error('Credits prose, headings, or prose links differ from credits.qmd.');
  }
  const builtRowsAll = builtTables.flatMap(rowsIn);
  const builtPending = builtRowsAll.filter((row) => !attr(row, 'data-credit-status')
    && label(cells(row)[1]) === pendingLabel).length;
  if (builtPending !== sourcePending) {
    throw new Error(`Contributor pending: built ${builtPending}, credits.qmd ${sourcePending}`);
  }
  const unrecorded = builtRowsAll.filter((row) => attr(row, 'data-credit-status') === 'unrecorded');
  for (const row of unrecorded) {
    if (label(cells(row)[1]) !== pendingLabel) throw new Error(`Unrecorded credit row ${attr(row, 'id')} must read "${pendingLabel}".`);
  }
  const rowFiles = new Map();
  for (const row of builtRowsAll) {
    const files = attr(row, 'data-files');
    if (files === undefined) continue;
    rowFiles.set(attr(row, 'id'), files.split('|'));
    for (const file of files.split('|')) {
      if (!file || ![ 'modules/gifs/', 'modules/images/' ].some((dir) => existsSync(new URL(dir + file, repository)))) {
        throw new Error(`Credit row ${attr(row, 'id')} lists ${file}, which is not in modules/gifs/ or modules/images/.`);
      }
    }
  }

  let clipCount = 0;
  let matchedCount = 0;
  const base = '/NUFSM.CCM_US/';
  for (const { stem } of modules) {
    const route = `modules/${stem}.html`;
    const lesson = parse(await readText(new URL(route, dist)));
    const mediaWithCredit = [...elements(lesson)].filter((node) => attr(node, 'class')?.split(/\s+/).includes('lesson-media')
      && [...elements(node)].some((child) => attr(child, 'data-pilot-added') === 'media attribution'));
    for (const clip of mediaWithCredit) {
      const credits = [...elements(clip)].filter((node) => attr(node, 'data-pilot-added') === 'media attribution');
      const creditLinks = credits.flatMap(links);
      const href = creditLinks[0]?.[1];
      const target = href && new URL(href, `https://static.invalid${base}${route}`);
      const row = target && ids.get(decodeURIComponent(target.hash.slice(1)));
      if (credits.length !== 1 || creditLinks.length !== 1 || !target
          || target.origin !== 'https://static.invalid' || target.pathname !== `${base}credits.html`
          || row?.tagName !== 'tr') {
        throw new Error(`${route}: clip credit does not link to a Credits row: ${href}`);
      }
      clipCount++;
      const image = [...elements(clip)].find(({ tagName }) => tagName === 'img');
      const file = decodeURIComponent(attr(image, 'src').split('/').pop());
      const id = row && attr(row, 'id');
      if (!rowFiles.get(id)?.includes(file)) throw new Error(`${route}: ${file} links to credit row ${id}, which does not list it`);
      matchedCount++;
    }
  }
  console.log(`Credits: ${rowCount} QMD rows, ${builtPending} Contributor pending rows, ${clipCount} credited media links (${matchedCount} matched to their row's data-files), ${unrecorded.length} unrecorded rows, ${snapshot.ids.length} published IDs and ${snapshot.tocTargets.length} TOC targets verified.`);
}

if (import.meta.main) {
  if (process.argv.includes('--snapshot')) {
    await writeFile(anchorFile, JSON.stringify(await publishedAnchors(), null, 2) + '\n');
  } else {
    await checkCredits(new URL('dist/', site));
  }
}
