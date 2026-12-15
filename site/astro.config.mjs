import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import { satteri } from '@astrojs/markdown-satteri';
import { moduleAssets } from './scripts/module-assets.mjs';
import { legacyHeadings } from './scripts/pilot-anchors.mjs';
import { anchorFile, convertedModules, readText } from './scripts/pilot-source.mjs';
import { checkQuizFeedbackMounts, reviewModuleBuilds } from './scripts/pilot-review.mjs';
import { checkCredits } from './scripts/credits.mjs';

const anchors = Object.fromEntries(await Promise.all((await convertedModules()).map(async ({ stem }) => [
  stem, JSON.parse(await readText(anchorFile(stem))),
])));

export default defineConfig({
  base: '/NUFSM.CCM_US',
  output: 'static',
  outDir: './dist',
  build: { format: 'file' },
  vite: {
    resolve: {
      alias: {
        'intl-messageformat': fileURLToPath(new URL('./src/lib/intl-messageformat-lite.ts', import.meta.url)),
      },
    },
  },
  markdown: {
    processor: satteri({
      features: { smartPunctuation: false },
      hastPlugins: [legacyHeadings(anchors)],
    }),
  },
  integrations: [
    react(), mdx(), moduleAssets(),
    {
      name: 'pocus-module-review',
      hooks: {
        async 'astro:build:done'({ dir }) {
          await reviewModuleBuilds(dir);
          await checkQuizFeedbackMounts(dir);
          await checkCredits(dir);
        },
      },
    },
  ],
});
