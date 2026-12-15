import { convertedModules, mdxMedia, modules, qmdMedia, qmdQuiz, readText, repository } from './pilot-source.mjs';

export async function countModules() {
  const rows = [];
  const converted = new Map((await convertedModules()).map(({ stem, mdx }) => [stem, mdx]));
  for (const { number, stem } of modules) {
    const qmd = await readText(new URL(`modules/${stem}.qmd`, repository));
    const media = qmdMedia(qmd).filter(({ directory }) => directory === 'gifs').length;
    const quiz = qmdQuiz(qmd, `modules/${stem}.qmd`).length;
    const mdx = converted.get(stem);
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
