import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import config from '../astro.config.mjs';
import inventory from '../src/content/published-inventory.json' with { type: 'json' };
import { directoryDigest, sha256Buffer } from './artifact-digest.mjs';
import { attr, elements, hasAttr, mdxMedia, modules, repository, site } from './pilot-source.mjs';

const distDir = fileURLToPath(new URL('../dist', import.meta.url));
const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const repoDir = fileURLToPath(repository);
const base = `${config.base.replace(/\/$/, '')}/`;
const origin = 'https://static.invalid';
const expectedPagefindPages = 12;
// case-logbook.html was rebuilt in Astro by PR 9; only the registry is still a legacy copy.
const legacyApps = ['competency-dashboard.html'];
const appRoutes = ['case-logbook.html', 'competency-dashboard.html'];
// The rebuilt logbook must keep reading and writing the PR 0 storage contract (rollback target).
const logbookStorageMarkers = [
  'nufsm-access-code', 'nufsm-api-url', 'nufsm-lb-held-v3', 'nufsm-lb-session-v3', 'nufsm-lb-cache-v3:',
  'nufsm-lb-me-v2', 'nufsm-lb-cache-v2', 'nufsm-lb-queue-v2', 'Retry-After',
];
const pinnedLegacyAppLfSha256 = {
  'competency-dashboard.html': '06fc40c903abc31f98a7d95964694028644582dbde738cf8c2405271ba5d2741',
};
const allowedDispositions = new Set(['drop-pending-owner-signoff', 'drop-approved', 'keep']);

const normalizeLf = (buf) => Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');

async function listFiles(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') throw new Error(`Missing directory ${root}. Run npm run build first.`);
    throw error;
  });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
}

async function fileExists(path) {
  return Boolean((await stat(path).catch(() => undefined))?.isFile());
}

function safeDecode(value, context, errors) {
  try {
    return decodeURIComponent(value);
  } catch {
    errors.push(`${context}: malformed percent-encoding in ${JSON.stringify(value)}`);
    return null;
  }
}

// The published Quarto docs/ tree is no longer in the working tree. Its exact per-file manifest
// (the artifact-digest format: "<sha256>  <path>" per line) is committed, and hashing that file
// reproduces the recorded rollback digest, so the baseline verifies itself without Git history.
// npm run check:rollback re-derives the manifest from the rollback tag itself.
export const rollbackManifestFile = new URL('../src/content/rollback-baseline.sha256.txt', import.meta.url);

export async function readRollbackBaseline() {
  const snapshot = inventory.rollbackSnapshot;
  if (!/^[0-9a-f]{64}$/.test(snapshot?.sha256 ?? '') || !snapshot?.tag) {
    throw new Error('published-inventory.json must record rollbackSnapshot.tag and rollbackSnapshot.sha256.');
  }
  const raw = await readFile(rollbackManifestFile);
  const digest = sha256Buffer(raw);
  if (digest !== snapshot.sha256) {
    throw new Error(`rollback-baseline.sha256.txt hashes to ${digest}, not the recorded rollback digest ${snapshot.sha256}. Restore it from the rollback tag (npm run check:rollback -- --write).`);
  }
  const files = new Map(raw.toString('utf8').split('\n').filter(Boolean).map((line) => {
    const match = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (!match) throw new Error(`Malformed rollback manifest line: ${line}`);
    return [match[2], match[1]];
  }));
  if (files.size !== snapshot.fileCount) {
    throw new Error(`Rollback manifest lists ${files.size} files; published-inventory.json records ${snapshot.fileCount}.`);
  }
  return { ...snapshot, files };
}

