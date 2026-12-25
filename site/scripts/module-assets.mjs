import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { parseFragment } from 'parse5';
import publishedInventory from '../src/content/published-inventory.json' with { type: 'json' };
import { creditsMdx, moduleCredits } from './credits.mjs';
import {
  anchorFile, assetPath, attr, caseMdx, clickToPlayPilotStems, convertedModules, elements, frontmatter, mdxMedia, moduleMdx, modules,
  posterFile, posterPath, readText, repository, site, textContent,
} from './pilot-source.mjs';

const contentId = 'virtual:pocus-content';
const mimeTypes = {
  '.gif': 'image/gif', '.png': 'image/png', '.avif': 'image/avif',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function jpegDimensions(bytes) {
  const frameMarkers = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf];
  for (let position = 2; position + 8 < bytes.length;) {
    if (bytes[position++] !== 0xff) break;
    while (bytes[position] === 0xff) position++;
    const marker = bytes[position++];
    if (marker === 0xda || marker === 0xd9) break;
    const length = bytes.readUInt16BE(position);
    if (frameMarkers.includes(marker) && length >= 7) {
      return [bytes.readUInt16BE(position + 5), bytes.readUInt16BE(position + 3)];
    }
    if (length < 2) break;
    position += length;
  }
}

function dimensions(bytes, extension) {
  if (extension === '.gif' && /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) {
    return [bytes.readUInt16LE(6), bytes.readUInt16LE(8)];
  }
  if (extension === '.png' && bytes.toString('hex', 0, 8) === '89504e470d0a1a0a'
      && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  if (extension === '.svg') {
    const tag = /<svg\b[^>]*>/.exec(bytes.toString('utf8'))?.[0] ?? '';
    const width = /\swidth="([\d.]+)(?:px)?"/.exec(tag)?.[1];
    const height = /\sheight="([\d.]+)(?:px)?"/.exec(tag)?.[1];
    if (width && height) return [Math.round(Number(width)), Math.round(Number(height))];
    const viewBox = /\sviewBox="([^"]+)"/.exec(tag)?.[1].trim().split(/[\s,]+/);
    return viewBox?.slice(2).map((value) => Math.round(Number(value)));
  }
  if (extension === '.avif' && bytes.toString('ascii', 4, 8) === 'ftyp') {
    // Require unambiguous spatial extents. Multi-image AVIFs need primary-item resolution.
    const extents = new Map();
    for (let at = bytes.indexOf('ispe', 8); at !== -1; at = bytes.indexOf('ispe', at + 4)) {
      if (at + 16 <= bytes.length && bytes.readUInt32BE(at - 4) === 20 && bytes.readUInt32BE(at + 4) === 0) {
        const size = [bytes.readUInt32BE(at + 8), bytes.readUInt32BE(at + 12)];
        extents.set(size.join('x'), size);
      }
    }
    if (extents.size === 1) return extents.values().next().value;
  }
  if (['.jpg', '.jpeg'].includes(extension) && bytes.readUInt16BE(0) === 0xffd8) return jpegDimensions(bytes);
  if (extension === '.webp' && bytes.length >= 30
      && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = bytes.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      if ((bytes[20] & 0x02) !== 0) return; // Reject animated WebP stills.
      return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
    }
    if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
    }
    if (chunk === 'VP8L' && bytes[20] === 0x2f) {
      const bits = bytes.readUInt32LE(21);
      return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
    }
  }
}

