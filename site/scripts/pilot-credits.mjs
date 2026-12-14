import { decodeHtml, readText, repository } from './pilot-source.mjs';

const rowIds = {
  'Normal apical four-chamber': 'm01-apical-four-chamber',
  'Normal apical five-chamber': 'm01-apical-five-chamber',
  'Normal aortic valve (PSAX)': 'm01-psax-aortic-valve',
  'Normal mitral valve (PSAX)': 'm01-psax-mitral-valve',
  'Normal PLAX': 'm01-plax',
  'Normal PSAX (papillary muscle level)': 'm01-psax-papillary-muscle',
  'Normal subcostal view': 'm01-subcostal',
  'IVC emptying into the right atrium (subcostal)': 'm01-subcostal-ivc',
};

export async function moduleCredits() {
  const source = await readText(new URL('credits.qmd', repository));
  const section = /^### Module 1 —[^\n]*\n([\s\S]+?)(?=^### Module 2 —)/m.exec(source)?.[1];
  if (!section) throw new Error('credits.qmd: cannot find the M01 section.');

  const credits = {};
  for (const [title, id] of Object.entries(rowIds)) {
    const rows = section.split('\n').filter((line) => line.startsWith(`| ${title} |`));
    const [, , contributor, sourceLink] = rows[0]?.split('|').map((cell) => cell.trim()) ?? [];
    const link = /^\[([^\]]+)\]\((https:\/\/[^)]+)\)$/.exec(sourceLink ?? '');
    if (rows.length !== 1 || !contributor || !link) throw new Error(`credits.qmd: invalid M01 credit row for ${title}.`);
    credits[id] = { title, contributor: decodeHtml(contributor), sourceLabel: link[1], sourceUrl: link[2] };
  }

  credits['m01-plax-landmarks'] = {
    title: 'PLAX landmark schematic',
    contributor: 'Original curriculum artwork created with Codex (2026-09-14)',
    sourceLabel: 'ASE comprehensive TTE guideline (anatomical reference)',
    sourceUrl: /\[ASE comprehensive TTE guideline\]\((https:\/\/[^)]+)\)/.exec(section)?.[1],
  };
  if (!credits['m01-plax-landmarks'].sourceUrl) throw new Error('credits.qmd: missing the PLAX schematic reference.');
  credits['m01-rv-inflow'] = { title: 'Normal PLAX RV inflow view', contributor: 'Contributor pending' };
  return credits;
}
