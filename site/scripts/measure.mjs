import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { parse as parseJavaScript } from 'acorn';
import { parse as parseHtml } from 'parse5';
import config from '../astro.config.mjs';
import { moduleGroups } from '../src/lib/modules.ts';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
// Rebuilt apps hydrate on load, so their client:load islands count as initial JS.
const appRoutes = new Map([
  ['case-logbook.html', { cap: 220 * 1024, name: 'Logbook', dialogs: 'ConfirmDialogs', dialogsLabel: 'confirm dialogs' }],
  ['competency-dashboard.html', { cap: 250 * 1024, name: 'Registry', dialogs: 'RegistryDialogs', dialogsLabel: 'dialogs' }],
]);
const origin = 'https://static.invalid';
const base = `${config.base.replace(/\/$/, '')}/`;
const cssCap = 60 * 1024;
const activationCap = 160 * 1024;
const searchEntry = `${base}pagefind/pagefind.js`;
const assets = new Map();

const gzipBytes = (source) => gzipSync(source).byteLength;
const kib = (bytes) => (bytes / 1024).toFixed(2);
const text = (node) => node.childNodes?.map((child) => child.value ?? '').join('') ?? '';
const words = (value = '') => value.toLowerCase().split(/\s+/);

function* elements(node) {
  if (node.tagName) yield node;
  for (const child of node.childNodes ?? []) yield* elements(child);
}

function localUrl(reference, from) {
  const url = new URL(reference, from);
  if (url.protocol === 'data:') return;
  if (url.origin !== origin || !url.pathname.startsWith(base)) {
    throw new Error(`Cannot measure ${url.href}. Expected a local asset under ${base}.`);
  }
  url.hash = '';
  return url.href;
}

function importedModules(source) {
  const { body } = parseJavaScript(source, { ecmaVersion: 'latest', sourceType: 'module' });
  return body.flatMap((statement) => statement.source ? [statement.source.value] : []);
}

function* dynamicImports(node) {
  if (node.type === 'ImportExpression') {
    const source = node.source;
    if (source.type === 'Literal' && typeof source.value === 'string') yield source.value;
    if (source.type === 'TemplateLiteral' && !source.expressions.length) yield source.quasis[0].value.cooked;
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const child of value) if (child?.type) yield* dynamicImports(child);
    } else if (value?.type) {
      yield* dynamicImports(value);
    }
  }
}

async function measureDeferredEntry(route, initial, inlineModules, label, pattern, { sharesRuntime = false } = {}) {
  const entries = new Set();
  const sources = [...inlineModules, ...[...initial].map((url) => [url, assets.get(url).source])];
  for (const [from, source] of sources) {
    const ast = parseJavaScript(source, { ecmaVersion: 'latest', sourceType: 'module' });
    for (const reference of dynamicImports(ast)) {
      if (pattern.test(reference)) entries.add(localUrl(reference, from));
    }
  }
  if (entries.size !== 1) throw new Error(`${route} must have one dynamic ${label} entry.`);

  const [entry] = entries;
  if (initial.has(entry)) throw new Error(`${route} loads ${label} before activation.`);
  const chunks = new Set();
  await addAsset(entry, origin, 'module', chunks);
  // Vite shares its loader and the curriculum manifest with small initial scripts.
  // React, Astryx, and feature code must stay deferred.
  if (!sharesRuntime && [...chunks].some((chunk) => initial.has(chunk) && !/\/(?:preload-helper|modules)[.-][^/]+\.js$/.test(chunk))) {
    throw new Error(`${route} loads ${label} or one of its dependencies before activation.`);
  }
  const bytes = assetBytes([...chunks].filter((chunk) => !initial.has(chunk)));
  console.log(`  ${label}: ${kib(bytes)} KiB first-activation JS`);
  assertBudget(`${route} ${label} first-activation JS`, bytes, activationCap);
}

const measureQuiz = (route, initial, inlineModules) =>
  measureDeferredEntry(route, initial, inlineModules, 'Quiz feedback', /(?:^|\/)QuizFeedback[.-][^/]+\.js$/);

const measureChat = (route, initial, inlineModules, options) =>
  measureDeferredEntry(route, initial, inlineModules, 'Chat assistant', /(?:^|\/)ChatAssistant[.-][^/]+\.js$/, options);

