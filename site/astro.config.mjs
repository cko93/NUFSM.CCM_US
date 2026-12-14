import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';

export default defineConfig({
  base: '/NUFSM.CCM_US',
  output: 'static',
  outDir: './dist',
  build: { format: 'file' },
  integrations: [react(), mdx()],
});
