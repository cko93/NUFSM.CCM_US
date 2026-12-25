import { existsSync } from 'node:fs';
import { parse, parseFragment } from 'parse5';
import { assetPath, attr, elements, hasAttr, mdxMedia, modules, normalize, posterFile, readText, repository, site, textContent } from './pilot-source.mjs';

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
    if (!/^(?:m\d{2}|home)-[a-z\d-]+$/.test(id) || !title || !contributor || Object.hasOwn(credits, id)) {
      throw new Error(`credits.mdx: invalid or duplicate credit row ${id}`);
    }
    credits[id] = {
      title, contributor, pending: contributor === pendingLabel || attr(row, 'data-credit-status') === 'unrecorded',
    };
  }
  if (!rows.length) throw new Error('No credit rows found in credits.mdx.');
  return credits;
}

const tablesIn = (root) => [...elements(root)].filter(({ tagName }) => tagName === 'table');
const rowsIn = (table) => [...elements(table)].filter(({ tagName }) => tagName === 'tr').slice(1);

// src/content/anchors/credits.json records the Credits IDs and TOC targets published by the Quarto
// site (captured before cutover). They stay a bookmark contract and are no longer regenerated.
export async function checkCredits(dist) {
  const [html, snapshot, sourceCredits] = await Promise.all([
    readText(new URL('credits.html', dist)),
    readText(anchorFile).then(JSON.parse),
    moduleCredits(),
  ]);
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
  const article = ids.get('quarto-document-content');
  if (!article) throw new Error('credits.html: missing the Credits article.');
  const builtTables = tablesIn(article);
  if (!builtTables.some((table) => attr(table, 'data-credit-table') === 'media')) throw new Error('credits.html: no media credit tables.');
  const builtCreditRows = builtTables.flatMap(rowsIn).filter((row) => attr(row, 'id'));
  const sourceIds = Object.keys(sourceCredits);
  if (JSON.stringify(builtCreditRows.map((row) => attr(row, 'id'))) !== JSON.stringify(sourceIds)) {
    throw new Error('credits.html credit rows differ from the rows authored in credits.mdx.');
  }
  for (const row of builtCreditRows) {
    const [title, contributor] = cells(row).map(label);
    const source = sourceCredits[attr(row, 'id')];
    if (title !== source.title || contributor !== source.contributor) {
      throw new Error(`Credits row ${attr(row, 'id')} renders differently from credits.mdx.`);
    }
  }
  const rowCount = builtTables.filter((table) => attr(table, 'data-credit-table') === 'media')
    .flatMap(rowsIn).filter((row) => !attr(row, 'data-credit-status')).length;
  const sourcePending = Object.values(sourceCredits).filter(({ contributor }) => contributor === pendingLabel).length
    - builtCreditRows.filter((row) => attr(row, 'data-credit-status') === 'unrecorded').length;
  const builtRowsAll = builtTables.flatMap(rowsIn);
  const builtPending = builtRowsAll.filter((row) => !attr(row, 'data-credit-status')
    && label(cells(row)[1]) === pendingLabel).length;
  if (builtPending !== sourcePending) {
    throw new Error(`Contributor pending: built ${builtPending}, credits.mdx ${sourcePending}`);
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
  const homeFigures = mdxMedia(await readText(new URL('src/pages/index.astro', site)), 'src/pages/index.astro');
  const pagesToCheck = ['index.html', ...modules.map(({ stem }) => `modules/${stem}.html`)];
  for (const route of pagesToCheck) {
    const lesson = parse(await readText(new URL(route, dist)));
    const allMedia = [...elements(lesson)].filter((node) => attr(node, 'class')?.split(/\s+/).includes('lesson-media'));
    if (route === 'index.html') {
      if (allMedia.length !== homeFigures.length) {
        throw new Error(`index.html: rendered ${allMedia.length} figures, expected ${homeFigures.length}.`);
      }
      for (const [index, ref] of homeFigures.entries()) {
        const fig = allMedia[index];
        if (![...elements(fig)].some((child) => attr(child, 'data-pilot-added') === 'media attribution')) {
          throw new Error(`index.html: figure ${ref.file} is missing media attribution credit.`);
        }
        if (ref.darkFile) {
          const darkSource = [...elements(fig)].find((node) => node.tagName === 'source' && hasAttr(node, 'data-theme-source'));
          const expectedSrcset = base + assetPath(ref.directory, ref.darkFile);
          if (!darkSource || attr(darkSource, 'media') !== 'screen and (prefers-color-scheme: dark)'
              || attr(darkSource, 'srcset') !== expectedSrcset) {
            throw new Error(`index.html: figure ${ref.file} is missing valid dark source ${expectedSrcset}.`);
          }
        }
      }
    }
    const mediaWithCredit = allMedia.filter((node) => [...elements(node)].some((child) => attr(child, 'data-pilot-added') === 'media attribution'));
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
      const isPilot = attr(clip, 'data-clip-mode') === 'click-to-play';
      const canonicalSrc = isPilot ? attr(clip, 'data-clip-src') : attr(image, 'src');
      const file = decodeURIComponent((canonicalSrc ?? '').split('/').pop());
      if (isPilot) {
        const posterName = decodeURIComponent((attr(image, 'src') ?? '').split('/').pop());
        if (posterName !== posterFile(file)) {
          throw new Error(`${route}: click-to-play poster ${posterName} does not match clip ${file}`);
        }
      }
      const id = row && attr(row, 'id');
      if (!rowFiles.get(id)?.includes(file)) throw new Error(`${route}: ${file} links to credit row ${id}, which does not list it`);
      const darkSource = [...elements(clip)].find((node) => node.tagName === 'source' && hasAttr(node, 'data-theme-source'));
      if (darkSource) {
        const darkFile = decodeURIComponent((attr(darkSource, 'srcset') ?? '').split('/').pop());
        if (!darkFile || !rowFiles.get(id)?.includes(darkFile)) {
          throw new Error(`${route}: dark variant ${darkFile} links to credit row ${id}, which does not list it`);
        }
      }
      matchedCount++;
    }
  }
  console.log(`Credits: ${sourceIds.length} credit rows match credits.mdx (${rowCount} recorded media rows), ${builtPending} Contributor pending rows, ${clipCount} credited media links (${matchedCount} matched to their row's data-files), ${unrecorded.length} unrecorded rows, ${snapshot.ids.length} published IDs and ${snapshot.tocTargets.length} TOC targets verified.`);
}

if (import.meta.main) await checkCredits(new URL('dist/', site));
