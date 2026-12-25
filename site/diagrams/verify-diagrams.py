#!/usr/bin/env python3
"""Verify exported standalone SVGs for PR 12 Astryx Neutral diagrams."""

from __future__ import annotations

import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
IMAGES_DIR = ROOT / "modules" / "images"

EXPECTED_SVGS = [
    ("shock-arrest-framework", 880, 620),
    ("shock-arrest-framework-dark", 880, 620),
    ("lung-acquisition-steps", 880, 340),
    ("lung-acquisition-steps-dark", 880, 340),
    ("learning-path", 840, 256),
    ("learning-path-dark", 840, 256),
]

BANNED_RE = re.compile(r"\b(northwestern|nufsm|feinberg)\b", re.IGNORECASE)

# Profile WCAG 2.1 contrast checks (Astryx Neutral)
CONTRAST_CHECKS = [
    # (label, fg, bg, min_ratio)
    ("light ink on paper", "#000000", "#ffffff", 4.5),
    ("dark ink on paper", "#ffffff", "#262626", 4.5),
    ("light ink on paper-2", "#000000", "#f1f1f1", 4.5),
    ("dark ink on paper-2", "#ffffff", "#1b1b1b", 4.5),
    ("light muted on paper", "#474747", "#ffffff", 4.5),
    ("dark muted on paper", "#9e9e9e", "#262626", 4.5),
    ("light muted on paper-2", "#474747", "#f1f1f1", 4.5),
    ("dark muted on paper-2", "#9e9e9e", "#1b1b1b", 4.5),
    ("light muted on accent-tint", "#474747", "#d4d4d4", 4.5),
    ("light ink on accent-tint", "#000000", "#d4d4d4", 4.5),
    ("dark ink on accent-tint", "#ffffff", "#474747", 4.5),
    ("dark accent on accent-tint", "#f1f1f1", "#474747", 4.5),
    ("light ink-strong on accent", "#ffffff", "#1b1b1b", 4.5),
    ("dark ink-strong on accent", "#111111", "#f1f1f1", 4.5),
    ("light indicator-mark on paper", "#c9303a", "#ffffff", 3.0),
    ("dark indicator-mark on paper", "#ff705d", "#262626", 3.0),
    ("light indicator-mark on paper-2", "#c9303a", "#f1f1f1", 3.0),
    ("dark indicator-mark on paper-2", "#ff705d", "#1b1b1b", 3.0),
    ("light indicator-text on paper-2", "#c0262c", "#f1f1f1", 4.5),
    ("dark indicator-text on paper-2", "#ffaea7", "#1b1b1b", 4.5),
    ("light rule-clinical on paper", "#474747", "#ffffff", 3.0),
    ("dark rule-clinical on paper", "#9e9e9e", "#262626", 3.0),
]


def srgb_to_linear(channel: int) -> float:
    c = channel / 255.0
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def rel_luminance(hex_color: str) -> float:
    h = hex_color.lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return 0.2126 * srgb_to_linear(r) + 0.7152 * srgb_to_linear(g) + 0.0722 * srgb_to_linear(b)


def contrast_ratio(fg: str, bg: str) -> float:
    l1 = rel_luminance(fg)
    l2 = rel_luminance(bg)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def local_name(tag: str) -> str:
    return tag.split("}", 1)[-1]


def verify_svg(slug: str, expected_w: int, expected_h: int) -> list[str]:
    errors: list[str] = []
    svg_path = IMAGES_DIR / f"{slug}.svg"
    if not svg_path.is_file():
        return [f"{svg_path}: file missing"]

    raw = svg_path.read_text(encoding="utf-8")
    if BANNED_RE.search(raw):
        errors.append(f"{svg_path.name}: contains banned institutional text")

    try:
        root = ET.fromstring(raw)
    except ET.ParseError as exc:
        return [f"{svg_path.name}: invalid XML: {exc}"]

    if local_name(root.tag) != "svg":
        errors.append(f"{svg_path.name}: root element is not <svg>")
        return errors

    if root.attrib.get("role") != "img":
        errors.append(f"{svg_path.name}: missing role='img'")

    expected_aria = [f"{slug}-title", f"{slug}-desc"]
    aria_labelledby = root.attrib.get("aria-labelledby", "").split()
    if aria_labelledby != expected_aria:
        errors.append(
            f"{svg_path.name}: aria-labelledby={aria_labelledby!r}, expected {expected_aria!r}"
        )

    for attr, expected_val in (
        ("width", str(expected_w)),
        ("height", str(expected_h)),
        ("viewBox", f"0 0 {expected_w} {expected_h}"),
    ):
        actual = root.attrib.get(attr)
        if actual != expected_val:
            errors.append(f"{svg_path.name}: {attr}={actual!r}, expected {expected_val!r}")

    children = list(root)
    if len(children) < 2:
        errors.append(f"{svg_path.name}: expected <title> and <desc> as first children")
    else:
        title_el, desc_el = children[0], children[1]
        if local_name(title_el.tag) != "title" or title_el.attrib.get("id") != f"{slug}-title":
            errors.append(f"{svg_path.name}: first child must be <title id='{slug}-title'>")
        if not (title_el.text or "").strip():
            errors.append(f"{svg_path.name}: <title> is empty")
        if local_name(desc_el.tag) != "desc" or desc_el.attrib.get("id") != f"{slug}-desc":
            errors.append(f"{svg_path.name}: second child must be <desc id='{slug}-desc'>")
        if not (desc_el.text or "").strip():
            errors.append(f"{svg_path.name}: <desc> is empty")

    seen_ids: set[str] = set()
    for elem in root.iter():
        elem_id = elem.attrib.get("id")
        if elem_id is not None:
            if not elem_id.startswith(f"{slug}-"):
                errors.append(f"{svg_path.name}: ID {elem_id!r} does not start with '{slug}-'")
            if elem_id in seen_ids:
                errors.append(f"{svg_path.name}: duplicate ID {elem_id!r}")
            seen_ids.add(elem_id)

    return errors


def main() -> int:
    all_errors: list[str] = []

    for slug, w, h in EXPECTED_SVGS:
        errs = verify_svg(slug, w, h)
        if errs:
            all_errors.extend(errs)
        else:
            print(f"OK SVG: modules/images/{slug}.svg ({w}x{h})")

    for label, fg, bg, min_ratio in CONTRAST_CHECKS:
        ratio = contrast_ratio(fg, bg)
        if ratio < min_ratio:
            all_errors.append(
                f"CONTRAST FAIL [{label}]: {fg} on {bg} = {ratio:.2f}:1 (< {min_ratio}:1)"
            )
        else:
            print(f"OK CONTRAST [{label}]: {fg} on {bg} = {ratio:.2f}:1 (>= {min_ratio}:1)")

    if all_errors:
        print("\nFAILURES:", file=sys.stderr)
        for err in all_errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print("\nAll 6 SVGs and contrast tokens passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
