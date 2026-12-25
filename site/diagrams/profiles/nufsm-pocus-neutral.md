<!-- diagram-design-profile
name: Critical Care POCUS (Astryx Neutral)
slug: nufsm-pocus-neutral
source-url: none
created: 2026-12-25
updated: 2026-12-25
notes: Critical Care POCUS curriculum profile mapped strictly from @astryxdesign/theme-neutral/dist/theme.css
-->
# Style Guide — Critical Care POCUS (Astryx Neutral)

**Single source of truth for colors, typography, and schematic anatomy tokens** across the Critical Care POCUS curriculum clinical diagrams. All UI and semantic roles derive directly from `@astryxdesign/theme-neutral/dist/theme.css` (`light-dark(...)` tokens).

---

## Tokens

### Core semantic roles

| Role | Astryx Neutral Source Token | Light | Dark | Purpose |
|---|---|---|---|---|
| `paper` | `--color-background-surface` | `#ffffff` | `#262626` | Diagram canvas, opaque label masks, card surface |
| `paper-2` | `--color-background-muted` | `#f1f1f1` | `#1b1b1b` | Secondary container fill, summary card fill |
| `ink` | `--color-text-primary` | `#000000` | `#ffffff` | Primary titles, labels, primary strokes |
| `ink-strong` | `--color-on-accent` | `#ffffff` | `#111111` | High-contrast text on `accent` fills |
| `muted` | `--color-text-secondary` | `#474747` | `#9e9e9e` | Subtitles, secondary labels, leader lines, clinical boundaries |
| `soft` | `--color-icon-secondary` (marks) / `--color-text-secondary` (labels) | `#6a6a6a` / `#474747` | `#9e9e9e` | Secondary structural marks (`#6a6a6a`/`#9e9e9e`); text labels stay `#474747`/`#9e9e9e` for ≥ 4.5:1 |
| `rule` | `--color-border` | `rgba(0,0,0,0.08)` | `rgba(255,255,255,0.10)` | Decorative dividers only |
| `rule-solid` | `--color-border-emphasized` | `#d4d4d4` | `#525252` | Non-essential container hairlines |
| `rule-clinical` | `--color-text-secondary` | `#474747` | `#9e9e9e` | Clinical/anatomical boundary hairlines requiring ≥ 3:1 contrast |
| `accent` | `--color-accent` | `#1b1b1b` | `#f1f1f1` | Focal probe body, primary focal elements |
| `accent-tint` | `--color-accent-muted` | `#d4d4d4` | `#474747` | Focal callout tint fill |
| `link` | `--color-text-accent` | `#1b1b1b` | `#f1f1f1` | Link text/callouts (always paired with underline or destination label) |

### Clinical semantic hues

Strictly sourced from Astryx Neutral shipped tokens and **always paired with non-color cues** (arrows, dashed/solid stroke patterns, dot/chevron shapes, and explicit text labels):

| Role | Astryx Neutral Source Token | Light | Dark | Clinical Use |
|---|---|---|---|---|
| `indicator-mark` | `--color-error` | `#c9303a` | `#ff705d` | Probe orientation indicator dot, indicator arrow |
| `indicator-text` | `--color-text-error` | `#c0262c` | `#ffaea7` | Probe indicator / alert text label |
| `rotation-mark` | `--color-info` | `#0074e2` | `#6d9cfe` | Probe rotation arc arrow (`90° CW`), probe cable boot accent |
| `rotation-text` | `--color-text-info` | `#0067ce` | `#a1caff` | Probe rotation angle label |

### Schematic anatomy palette

Harmonized with Astryx Neutral grayscale surfaces in both light and dark skins while preserving ultrasound visual semantics (dark anechoic blood pool, intermediate echogenicity myocardium, crisp pericardial boundary):

