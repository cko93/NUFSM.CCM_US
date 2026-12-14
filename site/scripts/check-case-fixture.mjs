import { build } from 'astro';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import config from '../astro.config.mjs';
import { caseId, caseSource, convertCase } from './convert-case.mjs';
import { moduleAssets } from './module-assets.mjs';
import { sourceHtml, textBlocks } from './pilot-review.mjs';
import { assetPath, attr, caseMdx, elements, hasAttr, qmdMedia, readText, site } from './pilot-source.mjs';

if (await readText(caseMdx) !== await convertCase()) throw new Error('M02 case fixture differs from its QMD conversion.');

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
const { title, lines } = await caseSource();
const expected = await sourceHtml(`### ${title}\n${lines.join('\n').replace('**How does this change management?**\n', '**How does this change management?**\n\n')}`);
const media = qmdMedia(lines.join('\n'));
if (media.length !== 1) throw new Error('The M02 QMD case must reference one clip.');
const path = assetPath(media[0].directory, media[0].file);
if (attr(caseCard, 'aria-labelledby') !== caseId
    || !nodes.some((node) => node.tagName === 'h3' && attr(node, 'id') === caseId)
    || !nodes.some((node) => node.tagName === 'details' && !hasAttr(node, 'open'))
    || !nodes.some((node) => node.tagName === 'img' && attr(node, 'src') === `${config.base}/${path}`)
    || !(await stat(new URL(path, dist))).isFile()
    || JSON.stringify(textBlocks(caseCard)) !== JSON.stringify(textBlocks(expected))) {
  throw new Error('The M02 fixture is missing its case heading, ordered teaching text, disclosure, or local clip.');
}

console.log(`One M02 case rendered with its interpretation, source text and clip at ${dist.pathname}m02-case-preview.html.`);
