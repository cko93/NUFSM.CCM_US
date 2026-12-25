import { build } from 'astro';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import config from '../astro.config.mjs';
import { moduleAssets } from './module-assets.mjs';
import { textBlocks } from './pilot-review.mjs';
import { assetPath, attr, caseMdx, elements, hasAttr, mdxMedia, normalize, readText, site } from './pilot-source.mjs';

// CaseCard regression test: render the committed M02 Case 1 fixture through the real lesson
// components and check its heading, ordered teaching text, closed interpretation and local clip.
const caseId = 'case-1-hypotension-after-stemi';
const caseTitle = 'Case 1: Hypotension after STEMI';
const fixture = await readText(caseMdx);

const dist = new URL('.astro/pilot/fixture-dist/', site);
const route = '/m02-case-preview';
await build({
  ...config,
  configFile: false,
  root: fileURLToPath(site),
  outDir: fileURLToPath(dist),
  integrations: [
    ...config.integrations.filter(({ name }) => !['pocus-module-assets', 'pocus-module-review'].includes(name)),
    moduleAssets({ fixture: true }),
    {
      name: 'pocus-test-case-route',
      hooks: {
        'astro:config:setup': ({ injectRoute }) => injectRoute({
          pattern: route,
          entrypoint: new URL('fixtures/m02-case-preview.astro', site),
        }),
      },
    },
  ],
});

const html = parse(await readText(new URL('m02-case-preview.html', dist)));
const cases = [...elements(html)].filter((node) => hasAttr(node, 'data-case'));
if (cases.length !== 1) throw new Error('Expected exactly one rendered M02 case.');
const [caseCard] = cases;
const nodes = [...elements(caseCard)];
const media = mdxMedia(fixture, 'fixtures/02-lv-case-1.mdx');
if (media.length !== 1) throw new Error('The M02 case fixture must reference one clip.');
const path = assetPath(media[0].directory, media[0].file);
const blocks = textBlocks(caseCard, () => '[Image]');
const details = nodes.find((node) => node.tagName === 'details');
const image = nodes.find((node) => node.tagName === 'img');
// Teaching text and the clip must render in authored order, ending with the closed interpretation.
const order = [caseTitle, 'Clinical scenario:', 'What exam would you perform?', '[Image]', 'What you see:', 'How does this change management?']
  .map((text) => blocks.findIndex((block) => block.startsWith(text)));
if (attr(caseCard, 'aria-labelledby') !== caseId
    || !nodes.some((node) => node.tagName === 'h3' && attr(node, 'id') === caseId)
    || blocks[0] !== caseTitle
    || order.some((at, index) => at === -1 || (index > 0 && at <= order[index - 1]))
    || !details || hasAttr(details, 'open')
    || !details.childNodes.some((node) => node.tagName === 'summary' && normalize(textBlocks(node).join(' ')) === 'How does this change management?')
    || textBlocks(details).length < 2
    || attr(image ?? {}, 'src') !== `${config.base}/${path}` || normalize(attr(image ?? {}, 'alt') ?? '') !== normalize(media[0].alt)
    || !(await stat(new URL(path, dist))).isFile()) {
  throw new Error('The M02 fixture is missing its case heading, ordered teaching text, disclosure, or local clip.');
}

console.log(`One M02 case rendered with its interpretation, source text and clip at ${dist.pathname}m02-case-preview.html.`);