| Role | Light | Dark | Purpose & Adjacent Surface |
|---|---|---|---|
| `torso-fill` | `#f1f1f1` (`--color-background-muted`) | `#303030` (`--color-background-gray`) | Neutral anatomical torso silhouette fill |
| `torso-stroke` | `#474747` (`--color-text-secondary`) | `#9e9e9e` (`--color-text-secondary`) | Torso contour outline against `paper` & `torso-fill` |
| `landmark-stroke` | `#6a6a6a` (`--color-icon-secondary`) | `#8c8c8c` | Clavicles, ribs, sternum, costal margin, xiphoid on `torso-fill` |
| `heart-tint` | `#e2e2e2` (`--color-background-gray`) | `#3d3d3d` | Subtle mediastinal cardiac reference silhouette inside torso |
| `probe-ghost` | `#474747` (dashed `4,3`, 0.45 opacity) | `#9e9e9e` (dashed `4,3`, 0.45 opacity) | Starting probe position (`PLAX`) |
| `sector-fill` | `#f1f1f1` (`--color-background-muted`) | `#1b1b1b` (`--color-background-muted`) | Ultrasound beam sector fan |
| `sector-stroke` | `#6a6a6a` (`--color-icon-secondary`) | `#9e9e9e` (`--color-text-secondary`) | Sector boundary against `paper` & `sector-fill` |
| `myocardium-fill` | `#8e7c7b` | `#7a6a69` | Myocardium walls and papillary muscles against `sector-fill` & `blood-pool` |
| `blood-pool` | `#1b1b1b` (`--color-accent`) | `#111111` (`--color-on-accent`) | LV & RV anechoic cavities |
| `chamber-label` | `#ffffff` | `#ffffff` | Chamber labels (`LV`, `RV`) inside `blood-pool` |
| `pericardium-stroke` | `#1b1b1b` (with `#ffffff` inner echogenic rim) | `#f1f1f1` (`--color-accent`) | Hyperechoic pericardial boundary around myocardium |

---

## Verified WCAG 2.1 Contrast Table

Computed via relative luminance ($L$) and $(L_1 + 0.05) / (L_2 + 0.05)$ in Python (`site/diagrams/verify-step1.py`). Minimums: **4.5:1** for regular text, **3.0:1** for essential non-text marks and boundaries.