export async function checkParity({ release = false } = {}) {
  const errors = [];
  const [distFiles, baseline] = await Promise.all([listFiles(distDir), readRollbackBaseline()]);
  const distSet = new Set(distFiles);
  const docsFiles = [...baseline.files.keys()];
  const docsSet = new Set(docsFiles);

  // 1. Required physical public routes + both unchanged legacy apps.
  const curriculumPages = [
    'index.html',
    'about.html',
    'credits.html',
    ...modules.map(({ stem }) => `modules/${stem}.html`),
  ];
  const requiredRoutes = [
    ...curriculumPages,
    'search.html',
    'case-logbook.html',
    'competency-dashboard.html',
  ];
  for (const route of requiredRoutes) {
    if (!distSet.has(route)) errors.push(`Missing required built route: dist/${route}`);
  }
  if (distSet.has('risk-gate.html')) {
    errors.push('dist/risk-gate.html must not be emitted in the production Pages artifact (dropped per owner sign-off).');
  }
  if (release) {
    const exceptions = inventory.phase1Exceptions;
    const noReturn = exceptions?.legacyAppsNoReturnLink;
    const expectedFiles = [...legacyApps];
    const listedFiles = Array.isArray(noReturn?.files) ? [...noReturn.files].sort() : [];
    if (noReturn?.confirmed !== true || JSON.stringify(listedFiles) !== JSON.stringify(expectedFiles)) {
      errors.push(`Release gate: published-inventory.json must confirm phase1Exceptions.legacyAppsNoReturnLink for ${JSON.stringify(expectedFiles)}.`);
    }
    if (exceptions?.riskGateRoute?.disposition !== 'drop-approved') {
      errors.push('Release gate: published-inventory.json must record phase1Exceptions.riskGateRoute.disposition as "drop-approved".');
    }
  }

  // 2. Verify unchanged legacy app copies (byte-for-byte + unconditional pinned LF SHA-256 + excluded from Pagefind).
  const appHashes = {};
  for (const app of legacyApps) {
    const publicBuf = await readFile(join(publicDir, app));
    const distBuf = await readFile(join(distDir, app));
    if (!publicBuf.equals(distBuf)) {
      errors.push(`dist/${app} differs from site/public/${app}; must be copied byte-for-byte.`);
    }
    const html = distBuf.toString('utf8');
    if (html.includes('data-pagefind-body')) {
      errors.push(`dist/${app} must not carry data-pagefind-body (app routes stay out of Pagefind).`);
    }
    appHashes[app] = {
      bytes: distBuf.byteLength,
      sha256: sha256Buffer(distBuf),
      lfSha256: sha256Buffer(normalizeLf(distBuf)),
    };
    const pinnedHash = pinnedLegacyAppLfSha256[app];
    if (appHashes[app].lfSha256 !== pinnedHash) {
      errors.push(`dist/${app} LF SHA-256 (${appHashes[app].lfSha256}) does not match pinned phase-1 blob (${pinnedHash}).`);
    }

    const rootBuf = await readFile(join(repoDir, app));
    if (!normalizeLf(publicBuf).equals(normalizeLf(rootBuf))) {
      errors.push(`site/public/${app} differs from root ${app}.`);
    }
  }

  // 2b. The rebuilt Astro logbook: no legacy copy, a client:load app island, the PR 0 storage
  // contract in its shipped JS, and no generic-prefix regressions in export names.
  if (await fileExists(join(publicDir, 'case-logbook.html'))) {
    errors.push('site/public/case-logbook.html must be removed: src/pages/case-logbook.astro now builds that URL.');
  }
  if (await fileExists(join(repoDir, 'case-logbook.html'))) {
    errors.push('Root case-logbook.html must be removed: the Astro page is the only logbook source.');
  }
  if (distSet.has('case-logbook.html')) {
    const html = await readFile(join(distDir, 'case-logbook.html'), 'utf8');
    if (!/<astro-island[^>]*client="load"/.test(html)) errors.push('dist/case-logbook.html must hydrate the Logbook island with client:load.');
    if (!html.includes('data-astryx-theme="neutral"')) errors.push('dist/case-logbook.html must use the Neutral theme shell.');
    if (html.includes('data-pagefind-body')) errors.push('dist/case-logbook.html must stay out of Pagefind.');
    const scripts = await Promise.all(distFiles.filter((file) => file.endsWith('.js'))
      .map((file) => readFile(join(distDir, file), 'utf8')));
    const shipped = scripts.join('\n');
    for (const marker of logbookStorageMarkers) {
      if (!shipped.includes(marker)) errors.push(`Built logbook JS is missing storage-contract marker "${marker}".`);
    }
    if (/nufsm-pocus-logbook-/.test(shipped)) errors.push('Built logbook JS still uses the institutional export prefix nufsm-pocus-logbook-.');
    if (!shipped.includes('pocus-logbook-')) errors.push('Built logbook JS is missing the generic export prefix pocus-logbook-.');
  }

  // 3. Verify Pagefind indexed exclusively the 12 curriculum pages (single language 'en').
  const pagefindEntryPath = join(distDir, 'pagefind', 'pagefind-entry.json');
  if (!(await fileExists(pagefindEntryPath))) {
    errors.push('Missing Pagefind index dist/pagefind/pagefind-entry.json.');
  } else {
    const entry = JSON.parse(await readFile(pagefindEntryPath, 'utf8'));
    const langs = Object.keys(entry?.languages ?? {});
    if (langs.length !== 1 || langs[0] !== 'en') {
      errors.push(`Expected Pagefind languages to be ['en'], found ${JSON.stringify(langs)}.`);
    }
    const count = entry?.languages?.en?.page_count;
    if (count !== expectedPagefindPages) {
      errors.push(`Expected Pagefind to index ${expectedPagefindPages} curriculum pages, found ${count}.`);
    }
  }

  // 4. Full published (rollback snapshot) docs/ file inventory vs site/dist/: every previously
  // published URL is still served, replaced by the Astro runtime, or has an owner disposition.
  const replacedExact = new Set(inventory.replacedByAstro.exact);
  if (replacedExact.size !== inventory.replacedByAstro.exact.length) {
    errors.push('Duplicate path in published-inventory.json replacedByAstro.exact.');
  }
  const unembeddedByPath = new Map();
  for (const item of inventory.unembeddedPublishedMedia) {
    if (unembeddedByPath.has(item.path)) {
      errors.push(`Duplicate path in published-inventory.json unembeddedPublishedMedia: ${item.path}`);
    }
    unembeddedByPath.set(item.path, item);
  }

  let replacedCount = 0;
  let retainedCount = 0;

  for (const rel of docsFiles) {
    if (distSet.has(rel)) {
      retainedCount++;
      continue;
    }
    if (replacedExact.has(rel)) {
      replacedCount++;
      continue;
    }
    if (!unembeddedByPath.has(rel)) {
      errors.push(`Published file in the rollback snapshot is missing from dist/ with no disposition in published-inventory.json: ${rel}`);
    }
  }
  for (const rel of replacedExact) {
    if (!docsSet.has(rel)) {
      errors.push(`Stale replacedByAstro entry not present in the rollback snapshot: ${rel}`);
    }
  }

  // Verify every declared unembeddedPublishedMedia entry using parsed media refs and credits text.
  const [mdxRefs, allCredits] = await Promise.all([
    Promise.all(modules.map(async ({ stem }) => mdxMedia(await readFile(join(fileURLToPath(site), 'src/content/modules', `${stem}.mdx`), 'utf8'), `${stem}.mdx`))),
    readFile(join(fileURLToPath(site), 'src/content/credits.mdx'), 'utf8'),
  ]);
  const embeddedPaths = new Set(mdxRefs.flat().map(({ directory, file }) => `modules/${directory}/${file}`));

  for (const item of inventory.unembeddedPublishedMedia) {
    if (!allowedDispositions.has(item.disposition)) {
      errors.push(`Invalid disposition ${JSON.stringify(item.disposition)} for ${item.path}.`);
    }
    if (release && item.disposition === 'drop-pending-owner-signoff') {
      errors.push(`Release gate: ${item.path} still has disposition "drop-pending-owner-signoff". Obtain owner sign-off before release.`);
    }
    if (!docsSet.has(item.path)) {
      errors.push(`Stale disposition: ${item.path} is not present in the rollback snapshot.`);
      continue;
    }
    if (item.disposition === 'keep') {
      if (!distSet.has(item.path)) {
        errors.push(`Kept unembedded media missing from dist/: ${item.path}`);
        continue;
      }
      const distBuf = await readFile(join(distDir, item.path));
      if (sha256Buffer(distBuf) !== baseline.files.get(item.path)) {
        errors.push(`Kept unembedded media differs from the rollback snapshot: ${item.path}`);
      }
      if (distBuf.byteLength !== item.bytes) {
        errors.push(`Disposition byte mismatch for ${item.path}: expected ${item.bytes}, found ${distBuf.byteLength}.`);
      }
    } else if (distSet.has(item.path)) {
      errors.push(`Stale disposition: ${item.path} is present in dist/ despite disposition ${JSON.stringify(item.disposition)}.`);
      continue;
    }
    const inSourceActual = await fileExists(join(repoDir, item.path));
    if (inSourceActual !== item.inSource) {
      errors.push(`Disposition inSource mismatch for ${item.path}: expected ${item.inSource}, found ${inSourceActual}.`);
    }
    const filename = item.path.split('/').at(-1);
    const inCreditsActual = allCredits.includes(filename);
    if (inCreditsActual !== item.inCredits) {
      errors.push(`Disposition inCredits mismatch for ${item.path}: expected ${item.inCredits}, found ${inCreditsActual}.`);
    }
    if (embeddedPaths.has(item.path)) {
      errors.push(`Disposition conflict: ${item.path} is embedded in module content and must not be dropped.`);
    }
  }

  // 5. Internal link, asset, fragment, and Pagefind body check across all Astro-built HTML pages.
  const astroPages = distFiles.filter((file) => file.endsWith('.html') && !legacyApps.includes(file));
  const idsByPath = new Map();
  const parsedByPath = new Map();
  const indexedPages = [];

  for (const file of astroPages) {
    const nodes = [...elements(parse(await readFile(join(distDir, file), 'utf8')))];
    parsedByPath.set(file, nodes);
    idsByPath.set(file, new Set(nodes.filter((n) => hasAttr(n, 'id')).map((n) => attr(n, 'id'))));
    if (nodes.some((n) => hasAttr(n, 'data-pagefind-body'))) indexedPages.push(file);
  }

  const expectedIndexed = [...curriculumPages].sort();
  if (JSON.stringify([...indexedPages].sort()) !== JSON.stringify(expectedIndexed)) {
    errors.push(`Pagefind-indexed HTML set mismatch: expected ${JSON.stringify(expectedIndexed)}, found ${JSON.stringify(indexedPages.sort())}.`);
  }

  const appLinksFound = new Set();
  for (const [file, nodes] of parsedByPath.entries()) {
    const pageUrl = new URL(`${base}${file}`, origin);
    const checkLocalRef = (rawRef, kind) => {
      if (!rawRef || rawRef.startsWith('mailto:') || rawRef.startsWith('tel:') || rawRef.startsWith('data:')) return;
      let target;
      try {
        target = new URL(rawRef, pageUrl);
      } catch {
        errors.push(`${file}: invalid ${kind} ${JSON.stringify(rawRef)}`);
        return;
      }
      if (target.origin !== origin) return;
      if (!target.pathname.startsWith(base)) {
        errors.push(`${file}: local ${kind} escapes base ${base}: ${rawRef}`);
        return;
      }
      const decoded = safeDecode(target.pathname.slice(base.length), `${file} ${kind}`, errors);
      if (decoded === null) return;
      const targetRel = decoded === '' ? 'index.html' : decoded;
      if (!distSet.has(targetRel)) {
        errors.push(`${file}: broken local ${kind} ${rawRef} -> missing dist/${targetRel}`);
        return;
      }
      if (kind === 'href' && appRoutes.includes(targetRel) && targetRel !== file) {
        appLinksFound.add(targetRel);
      }
      if (kind === 'href' && target.hash && idsByPath.has(targetRel)) {
        const fragment = safeDecode(target.hash.slice(1), `${file} fragment`, errors);
        if (fragment !== null && !idsByPath.get(targetRel).has(fragment)) {
          errors.push(`${file}: broken fragment ${rawRef} (missing #${fragment} in ${targetRel})`);
        }
      }
    };

    for (const node of nodes) {
      if (node.tagName === 'a' && hasAttr(node, 'href')) checkLocalRef(attr(node, 'href'), 'href');
      if (node.tagName === 'img' && hasAttr(node, 'src')) checkLocalRef(attr(node, 'src'), 'img[src]');
      if (node.tagName === 'script' && hasAttr(node, 'src')) checkLocalRef(attr(node, 'src'), 'script[src]');
      if (node.tagName === 'link' && hasAttr(node, 'href') && (attr(node, 'rel') ?? '').toLowerCase().split(/\s+/).includes('stylesheet')) {
        checkLocalRef(attr(node, 'href'), 'stylesheet');
      }
    }
  }

  for (const app of appRoutes) {
    if (!appLinksFound.has(app)) errors.push(`Curriculum pages do not link to ${app}.`);
  }

  // 6. Compute the deterministic artifact digest of dist/ and emit the report.
  const distDigest = await directoryDigest(distDir);

  const generated = new URL('.astro/pilot/', site);
  await mkdir(generated, { recursive: true });
  const reportLines = [
    '# Release candidate parity report',
    '',
    `- **Built artifact (\`site/dist/\`):** ${distDigest.fileCount} files, ${distDigest.totalBytes.toLocaleString()} bytes, SHA-256 \`${distDigest.sha256}\``,
    `- **Rollback baseline (\`${baseline.tag}:docs\`, committed manifest):** ${baseline.fileCount} files, ${baseline.totalBytes.toLocaleString()} bytes, SHA-256 \`${baseline.sha256}\``,
    `- **Pagefind index:** ${expectedPagefindPages} curriculum pages indexed (legacy apps and search excluded; risk-gate.html dropped before cutover)`,
    `- **Rollback snapshot inventory:** ${retainedCount} retained at identical paths (including ${inventory.unembeddedPublishedMedia.filter((item) => item.disposition === 'keep').length} owner-kept unembedded media files), ${replacedCount} replaced by Astro/Pagefind runtime, ${inventory.unembeddedPublishedMedia.filter((item) => item.disposition !== 'keep').length} unembedded media files dropped`,
    `- **Phase-1 legacy app exception:** ${inventory.phase1Exceptions?.legacyAppsNoReturnLink?.confirmed ? 'owner-confirmed (no back-to-curriculum links in byte-for-byte legacy apps until phase 2)' : 'unconfirmed'}`,
    '',
    '## Unchanged legacy apps (phase 1)',
    '',
    '| File | Bytes | SHA-256 (working tree) | SHA-256 (LF normalized) |',
    '| --- | ---: | --- | --- |',
    ...Object.entries(appHashes).map(([file, info]) => `| \`${file}\` | ${info.bytes.toLocaleString()} | \`${info.sha256}\` | \`${info.lfSha256}\` |`),
    '',
    '## Unembedded published media dispositions',
    '',
    '| File | Bytes | In source | In credits | Disposition | Notes |',
    '| --- | ---: | --- | --- | --- | --- |',
    ...inventory.unembeddedPublishedMedia.map((item) =>
      `| \`${item.path}\` | ${item.bytes.toLocaleString()} | ${item.inSource ? 'yes' : 'no'} | ${item.inCredits ? 'yes' : 'no'} | ${item.disposition} | ${item.notes} |`),
    '',
    '## Errors',
    '',
    ...(errors.length ? errors.map((e) => `- ${e}`) : ['None.']),
    '',
  ];
  const reportUrl = new URL('parity-report.md', generated);
  await writeFile(reportUrl, reportLines.join('\n'), 'utf8');

  if (errors.length) {
    throw new Error(`Parity check failed with ${errors.length} error(s):\n- ${errors.join('\n- ')}`);
  }

  console.log(
    `Parity OK${release ? ' (release mode)' : ''}: ${requiredRoutes.length} routes, ${retainedCount} retained rollback-snapshot files, `
    + `${replacedCount} Quarto runtime files replaced, ${inventory.unembeddedPublishedMedia.length} unembedded media dispositions verified. `
    + `dist SHA-256: ${distDigest.sha256}`,
  );
}

if (import.meta.main) {
  await checkParity({ release: process.argv.slice(2).includes('--release') });
}