async function inventory(references) {
  const directories = Object.fromEntries(await Promise.all(['gifs', 'images', 'posters'].map(async (directory) => [
    directory, new Set(await readdir(new URL(`modules/${directory}/`, repository)).catch((error) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    })),
  ])));
  const entries = new Map();
  for (const { file, darkFile, directory, component, clickToPlay } of references) {
    const path = assetPath(directory, file);
    if (!directories[directory]?.has(file) || /[/\\]/.test(file)) {
      throw new Error(`Missing exact source filename: modules/${directory}/${file}`);
    }
    const extension = extname(file).toLowerCase();
    if (component === 'Clip' && extension !== '.gif') throw new Error(`Use Figure for the still ${file}.`);
    if (component === 'Figure' && extension === '.gif') throw new Error(`Use Clip for the animated image ${file}.`);
    let entry = entries.get(path);
    if (!entry) {
      const bytes = await readFile(new URL(path, repository));
      const [width, height] = dimensions(bytes, extension) ?? [];
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
        throw new Error(`Cannot determine intrinsic dimensions: ${path}`);
      }
      entry = { width, height, type: mimeTypes[extension], bytes: bytes.byteLength };
      entries.set(path, entry);
    }
    if (darkFile) {
      const darkExt = extname(darkFile).toLowerCase();
      if (darkExt !== '.svg' || !directories[directory]?.has(darkFile) || /[/\\]/.test(darkFile)) {
        throw new Error(`Missing or non-SVG dark variant: modules/${directory}/${darkFile}`);
      }
      const dPath = assetPath(directory, darkFile);
      let dEntry = entries.get(dPath);
      if (!dEntry) {
        const dBytes = await readFile(new URL(dPath, repository));
        const [dWidth, dHeight] = dimensions(dBytes, darkExt) ?? [];
        if (!Number.isSafeInteger(dWidth) || !Number.isSafeInteger(dHeight) || dWidth <= 0 || dHeight <= 0) {
          throw new Error(`Cannot determine intrinsic dimensions: ${dPath}`);
        }
        dEntry = { width: dWidth, height: dHeight, type: mimeTypes[darkExt], bytes: dBytes.byteLength };
        entries.set(dPath, dEntry);
      }
      if (dEntry.width !== entry.width || dEntry.height !== entry.height) {
        throw new Error(`Dark variant dimensions ${dEntry.width}x${dEntry.height} differ from light ${entry.width}x${entry.height}: ${dPath}`);
      }
      for (const svgPath of [path, dPath]) {
        const svg = await readFile(new URL(svgPath, repository), 'utf8');
        const root = [...elements(parseFragment(svg))].find((node) => node.tagName === 'svg');
        const labelledBy = attr(root ?? {}, 'aria-labelledby')?.trim();
        if (!root || attr(root, 'role') !== 'img' || !labelledBy) {
          throw new Error(`Themed diagram SVG missing role="img" or aria-labelledby: ${svgPath}`);
        }
        const labeledIds = labelledBy.split(/\s+/);
        const ids = [...elements(root)].map((node) => attr(node, 'id')).filter((id) => id !== undefined);
        if (ids.some((id) => !id) || new Set(ids).size !== ids.length) {
          throw new Error(`Themed diagram SVG contains empty or duplicate IDs: ${svgPath}`);
        }
        for (const id of labeledIds) {
          if (!ids.includes(id)) throw new Error(`Themed diagram SVG missing aria-labelledby target #${id}: ${svgPath}`);
        }
        const childElements = (root.childNodes ?? []).filter((node) => node.tagName);
        const [titleNode, descNode] = childElements;
        if (titleNode?.tagName !== 'title' || descNode?.tagName !== 'desc'
            || !textContent(titleNode).trim() || !textContent(descNode).trim()) {
          throw new Error(`Themed diagram SVG must start with non-empty <title> and <desc>: ${svgPath}`);
        }
        const titleId = attr(titleNode, 'id');
        const descId = attr(descNode, 'id');
        if (!titleId || !descId || !labeledIds.includes(titleId) || !labeledIds.includes(descId)) {
          throw new Error(`Themed diagram SVG aria-labelledby must reference both <title> and <desc> IDs: ${svgPath}`);
        }
        if (/northwestern/i.test(svg)) {
          throw new Error(`Themed diagram SVG contains disallowed institutional text: ${svgPath}`);
        }
      }
      entry.dark = dPath;
    }
    if (clickToPlay) {
      const pFile = posterFile(file);
      const pPath = posterPath(file);
      if (!directories.posters?.has(pFile) || /[/\\]/.test(pFile)) {
        throw new Error(`Missing exact static poster still: modules/posters/${pFile}`);
      }
      let pEntry = entries.get(pPath);
      if (!pEntry) {
        const pBytes = await readFile(new URL(pPath, repository));
        const [pWidth, pHeight] = dimensions(pBytes, '.webp') ?? [];
        if (!Number.isSafeInteger(pWidth) || !Number.isSafeInteger(pHeight) || pWidth <= 0 || pHeight <= 0) {
          throw new Error(`Cannot determine intrinsic dimensions: ${pPath}`);
        }
        pEntry = { width: pWidth, height: pHeight, type: mimeTypes['.webp'], bytes: pBytes.byteLength };
        entries.set(pPath, pEntry);
      }
      if (pEntry.width !== entry.width || pEntry.height !== entry.height) {
        throw new Error(`Poster dimensions ${pEntry.width}x${pEntry.height} differ from GIF ${entry.width}x${entry.height}: ${pPath}`);
      }
      entry.poster = pPath;
      entry.posterBytes = pEntry.bytes;
    }
  }
  return Object.fromEntries(entries);
}

