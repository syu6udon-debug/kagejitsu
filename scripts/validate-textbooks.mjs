import { readFile, stat } from 'node:fs/promises';
import { importBatch } from '../paper.mjs';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('使い方: node scripts/validate-textbooks.mjs FILE.json [FILE.json ...]');
  process.exitCode = 2;
}
for (const file of files) {
  try {
    if ((await stat(file)).size > 15 * 1024 * 1024) throw Error('15 MiBを超えています。');
    const data = JSON.parse(await readFile(file, 'utf8'));
    if (!['practice-templates','reference-books'].includes(data?.kind)) throw Error('kind を確認してください。');
    const rows = importBatch(data, data.kind);
    const count = data.kind==='practice-templates' ? rows.reduce((sum,row)=>sum+row.runs.length,0) : null;
    console.log(`OK ${file} — ${rows.length}件${count===null ? '' : `（${count}回）`}`);
  } catch (error) {
    console.error(`NG ${file} — ${error instanceof SyntaxError ? 'JSONの構文を確認してください。' : error.message}`);
    process.exitCode = 1;
  }
}
