import { writeFile } from 'node:fs/promises';
import { convertedModules, mdxMedia, mdxQuiz, readText, site } from './pilot-source.mjs';

// Reviewed per-module counts. A change in media or quiz counts must update this file in the
// same PR (npm run snapshot:counts) so the reviewer sees and approves it.
export const countsBaseline = new URL('src/content/content-baseline.json', site);

export async function countModules() {
  return (await convertedModules()).map(({ number, stem, mdx }) => {
    const label = `src/content/modules/${stem}.mdx`;
    const media = mdxMedia(mdx, label);
    const quiz = mdxQuiz(mdx, label);
    return {
      number,
      stem,
      media: media.filter(({ directory }) => directory === 'gifs').length,
      figures: media.filter(({ directory }) => directory === 'images').length,
      quiz: quiz.length,
      quizIds: quiz.map(({ id }) => id),
    };
  });
}

export async function readCountsBaseline() {
  const baseline = JSON.parse(await readText(countsBaseline));
  if (!Array.isArray(baseline.modules)) throw new Error('content-baseline.json: missing modules array.');
  return baseline;
}

// Fails when any module's counts or quiz IDs differ from the reviewed baseline.
export async function checkCounts(rows) {
  rows ??= await countModules();
  const baseline = await readCountsBaseline();
  const errors = [];
  const expected = new Map(baseline.modules.map((row) => [row.stem, row]));
  for (const row of rows) {
    const reviewed = expected.get(row.stem);
    expected.delete(row.stem);
    if (!reviewed) {
      errors.push(`${row.stem}: not in content-baseline.json.`);
      continue;
    }
    for (const key of ['number', 'media', 'figures', 'quiz']) {
      if (reviewed[key] !== row[key]) errors.push(`${row.stem}: ${key} is ${row[key]}, baseline ${reviewed[key]}.`);
    }
    if (JSON.stringify(reviewed.quizIds) !== JSON.stringify(row.quizIds)) {
      errors.push(`${row.stem}: quiz IDs ${JSON.stringify(row.quizIds)} differ from baseline ${JSON.stringify(reviewed.quizIds)}.`);
    }
  }
  if (expected.size) errors.push(`content-baseline.json lists unknown modules: ${[...expected.keys()].join(', ')}`);
  if (errors.length) {
    throw new Error(`Content counts differ from src/content/content-baseline.json:\n- ${errors.join('\n- ')}\n`
      + 'If the change is intended, run npm run snapshot:counts and include the baseline update in the same PR for review.');
  }
  return rows;
}

export const total = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0);

if (import.meta.main) {
  const rows = await countModules();
  if (process.argv.includes('--write')) {
    const modules = rows.map(({ number, stem, media, figures, quiz, quizIds }) => ({ number, stem, media, figures, quiz, quizIds }));
    await writeFile(countsBaseline, `${JSON.stringify({
      description: 'Reviewed per-module MDX counts: media = Clip references (modules/gifs/), figures = Figure references (modules/images/), quiz = QuizItem pairs. Update with npm run snapshot:counts only for an intended, reviewed content change.',
      totals: { media: total(rows, 'media'), figures: total(rows, 'figures'), quiz: total(rows, 'quiz') },
      modules,
    }, null, 2)}\n`);
    console.log(`Wrote ${countsBaseline.pathname}`);
  } else {
    console.log('Module  Source                   Media  Figures  Quiz');
    for (const row of rows) {
      console.log(`${row.number}      ${row.stem.padEnd(24)} ${String(row.media).padEnd(6)} ${String(row.figures).padEnd(8)} ${row.quiz}`);
    }
    console.log(`Total MDX: ${total(rows, 'media')} media, ${total(rows, 'figures')} figures, ${total(rows, 'quiz')} quiz.`);
    await checkCounts(rows);
    console.log('Counts match src/content/content-baseline.json.');
  }
}