// Validate the module manifest and each lesson's frontmatter, and return every lesson media reference.
export async function validateManifest() {
  const allReferences = [];
  const stems = new Set();
  for (const [index, { stem, number, title }] of modules.entries()) {
    if (number !== String(index + 1).padStart(2, '0') || !/^\d{2}-[a-z]+$/.test(stem) || stems.has(stem) || !title.trim()) {
      throw new Error(`Invalid or duplicate module manifest entry: ${number} ${stem}`);
    }
    stems.add(stem);
  }
  const lessons = (await readdir(new URL('src/content/modules/', site))).filter((name) => name.endsWith('.mdx'));
  const unknown = lessons.filter((name) => !stems.has(name.slice(0, -4)));
  if (unknown.length) throw new Error(`Lesson MDX not in the module manifest: ${unknown.join(', ')}`);
  for (const { stem, number, mdx } of await convertedModules()) {
    const { fields } = frontmatter(mdx);
    // Authored page titles may be longer or shorter than the navigation title in modules.ts
    // (e.g. "Module 9 — Integration" vs "Shock & Arrest Integration"), but must carry the display number.
    const titleNumber = /^Module (\d+) [\u2014\u2013-] \S/.exec(fields.title ?? '')?.[1];
    if (fields.module !== number || titleNumber !== String(Number(number)) || !fields.subtitle?.trim()) {
      throw new Error(`${stem}.mdx: expected module ID ${number}, a title starting "Module ${Number(number)} — ", and a non-empty subtitle.`);
    }
    const refs = mdxMedia(mdx, `src/content/modules/${stem}.mdx`);
    const isPilot = clickToPlayPilotStems.has(stem);
    for (const ref of refs) {
      if (ref.component !== 'Clip') continue;
      if (isPilot && !ref.clickToPlay) {
        throw new Error(`${stem}.mdx: pilot module clip must opt into clickToPlay: ${ref.file}`);
      }
      if (!isPilot && ref.clickToPlay) {
        throw new Error(`${stem}.mdx: clickToPlay is scoped to the Module 02 pilot only: ${ref.file}`);
      }
    }
    allReferences.push(...refs);
  }
  return allReferences;
}

async function compiledInventory(includeFixture) {
  const files = [
    ...(await readdir(new URL('src/content/modules/', site)))
      .filter((name) => name.endsWith('.mdx')).map((name) => new URL(`src/content/modules/${name}`, site)),
    new URL('src/pages/index.astro', site),
  ];
  if (includeFixture) files.push(caseMdx);
  const refs = await Promise.all(files.map(async (file) => mdxMedia(await readText(file), file.pathname)));
  return inventory(refs.flat());
}

async function keptPublishedAssets() {
  const directories = Object.fromEntries(await Promise.all(['gifs', 'images'].map(async (directory) => [
    directory, new Set(await readdir(new URL(`modules/${directory}/`, repository))),
  ])));
  const kept = new Map();
  for (const item of publishedInventory.unembeddedPublishedMedia ?? []) {
    if (item.disposition !== 'keep') continue;
    const match = /^modules\/(gifs|images)\/([^/\\]+)$/.exec(item.path ?? '');
    if (!match) {
      throw new Error(`Invalid kept unembedded media path in published-inventory.json: ${item.path}`);
    }
    const [, directory, file] = match;
    if (!directories[directory]?.has(file)) {
      throw new Error(`Missing kept unembedded media in source modules/${directory}/${file}`);
    }
    const extension = extname(file).toLowerCase();
    const type = mimeTypes[extension];
    if (!type) {
      throw new Error(`Unsupported kept unembedded media extension: ${item.path}`);
    }
    kept.set(assetPath(directory, file), { type });
  }
  return Object.fromEntries(kept);
}

