import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import { satteri } from '@astrojs/markdown-satteri';
import anchors from './src/content/anchors/01-windows.json' with { type: 'json' };
import { moduleAssets } from './scripts/module-assets.mjs';
import { legacyHeadings } from './scripts/pilot-anchors.mjs';
import { reviewPilotBuild } from './scripts/pilot-review.mjs';

export default defineConfig({
  base: '/NUFSM.CCM_US',
  output: 'static',
  outDir: './dist',
  build: { format: 'file' },
  markdown: {
    processor: satteri({
      features: { smartPunctuation: false },
      hastPlugins: [legacyHeadings(anchors)],
    }),
  },
  integrations: [
    react(), mdx(), moduleAssets(),
    {
      name: 'pocus-pilot-review',
      hooks: { 'astro:build:done': ({ dir }) => reviewPilotBuild(dir) },
    },
  ],
});
