import { readFile } from 'node:fs/promises';
import { parseFragment } from 'parse5';
import { modules } from '../src/lib/modules.ts';

export const repository = new URL('../../', import.meta.url);
export const site = new URL('../', import.meta.url);
export const caseMdx = new URL('fixtures/02-lv-case-1.mdx', site);
export const moduleMdx = (stem) => new URL(`src/content/modules/${stem}.mdx`, site);
export const anchorFile = (stem) => new URL(`src/content/anchors/${stem}.json`, site);
export const readText = (file) => readFile(file, 'utf8').then((text) => text.replace(/\r\n/g, '\n'));
export const normalize = (text) => text.replace(/\s+/g, ' ').trim();
export const normalizeQuotes = (text) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
export { modules };

// Every lesson in the module manifest must have its MDX source. After cutover MDX is the only
// authoring source, so a missing lesson is an error rather than an unconverted module.
export async function convertedModules() {
  return Promise.all(modules.map(async (module) => ({ ...module, mdx: await readText(moduleMdx(module.stem)) })));
}

// Parse authored QuizItem blocks: each needs a unique id and exactly one Question followed by one Answer.
export function mdxQuiz(source, label) {
  const items = [...source.matchAll(/<QuizItem\b([^>]*)>([\s\S]*?)<\/QuizItem>/g)];
  const ids = new Set();
  const parsed = items.map((match) => {
    const [, props, body] = match;
    const id = /\bid="([^"]+)"/.exec(props)?.[1];
    const pair = /^\s*<Question>\s*(\S[\s\S]*?)<\/Question>\s*<Answer\b[^>]*>\s*(\S[\s\S]*?)<\/Answer>\s*$/.exec(body);
    if (!id || ids.has(id) || !pair) {
      const line = source.slice(0, match.index).split('\n').length;
      throw new Error(`${label}:${line}: invalid or duplicate quiz item ${id}.`);
    }
    ids.add(id);
    return { id, question: pair[1], answer: pair[2] };
  });
  if (items.length !== [...source.matchAll(/<QuizItem\b/g)].length) {
    throw new Error(`${label}: an unclosed QuizItem was found.`);
  }
  return parsed;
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
export const posterFile = (file) => file.replace(/\.gif$/i, '.webp');
export const posterPath = (file) => assetPath('posters', posterFile(file));
export const clickToPlayPilotStems = new Set(['02-lv']);

export function mdxMedia(source, label) {
  return [...source.matchAll(/<(Clip|Figure)\b((?:"[^"]*"|'[^']*'|[^"'<>])*)>/g)].map((match) => {
    const [, component, props] = match;
    const attrs = new Map();
    for (const attrMatch of props.matchAll(/([A-Za-z_][\w-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}))?/g)) {
      const [, name, dq, sq, expr] = attrMatch;
      attrs.set(name, dq ?? sq ?? (expr !== undefined ? expr.trim() : true));
    }
    const file = typeof attrs.get('file') === 'string' ? attrs.get('file') : undefined;
    const darkFile = component === 'Figure' && typeof attrs.get('darkFile') === 'string'
      ? decodeHtml(attrs.get('darkFile'))
      : undefined;
    const alt = typeof attrs.get('alt') === 'string' ? attrs.get('alt') : undefined;
    const folder = typeof attrs.get('directory') === 'string' ? attrs.get('directory') : undefined;
    const rawClickToPlay = attrs.get('clickToPlay');
    const clickToPlay = component === 'Clip' && (rawClickToPlay === true || rawClickToPlay === 'true');
    if (!file || !alt?.trim() || (folder && !['gifs', 'images'].includes(folder))) {
      const line = source.slice(0, match.index).split('\n').length;
      throw new Error(`${label}:${line}: media needs literal file and alt props and a valid directory.`);
    }
    return {
      component,
      directory: component === 'Clip' ? 'gifs' : folder ?? 'images',
      file: decodeHtml(file),
      ...(darkFile ? { darkFile } : {}),
      alt: decodeHtml(alt),
      clickToPlay,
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
