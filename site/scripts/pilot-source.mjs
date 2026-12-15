import { readFile } from 'node:fs/promises';
import { parseFragment } from 'parse5';

export const repository = new URL('../../', import.meta.url);
export const site = new URL('../', import.meta.url);
export const pilotStem = '01-windows';
export const pilotMdx = new URL(`src/content/modules/${pilotStem}.mdx`, site);
export const caseMdx = new URL('fixtures/02-lv-case-1.mdx', site);
export const anchorFile = new URL(`src/content/anchors/${pilotStem}.json`, site);
export const readText = (file) => readFile(file, 'utf8').then((text) => text.replace(/\r\n/g, '\n'));
export const normalize = (text) => text.replace(/\s+/g, ' ').trim();

export function* elements(node) {
  if (node.tagName) yield node;
  for (const child of node.childNodes ?? []) yield* elements(child);
}

export function attr(node, name) {
  return node.attrs?.find((attribute) => attribute.name === name)?.value;
}

export function hasAttr(node, name) {
  return attr(node, name) !== undefined;
}

export function textContent(node) {
  return node.value ?? (node.childNodes ?? []).map(textContent).join('');
}

export const decodeHtml = (value) => textContent(parseFragment(value));
export const assetPath = (directory, file) => ['modules', directory, file].map((s) => encodeURIComponent(s).replace(/%2B/gi, '+')).join('/');

export function qmdMedia(source) {
  const images = /<img\b[^>]*>|^!\[[^\]\n]*\]\((?:gifs|images)\/[^\n]+?\)(?=\{|\s*$)/gim;
  return [...source.matchAll(images)].flatMap(([tag]) => {
    const src = tag.startsWith('<')
      ? attr([...elements(parseFragment(tag))][0], 'src')
      : tag.slice(tag.indexOf('](') + 2, -1);
    const path = /^(gifs|images)\/(.+)$/.exec(src ?? '');
    return path ? [{ directory: path[1], file: path[2] }] : [];
  });
}

export function mdxMedia(source, label) {
  return [...source.matchAll(/<(Clip|Figure)\b((?:"[^"]*"|'[^']*'|[^"'<>])*)>/g)].map((match) => {
    const [, component, props] = match;
    const file = /(?:^|\s)file="([^"]+)"/.exec(props)?.[1];
    const alt = /(?:^|\s)alt="([^"]+)"/.exec(props)?.[1];
    const folder = /(?:^|\s)directory="([^"]+)"/.exec(props)?.[1];
    if (!file || !alt?.trim() || (folder && !['gifs', 'images'].includes(folder))) {
      const line = source.slice(0, match.index).split('\n').length;
      throw new Error(`${label}:${line}: media needs literal file and alt props and a valid directory.`);
    }
    return {
      component,
      directory: component === 'Clip' ? 'gifs' : folder ?? 'images',
      file: decodeHtml(file),
    };
  });
}

export function frontmatter(source) {
  const match = /^---\n([\s\S]+?)\n---\n/.exec(source);
  if (!match) throw new Error('Missing module frontmatter.');
  const fields = Object.fromEntries([...match[1].matchAll(/^(\w+): "([^"]+)"$/gm)]
    .map(([, key, value]) => [key, value]));
  return { fields, body: source.slice(match[0].length) };
}
