import { readFile } from 'node:fs/promises';
import { parseFragment } from 'parse5';
import { moduleGroups } from '../src/lib/modules.ts';

export const repository = new URL('../../', import.meta.url);
export const site = new URL('../', import.meta.url);
export const pilotStem = '01-windows';
export const caseMdx = new URL('fixtures/02-lv-case-1.mdx', site);
export const moduleMdx = (stem) => new URL(`src/content/modules/${stem}.mdx`, site);
export const anchorFile = (stem) => new URL(`src/content/anchors/${stem}.json`, site);
export const readText = (file) => readFile(file, 'utf8').then((text) => text.replace(/\r\n/g, '\n'));
export const normalize = (text) => text.replace(/\s+/g, ' ').trim();
export const normalizeQuotes = (text) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
export const modules = moduleGroups.flatMap(({ modules }) => modules);

export async function convertedModules() {
  const converted = [];
  for (const module of modules) {
    const mdx = await readText(moduleMdx(module.stem)).catch((error) => {
      if (error.code !== 'ENOENT' || module.stem === pilotStem) throw error;
    });
    if (mdx !== undefined) converted.push({ ...module, mdx });
  }
  return converted;
}

export function qmdQuiz(source, label) {
  const questions = [...source.matchAll(/^\*\*Q(\d+)\.\*\*/gm)];
  const answers = [...source.matchAll(/^:{3,}[ \t]+\{\.callout-caution[ \t]+collapse="true"\}[ \t]*$/gm)];
  const pairs = [...source.matchAll(/^(\*\*Q(\d+)\.\*\*[^\n]*(?:\n(?!\n|:::)[^\n]*)*)\n[ \t]*\n:{3,}[ \t]+\{\.callout-caution[ \t]+collapse="true"\}[ \t]*\n([\s\S]+?)^:{3,}[ \t]*$/gm)];
  const invalid = questions.find((question, index) => question.index !== pairs[index]?.index
    || Number(question[1]) !== index + 1 || !/^\*\*Answer\*\*\s+\S/m.test(pairs[index][3]));
  if (invalid || answers.length !== pairs.length) {
    const line = source.slice(0, invalid?.index ?? answers.find(({ index }) =>
      !pairs.some((pair) => index > pair.index && index < pair.index + pair[0].length))?.index ?? 0).split('\n').length;
    throw new Error(`${label}:${line}: a numbered question or collapsed answer could not be paired.`);
  }
  return pairs.map((match) => ({
    question: match[1], number: Number(match[2]), answer: match[3].trim(),
    start: match.index, end: match.index + match[0].length,
  }));
}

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