// Export/import helpers load on first use; they must stay out of the initial app bundle.
const measureTransfer = (route, initial, inlineModules, name) =>
  measureDeferredEntry(route, initial, inlineModules, `${name} export/import`, /(?:^|\/)transfer[.-][^/]+\.js$/, { sharesRuntime: true });

function importedStylesheets(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^\s;)]+))/gi)]
    .map((match) => match[1] ?? match[2] ?? match[3]);
}

async function addAsset(reference, from, kind, seen) {
  const url = localUrl(reference, from);
  if (!url || seen.has(url)) return;
  seen.add(url);

  if (!assets.has(url)) {
    const name = decodeURIComponent(new URL(url).pathname.slice(base.length));
    const source = await readFile(join(dist, name), 'utf8');
    assets.set(url, { source, bytes: gzipBytes(source) });
  }
  const { source } = assets.get(url);
  const dependencies = kind === 'module' ? importedModules(source)
    : kind === 'css' ? importedStylesheets(source) : [];
  for (const dependency of dependencies) await addAsset(dependency, url, kind, seen);
}

function assetBytes(urls) {
  let bytes = 0;
  for (const url of urls) bytes += assets.get(url).bytes;
  return bytes;
}

function assertBudget(label, bytes, cap) {
  if (bytes <= cap) return;
  console.error(`${label} exceeds ${kib(cap)} KiB (${kib(bytes)} KiB).`);
  process.exitCode = 1;
}

async function measureRoute(path) {
  const file = relative(dist, path).split(sep).join('/');
  const route = `${base}${file}`;
  const url = new URL(route, origin);
  const rawBuffer = await readFile(path);
  const html = parseHtml(rawBuffer.toString('utf8'));

  const css = new Set();
  const initial = new Set();
  const inlineModules = [];
  const scriptPreloads = [];
  const islands = [];
  const posters = new Set();
  const pilotGifs = new Set();
  let posterRefs = 0;
  let inlineCss = 0;
  let inlineJs = 0;

  for (const node of elements(html)) {
    const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
    if (node.tagName === 'figure' && attrs['data-clip-mode'] === 'click-to-play' && attrs['data-clip-src']) {
      pilotGifs.add(localUrl(attrs['data-clip-src'], url));
    }
    if (node.tagName === 'img' && attrs.src && attrs.src.includes('/modules/posters/')) {
      posters.add(localUrl(attrs.src, url));
      posterRefs++;
    }
    if (node.tagName === 'style' && attrs.media !== 'print') {
      const source = text(node);
      inlineCss += gzipBytes(source);
      for (const dependency of importedStylesheets(source)) await addAsset(dependency, url, 'css', css);
    }
    if (node.tagName === 'script' && ['', 'module', 'text/javascript', 'application/javascript'].includes(attrs.type ?? '')) {
      if (attrs.src) {
        await addAsset(attrs.src, url, attrs.type === 'module' ? 'module' : 'script', initial);
      } else {
        const source = text(node);
        inlineJs += gzipBytes(source);
        if (attrs.type === 'module') {
          inlineModules.push([url, source]);
          for (const dependency of importedModules(source)) await addAsset(dependency, url, 'module', initial);
        }
      }
    }
    if (node.tagName === 'link' && attrs.href) {
      const rel = words(attrs.rel);
      if (rel.includes('stylesheet') && !rel.includes('alternate') && attrs.media !== 'print') {
        await addAsset(attrs.href, url, 'css', css);
      }
      if (rel.includes('modulepreload')) await addAsset(attrs.href, url, 'module', initial);
      if (rel.includes('preload') && attrs.as === 'script') scriptPreloads.push(attrs.href);
    }
    if (node.tagName === 'astro-island' && attrs['component-url']) islands.push(attrs);
  }
  for (const href of scriptPreloads) await addAsset(href, url, 'script', initial);
  const app = appRoutes.get(file);
  if (app) {
    const loaded = islands.filter((island) => island.client === 'load');
    if (!loaded.length) throw new Error(`${route} must hydrate its app island with client:load.`);
    for (const island of loaded) {
      for (const entry of ['component-url', 'renderer-url', 'before-hydration-url']) {
        if (island[entry]) await addAsset(island[entry], url, 'module', initial);
      }
    }
  }

  const cssBytes = assetBytes(css) + inlineCss;
  const initialBytes = assetBytes(initial) + inlineJs;
  console.log(`${route}: ${kib(cssBytes)} KiB CSS, ${kib(initialBytes)} KiB initial JS`);
  assertBudget(`${route} CSS`, cssBytes, cssCap);
  if (['index.html', 'about.html', 'credits.html'].includes(file)) {
    assertBudget(`${route} initial JS`, initialBytes, 10 * 1024);
  }
  if (file.startsWith('modules/')) {
    assertBudget(`${route} initial JS`, initialBytes, 20 * 1024);
    if (posters.size) {
      let posterRawBytes = 0;
      for (const posterUrl of posters) {
        const name = decodeURIComponent(new URL(posterUrl).pathname.slice(base.length));
        posterRawBytes += (await stat(join(dist, name))).size;
      }
      let gifRawBytes = 0;
      for (const gifUrl of pilotGifs) {
        const name = decodeURIComponent(new URL(gifUrl).pathname.slice(base.length));
        gifRawBytes += (await stat(join(dist, name))).size;
      }
      console.log(`  Click-to-play posters: ${posters.size} distinct (${posterRefs} embeds), ${kib(posterRawBytes)} KiB total (defers ${(gifRawBytes / (1024 * 1024)).toFixed(2)} MiB distinct GIFs)`);
    }
    await measureQuiz(route, initial, inlineModules);
  }
  if (app) {
    assertBudget(`${route} initial JS`, initialBytes, app.cap);
    const islandSources = [...initial].map((chunk) => [chunk, assets.get(chunk).source]);
    await measureTransfer(route, initial, [...inlineModules, ...islandSources], app.name);
    await measureDeferredEntry(route, initial, [...inlineModules, ...islandSources], `${app.name} ${app.dialogsLabel}`,
      new RegExp(`(?:^|/)${app.dialogs}[.-][^/]+\\.js$`), { sharesRuntime: true });
  }
  await measureChat(route, initial, inlineModules, { sharesRuntime: Boolean(app) });
  if (initial.has(new URL(searchEntry, origin).href)) {
    throw new Error(`${route} loads Pagefind before search intent.`);
  }

  const allDeferred = new Set();
  for (const island of islands) {
    const chunks = new Set();
    for (const entry of ['component-url', 'renderer-url', 'before-hydration-url']) {
      if (island[entry]) await addAsset(island[entry], url, 'module', chunks);
    }
    const deferred = [...chunks].filter((chunk) => !initial.has(chunk));
    for (const chunk of deferred) allDeferred.add(chunk);
    const title = island['data-astro-source-file'] ?? JSON.parse(island.opts ?? '{}').name ?? island['component-url'];
    const bytes = assetBytes(deferred);
    console.log(`  ${title} (${island.client}): ${kib(bytes)} KiB first-activation JS`);
    assertBudget(`${route} ${title} first-activation JS`, bytes, activationCap);
  }
  if (islands.length) console.log(`  All islands: ${kib(assetBytes(allDeferred))} KiB additional JS (shared chunks counted once)`);
}

