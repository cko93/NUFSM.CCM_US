import { moduleGroups } from '../src/lib/modules.ts';
import { mdxMedia, pilotStem, qmdMedia, readText, repository, site } from './pilot-source.mjs';

export async function countModules() {
  const rows = [];
  for (const { number, stem } of moduleGroups.flatMap(({ modules }) => modules)) {
    const qmd = await readText(new URL(`modules/${stem}.qmd`, repository));
    const media = qmdMedia(qmd).filter(({ directory }) => directory === 'gifs').length;
    const questions = [...qmd.matchAll(/^\*\*Q(\d+)\.\*\*/gm)];
    const answers = [...qmd.matchAll(/^:{3,}[ \t]+\{\.callout-caution[ \t]+collapse="true"\}[ \t]*$/gm)];
    const pairs = [...qmd.matchAll(/^\*\*Q(\d+)\.\*\*[^\n]*(?:\n(?!\n|:::)[^\n]*)*\n[ \t]*\n:{3,}[ \t]+\{\.callout-caution[ \t]+collapse="true"\}[ \t]*\n([\s\S]+?)^:{3,}[ \t]*$/gm)];
    const quiz = pairs.length;
    if (questions.length !== quiz || answers.length !== quiz
        || pairs.some(([, number, answer], index) => Number(number) !== index + 1 || !/^\*\*Answer\*\*\s+\S/m.test(answer))) {
      throw new Error(`modules/${stem}.qmd: a numbered question or collapsed answer could not be paired.`);
    }
    const mdx = await readText(new URL(`src/content/modules/${stem}.mdx`, site)).catch((error) => {
      if (error.code !== 'ENOENT' || stem === pilotStem) throw error;
    });
    const row = { number, stem, media, quiz, mdxMedia: null, mdxQuiz: null };
    if (mdx !== undefined) {
      const items = [...mdx.matchAll(/<QuizItem\b([^>]*)>([\s\S]*?)<\/QuizItem>/g)];
      const ids = new Set();
      for (const [, props, body] of items) {
        const id = /\bid="([^"]+)"/.exec(props)?.[1];
        const pair = /^\s*<Question>\s*(\S[\s\S]*?)<\/Question>\s*<Answer\b[^>]*>\s*(\S[\s\S]*?)<\/Answer>\s*$/.test(body);
        if (!id || ids.has(id) || !pair) throw new Error(`${stem}: invalid or duplicate quiz item ${id}.`);
        ids.add(id);
      }
      if (items.length !== [...mdx.matchAll(/<QuizItem\b/g)].length) {
        throw new Error(`${stem}: an unclosed QuizItem was found.`);
      }
      row.mdxMedia = mdxMedia(mdx, stem).filter(({ directory }) => directory === 'gifs').length;
      row.mdxQuiz = items.length;
    }
    rows.push(row);
  }
  return rows;
}

if (import.meta.main) {
  const rows = await countModules();
  console.log('Module  Source                   QMD media/quiz   MDX media/quiz');
  for (const row of rows) {
    const converted = row.mdxMedia === null ? '—' : `${row.mdxMedia}/${row.mdxQuiz}`;
    console.log(`${row.number}      ${row.stem.padEnd(24)} ${`${row.media}/${row.quiz}`.padEnd(16)} ${converted}`);
  }
  const total = (key) => rows.reduce((sum, row) => sum + (row[key] ?? 0), 0);
  console.log(`Total QMD: ${total('media')} media, ${total('quiz')} quiz. Converted MDX: ${total('mdxMedia')} media, ${total('mdxQuiz')} quiz.`);
  for (const row of rows.filter(({ mdxMedia }) => mdxMedia !== null)) {
    if (row.media !== row.mdxMedia || row.quiz !== row.mdxQuiz) {
      throw new Error(`${row.stem}: QMD and MDX counts differ.`);
    }
  }
}