export function moduleAssets({ fixture = false } = {}) {
  let assets;
  let keptAssets;
  let credits;
  return {
    name: 'pocus-module-assets',
    hooks: {
      async 'astro:config:setup'({ addWatchFile, command, config, updateConfig }) {
        if (command === 'preview') return;
        await validateManifest();
        [assets, keptAssets, credits] = await Promise.all([
          compiledInventory(fixture),
          keptPublishedAssets(),
          moduleCredits(),
        ]);
        const generated = new URL('.astro/pilot/', site);
        await mkdir(generated, { recursive: true });
        await writeFile(new URL(fixture ? 'fixture-assets.json' : 'assets.json', generated), `${JSON.stringify(assets, null, 2)}\n`);
        for (const { stem } of await convertedModules()) {
          addWatchFile(moduleMdx(stem));
          addWatchFile(anchorFile(stem));
        }
        addWatchFile(creditsMdx);
        addWatchFile(new URL('src/content/published-inventory.json', site));
        const base = config.base.replace(/\/$/, '');
        const resolved = '\0' + contentId;
        updateConfig({ vite: { plugins: [{
          name: 'pocus-content-data',
          resolveId: (id) => id === contentId ? resolved : undefined,
          load: (id) => id === resolved
            ? `export const assets = ${JSON.stringify(assets)}; export const credits = ${JSON.stringify(credits)};`
            : undefined,
          configureServer(server) {
            server.middlewares.use((request, response, next) => {
              const pathname = request.url?.split('?')[0];
              if (!pathname?.startsWith(`${base}/modules/`)) return next();
              const rawPath = pathname.slice(base.length + 1);
              const match = /^modules\/(gifs|images|posters)\/([^/]+)$/.exec(rawPath);
              if (!match) return next();
              let decodedFile;
              try {
                decodedFile = decodeURIComponent(match[2]);
              } catch {
                return next();
              }
              if (/[/\\]/.test(decodedFile)) return next();
              const canonicalPath = assetPath(match[1], decodedFile);
              const asset = (Object.hasOwn(assets, canonicalPath) && assets[canonicalPath])
                || (Object.hasOwn(keptAssets, canonicalPath) && keptAssets[canonicalPath]);
              if (!asset || !['GET', 'HEAD'].includes(request.method)) return next();
              response.setHeader('Content-Type', asset.type);
              if (request.method === 'HEAD') return response.end();
              const stream = createReadStream(new URL(canonicalPath, repository));
              stream.on('error', next);
              stream.pipe(response);
            });
          },
        }] } });
      },
      async 'astro:build:done'({ dir }) {
        const allPaths = new Set([...Object.keys(assets), ...Object.keys(keptAssets)]);
        await Promise.all([...allPaths].map(async (path) => {
          const output = new URL(path, dir);
          await mkdir(new URL('.', output), { recursive: true });
          await copyFile(new URL(path, repository), output);
        }));
      },
    },
  };
}

if (import.meta.main) {
  const lessonAssets = await inventory(await validateManifest());
  const mdxAssets = await compiledInventory(true);
  const kept = await keptPublishedAssets();
  await moduleCredits();
  const posterEntries = Object.entries(lessonAssets).filter(([path]) => path.startsWith('modules/posters/'));
  const posterBytes = posterEntries.reduce((sum, [, meta]) => sum + (meta.bytes ?? 0), 0);
  console.log(
    `Verified dimensions and exact filenames for ${Object.keys(lessonAssets).length - posterEntries.length} lesson assets, `
    + `${posterEntries.length} click-to-play posters (${(posterBytes / 1024).toFixed(2)} KiB), `
    + `${Object.keys(mdxAssets).length - posterEntries.length} MDX/fixture assets, and ${Object.keys(kept).length} owner-kept unembedded assets.`,
  );
}
