import { normalize, normalizeQuotes } from './pilot-source.mjs';

// The per-module snapshots in src/content/anchors/ record every heading, quiz disclosure, TOC and
// lesson ID published by the Quarto site (captured from the rollback snapshot before cutover). They
// are a published-URL contract for bookmarks and deep links: the build fails if any is lost. They
// are no longer regenerated. Headings receive their legacy ID by matching depth and text, so to
// rename a heading, change its `text` in the snapshot in the same PR and keep its `id`. Never drop a
// published ID.
export function legacyHeadings(inventory) {
  return () => ({
    name: 'pocus-legacy-heading-ids',
    element: {
      filter: ['h2', 'h3', 'h4', 'h5', 'h6'],
      visit(node, context) {
        const stem = context.fileURL?.pathname.match(/\/content\/modules\/([^/]+)\.mdx$/)?.[1];
        const heading = inventory[stem]?.headings.find(({ text, depth }) =>
          normalizeQuotes(text) === normalizeQuotes(normalize(context.textContent(node)))
          && depth === Number(node.tagName[1]));
        if (heading) context.setProperty(node, 'id', heading.id);
      },
    },
  });
}