| Role / Pair | Light Mode (`fg` on `bg`) | Light Ratio | Dark Mode (`fg` on `bg`) | Dark Ratio | Requirement | Status |
|---|---|---|---|---|---|---|
| `ink` on `paper` | `#000000` on `#ffffff` | 21.00:1 | `#ffffff` on `#262626` | 15.13:1 | ≥ 4.5:1 | PASS |
| `ink` on `paper-2` | `#000000` on `#f1f1f1` | 18.59:1 | `#ffffff` on `#1b1b1b` | 17.22:1 | ≥ 4.5:1 | PASS |
| `muted` on `paper` | `#474747` on `#ffffff` | 9.29:1 | `#9e9e9e` on `#262626` | 5.65:1 | ≥ 4.5:1 | PASS |
| `muted` on `paper-2` | `#474747` on `#f1f1f1` | 8.23:1 | `#9e9e9e` on `#1b1b1b` | 6.43:1 | ≥ 4.5:1 | PASS |
| `soft` (mark) on `paper` | `#6a6a6a` on `#ffffff` | 5.41:1 | `#9e9e9e` on `#262626` | 5.65:1 | ≥ 3.0:1 | PASS |
| `soft` (mark) on `paper-2` | `#6a6a6a` on `#f1f1f1` | 4.79:1 | `#9e9e9e` on `#1b1b1b` | 6.43:1 | ≥ 3.0:1 | PASS |
| `soft` (label) on `paper` | `#474747` on `#ffffff` | 9.29:1 | `#9e9e9e` on `#262626` | 5.65:1 | ≥ 4.5:1 | PASS |
| `accent` on `paper` | `#1b1b1b` on `#ffffff` | 17.22:1 | `#f1f1f1` on `#262626` | 13.40:1 | ≥ 4.5:1 | PASS |
| `ink-strong` on `accent` | `#ffffff` on `#1b1b1b` | 17.22:1 | `#111111` on `#f1f1f1` | 16.72:1 | ≥ 4.5:1 | PASS |
| `ink` on `accent-tint` | `#000000` on `#d4d4d4` | 14.17:1 | `#ffffff` on `#474747` | 9.29:1 | ≥ 4.5:1 | PASS |
| `link` on `paper` | `#1b1b1b` on `#ffffff` | 17.22:1 | `#f1f1f1` on `#262626` | 13.40:1 | ≥ 4.5:1 | PASS |
| `rule-clinical` on `paper` | `#474747` on `#ffffff` | 9.29:1 | `#9e9e9e` on `#262626` | 5.65:1 | ≥ 3.0:1 | PASS |
| `indicator-mark` on `paper` | `#c9303a` on `#ffffff` | 5.29:1 | `#ff705d` on `#262626` | 5.57:1 | ≥ 3.0:1 | PASS |
| `indicator-mark` on `torso-fill` | `#c9303a` on `#f1f1f1` | 4.69:1 | `#ff705d` on `#303030` | 4.86:1 | ≥ 3.0:1 | PASS |
| `indicator-text` on `paper` | `#c0262c` on `#ffffff` | 5.91:1 | `#ffaea7` on `#262626` | 8.55:1 | ≥ 4.5:1 | PASS |
| `indicator-text` on `torso-fill` | `#c0262c` on `#f1f1f1` | 5.23:1 | `#ffaea7` on `#303030` | 7.46:1 | ≥ 4.5:1 | PASS |
| `rotation-mark` on `paper` | `#0074e2` on `#ffffff` | 4.57:1 | `#6d9cfe` on `#262626` | 5.65:1 | ≥ 3.0:1 | PASS |
| `rotation-mark` on `torso-fill` | `#0074e2` on `#f1f1f1` | 4.05:1 | `#6d9cfe` on `#303030` | 4.93:1 | ≥ 3.0:1 | PASS |
| `rotation-text` on `paper` | `#0067ce` on `#ffffff` | 5.48:1 | `#a1caff` on `#262626` | 8.94:1 | ≥ 4.5:1 | PASS |
| `rotation-text` on `torso-fill` | `#0067ce` on `#f1f1f1` | 4.85:1 | `#a1caff` on `#303030` | 7.80:1 | ≥ 4.5:1 | PASS |
| `torso-stroke` on `paper` | `#474747` on `#ffffff` | 9.29:1 | `#9e9e9e` on `#262626` | 5.65:1 | ≥ 3.0:1 | PASS |
| `landmark-stroke` on `torso-fill` | `#6a6a6a` on `#f1f1f1` | 4.79:1 | `#8c8c8c` on `#303030` | 3.92:1 | ≥ 3.0:1 | PASS |
| `sector-stroke` on `paper` | `#6a6a6a` on `#ffffff` | 5.41:1 | `#9e9e9e` on `#262626` | 5.65:1 | ≥ 3.0:1 | PASS |
| `myocardium-fill` on `sector-fill` | `#8e7c7b` on `#f1f1f1` | 3.50:1 | `#7a6a69` on `#1b1b1b` | 3.36:1 | ≥ 3.0:1 | PASS |
| `blood-pool` on `myocardium-fill` | `#1b1b1b` on `#8e7c7b` | 4.36:1 | `#111111` on `#7a6a69` | 3.68:1 | ≥ 3.0:1 | PASS |
| `chamber-label` on `blood-pool` | `#ffffff` on `#1b1b1b` | 17.22:1 | `#ffffff` on `#111111` | 18.88:1 | ≥ 4.5:1 | PASS |
| `pericardium-stroke` on `sector-fill` | `#1b1b1b` on `#f1f1f1` | 15.25:1 | `#f1f1f1` on `#1b1b1b` | 15.25:1 | ≥ 3.0:1 | PASS |
| `pericardium-stroke` on `myocardium-fill` | `#1b1b1b` on `#8e7c7b` | 4.36:1 | `#f1f1f1` on `#7a6a69` | 4.54:1 | ≥ 3.0:1 | PASS |

Decorative rules (`rule`: `1.18:1` light / `1.13:1` dark; `rule-solid`: `1.48:1` light / `1.94:1` dark) are never the sole carrier of clinical meaning.

---

## Typography

Font source: `system`

Zero external font `<link>` or `@import` requests are emitted. All stacks match `@astryxdesign/theme-neutral/dist/theme.css`:

| Role | Token | Stack | Size | Weight |
|---|---|---|---|---|
| `title` | `--font-family-heading` | `Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif` | `18–20px` (SVG) / `1.5–2rem` (HTML H1) | `600` |
| `node-name` | `--font-family-body` | `Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif` | `12px` | `600` |
| `sublabel` | `--font-family-body` | `Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif` | `10–11px` | `400`–`500` |
| `eyebrow` / `mono-tag` | `--font-family-code` | `ui-monospace, "SF Mono", Monaco, Consolas, "Liberation Mono", "Courier New", monospace` | `8–10px` | `500` |

- Export with `--system-fonts` (`export_svg.py <html-file> <out.svg> --system-fonts`).
- Verify with `--offline` (`self_check.py --offline <html-file>`).
- Zero institutional or Northwestern display text anywhere inside diagrams or profiles.
