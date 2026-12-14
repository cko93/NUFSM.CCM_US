# PR 1 risk gate

The Astro install, static build, gzip budgets, and provider-less hydration in desktop Chromium were verified outside the sandbox on 2026-12-13. Keep document-owned Neutral and the full stylesheet. The single-root Theme provider fallback was unnecessary in the desktop test. iPhone Safari, keyboard and focus behavior, and blocked storage still need live browser checks.

## Install and build

- `npm install` resolved all exact package pins across 290 packages and wrote `site/package-lock.json`, which was retained. npm reported `EBADENGINE` because the local Node `24.19.0` and npm `11.17.0` differed from the pinned Node `24.24.0` and npm `11.21.3`.
- npm skipped the `@astryxdesign/core` postinstall because it was absent from `allowScripts`. Review of the installed `scripts/postinstall.mjs` and its setup helper confirmed that the script checks for Astryx agent setup and prints an optional `astryx init` reminder. It generates no files or assets. The build and runtime use the package's shipped components and styles, so no `allowScripts` entry is needed.
- `npm run build` succeeded and emitted `dist/index.html`, `dist/modules/01-windows.html`, and `dist/risk-gate.html` under `site/`. The build left `docs/` untouched.
- Claude re-ran the toolchain outside the sandbox on 2026-12-14: `npm run check` reported 0 errors, 0 warnings and 0 hints across 12 files; a fresh `npm run build` succeeded; and `npm run measure` reproduced every value below. (The Codex sandbox itself could not launch npm.)

## Gzip measurements

The measurements come from the 2026-12-13 `site/dist/` build and were reproduced by a fresh build on 2026-12-14.

| Route or phase | Cap | Measured gzip |
| --- | ---: | ---: |
| Render-blocking CSS on `index.html` and `modules/01-windows.html` | 60 KiB per route | 47.77 KiB per route |
| Render-blocking CSS on `risk-gate.html` | 60 KiB | 47.83 KiB |
| Initial JS on `index.html` | 10 KiB | 0.57 KiB |
| Initial JS on `modules/01-windows.html` | 20 KiB | 0.57 KiB |
| Initial JS on `risk-gate.html` | Report only | 2.93 KiB |
| Button and Dialog first activation | 160 KiB | 146.93 KiB |
| TextArea first activation | 160 KiB | 132.07 KiB |
| ChatComposer first activation | 160 KiB | 148.10 KiB |
| Banner first activation | 160 KiB | 131.98 KiB |
| All risk-gate islands after activation | Report only | 172.50 KiB |

`npm run measure` sums gzip sizes for linked CSS, inline styles, JS bootstraps, preloads, and each island's static import graph from the rendered files. It counts inline blocks individually and reports the unique additional chunks per island and in aggregate. A visible island above the fold or an idle callback can start fetching during page load. A cold browser trace must establish actual request timing and transfer sizes.

## Browser verification

Desktop Chromium served by Astro preview at `/NUFSM.CCM_US/risk-gate.html` hydrated all four islands without a Theme provider. There were zero runtime-injected theme style elements and no console errors. System resolved to dark. Switching to Light inside the open Dialog portal re-themed the page, dialog, and header control together, and saved the preference under `nufsm-theme`.

### Pending live checks

- On a recent iPhone with Safari on hospital Wi-Fi, check first paint and time to readable text, CSS `@scope` and `light-dark()`, and the software keyboard on both the TextArea and ChatComposer input. Capture a cold-cache trace for initial JS, first activation, and shared-chunk reuse.
- Verify Escape, focus return to the Dialog trigger, and theme switching with storage blocked in a live browser.

## Earlier offline notes

The first sandbox pass could not launch npm and could not reach the npm registry. The cache supplied React, Astryx, and StyleX for standalone checks. The Astro packages and integrations were unavailable in that cache.

| Package or tool | Exact pin | Offline verification |
| --- | --- | --- |
| Node | `24.24.0` LTS | Declared in `.nvmrc` and `engines` |
| npm | `11.21.3` | Declared in `engines` and `packageManager` |
| Astro | `7.5.1` | Declared |
| `@astrojs/react`, `@astrojs/mdx` | `7.1.9`, `8.2.0` | Declared |
| React, React DOM | `19.3.1`, `19.3.1` | Verified from cached tarballs. The standalone render used one copy of each. |
| Astryx Core, Astryx Neutral | `0.7.16`, `0.7.16` | Verified from cached tarballs. Checked the Core component declarations. |
| `@stylexjs/stylex` | `0.19.2` | Verified from a cached tarball and included in the standalone JS bundles |
| `@astrojs/check` | `0.9.12` | Declared |
| `@types/react`, `@types/react-dom`, TypeScript | `19.3.0`, `19.3.0`, `5.9.3` | Verified from cached tarballs. The four island files type-checked. |
| Acorn, parse5 | `8.19.0`, `8.0.0` | Acorn verified from cache. parse5 declared. |

React server rendering produced the Button trigger, closed native Dialog markup, labeled TextArea, labeled ChatComposer input and send button, and Banner. Each server output contained zero theme `<style>` tags. SSR used Astryx's compiled components and the StyleX runtime peer without a Theme provider or StyleX source compilation. The Dialog moves to a React portal targeting the document body on first click and inherits the document theme. A mocked-DOM test of the pre-paint script covered valid and invalid saved preferences, system changes, both selectors, and blocked storage.

The standalone measurement combined CSS in shell import order and minified it with Lightning CSS `1.33.0`. The theme bootstrap was compressed separately. Rolldown `1.2.19` minified the island bundles, which included React hydration, React DOM, and StyleX. Each activation starts cold and counts shared imports once.

| Asset or phase | Offline gzip |
| --- | ---: |
| Shared CSS | 47.76 KiB |
| Theme bootstrap | 0.57 KiB |
| Button and Dialog first activation | 146.14 KiB |
| TextArea first activation | 131.23 KiB |
| ChatComposer first activation | 147.38 KiB |
| Banner first activation | 131.16 KiB |
| All risk-gate islands after activation | 171.95 KiB |