const entries = await readdir(dist, { recursive: true, withFileTypes: true }).catch((error) => {
  if (error.code === 'ENOENT') throw new Error('Missing site/dist/. Run npm run build first.');
  throw error;
});
const routes = entries
  .filter((entry) => entry.isFile() && extname(entry.name) === '.html')
  .map((entry) => join(entry.parentPath, entry.name))
  .sort();

const requiredRoutes = [
  'index.html', 'about.html', 'credits.html', 'search.html',
  'case-logbook.html', 'competency-dashboard.html',
  ...moduleGroups.flatMap(({ modules }) => modules.map(({ stem }) => `modules/${stem}.html`)),
];
for (const route of requiredRoutes) {
  if (!routes.includes(join(dist, route))) throw new Error(`Missing physical dist/${route}. Run npm run build first.`);
}

console.log('Gzip KiB from dist/ (initial assets, cold island activation, and search on intent)');
for (const path of routes) await measureRoute(path);

const search = new Set();
await addAsset(searchEntry, origin, 'module', search);
const searchJsBytes = assetBytes(search);
const pagefindDir = join(dist, 'pagefind');
const pagefindFiles = (await readdir(pagefindDir, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile());
let pagefindDataBytes = 0;
for (const entry of pagefindFiles) {
  if (entry.name.endsWith('.js')) continue;
  pagefindDataBytes += gzipBytes(await readFile(join(entry.parentPath, entry.name)));
}
console.log(`Pagefind: ${kib(searchJsBytes)} KiB search JS on intent (${kib(pagefindDataBytes)} KiB gzip WASM/index data)`);
assertBudget('Pagefind search activation JS', searchJsBytes, activationCap);
