import { TYPES } from './core.mjs';

const object = x => x && typeof x === 'object' && !Array.isArray(x);
const label = (x, max = 100) => typeof x === 'string' && x.length <= max && x.trim() === x && Boolean(x);
const code = x => typeof x === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(x);
const integer = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const cents = n => Math.round(n * 100);
const points = (n, min = .01, max = 1000000) => typeof n === 'number' && n >= min && n <= max && Math.abs(n * 100 - cents(n)) < 1e-7;
const optional = (x, check) => x === undefined || check(x);
const list = (x, check, min, max) => Array.isArray(x) && x.length >= min && x.length <= max && x.every(check);
const distinct = (x, key) => new Set(x.map(key)).size === x.length;
const sum = values => values.reduce((value, n) => value + cents(n), 0) / 100;
const range = x => fields(x, 'from to') && integer(x.from, 1, 99999) && integer(x.to, x.from, 99999);
function fields(x, allowed) {
  return object(x) && Object.keys(x).every(k => allowed.split(' ').includes(k));
}
const rule = x => fields(x, 'kind note') && ['fixed', 'allCorrect', 'unordered', 'partial', 'choice', 'other', 'unknown'].includes(x.kind) &&
  optional(x.note, v => label(v, 500));
const refs = x => list(x, r => fields(r, 'bookId sectionId') && code(r.bookId) && code(r.sectionId), 0, 30) &&
  distinct(x, r => r.bookId + ':' + r.sectionId);
const question = q => fields(q, 'number answerNumbers points unit grading references correctAnswers') && label(q.number, 40) &&
  optional(q.answerNumbers, a => list(a, v => label(v, 40), 1, 30) && distinct(a, v => v)) &&
  optional(q.points, points) && optional(q.unit, label) && optional(q.grading, rule) && optional(q.references, refs) &&
  optional(q.correctAnswers, a => list(a, v => label(v, 80), 1, 30) && Boolean(q.answerNumbers && q.answerNumbers.length === a.length));
const section = s => fields(s, 'number points field grading references questions') && label(s.number, 40) && points(s.points) && label(s.field) &&
  optional(s.grading, rule) && optional(s.references, refs) &&
  optional(s.questions, q => list(q, question, 1, 100) && distinct(q, item => item.number));
const sections = rows => list(rows, section, 1, 50) && distinct(rows, s => s.number) &&
  rows.reduce((n, s) => n + (s.questions?.length ?? 0), 0) <= 500 && points(sum(rows.map(s => s.points)));
const run = r => fields(r, 'round additive sections') && integer(r.round, 1, 999) && optional(r.additive, x => typeof x === 'boolean') && sections(r.sections);
const source = s => fields(s, 'description status') && label(s.description, 500) && ['verified', 'unverified', 'fictional'].includes(s.status);
const template = t => fields(t, 'id title publisher year subject type mode source runs') && code(t.id) && label(t.title, 150) &&
  label(t.publisher) && integer(t.year, 1900, 2200) && label(t.subject) && TYPES.includes(t.type) &&
  ['common', 'secondary'].includes(t.mode) && source(t.source) && list(t.runs, run, 1, 50) && distinct(t.runs, r => r.round);
const outlineSection = s => fields(s, 'id title unit pages problems') && code(s.id) && label(s.title) && optional(s.unit, label) &&
  optional(s.pages, range) && optional(s.problems, p => list(p, r => range(r) || label(r, 80), 1, 100));
const chapter = c => fields(c, 'title pages sections') && label(c.title) && optional(c.pages, range) && list(c.sections, outlineSection, 1, 100);
export const validOutline = b => fields(b, 'id title subject edition publisher chapters') && code(b.id) && label(b.title, 150) &&
  label(b.subject) && optional(b.edition, label) && optional(b.publisher, label) && list(b.chapters, chapter, 1, 100) &&
  distinct(b.chapters.flatMap(c => c.sections), s => s.id);
export const validTemplates = rows => list(rows, template, 0, 500) && distinct(rows, item => item.id);
export function importBatch(data, kind) {
  const key = kind === 'practice-templates' ? 'templates' : 'books';
  const values = data?.[key];
  const validate = key === 'templates' ? template : validOutline;
  if (!fields(data, `kind version ${key}`) || data.kind !== kind || data.version !== 1 ||
      !Array.isArray(values) || values.length < 1 || values.length > 500) {
    throw Error('JSONの種類・バージョン・件数を仕様書と照合してください。');
  }
  const invalid = values.findIndex(item => !validate(item));
  if (invalid !== -1) throw Error(`${invalid + 1} 件目に無効な項目・配点・重複番号があります。JSON仕様書を確認してください。`);
  if (!distinct(values, item => item.id)) throw Error('同じファイル内に重複するIDがあります。');
  return values;
}

export function paperSnapshot(template, { round, additive, sections }) {
  return {
    templateId: template.id, round, additive: additive === true, sections: sections.map(s => ({
      ...s,
      ...(s.questions && { questions: s.questions.map(({correctAnswers, ...question}) => question) }),
    })),
  };
}
export const paperMax = paper => sum(paper.sections.map(section=>section.points));
export const errorOptions = s => s.questions ?? [{ number: '', references:s.references }];
export const errorKey = (sectionIndex, questionIndex) => `${sectionIndex}:${questionIndex}`;
const fixed = q => q.grading?.kind === 'fixed' && q.points !== undefined && (q.answerNumbers?.length ?? 1) === 1;
export function canCalculateLoss(paper) {
  return paper.additive && paper.sections.every(s =>
    (!s.grading || s.grading.kind === 'fixed') && s.questions?.every(fixed) && sum(s.questions.map(q => q.points)) === s.points);
}
export function selectedErrors(paper) {
  const selected = new Set(paper.missed);
  return paper.sections.flatMap((s, i) => errorOptions(s).flatMap((q, j) => selected.has(errorKey(i,j)) ? [{
    key: errorKey(i,j),
    number: q.number ? `${s.number} / ${q.number}` : s.number,
    unit: q.unit ?? '',
    references: q.number ? [...(q.references ?? []), ...(s.references ?? [])] : (s.references ?? []),
  }] : []));
}
export function paperResult(paper) {
  const validScore = (n, max) => n === null || points(n, 0, max);
  const s = paper?.sections;
  if (!fields(paper, 'templateId round additive sections entry scores missed confirmed manualScore') || !code(paper.templateId) ||
      !integer(paper.round, 1, 999) || typeof paper.additive !== 'boolean' || !sections(s) ||
      !['total', 'sections', 'errors'].includes(paper.entry) || typeof paper.confirmed !== 'boolean' ||
      !list(paper.scores, (n) => validScore(n, 1000000), s.length, s.length) ||
      !paper.scores.every((n,i) => validScore(n,s[i].points)) ||
      !list(paper.missed, x => typeof x === 'string', 0, 550)) throw Error('大問別得点または誤答の形式が正しくありません。');
  const keys = new Set(s.flatMap((section,i) => errorOptions(section).map((_, j) => errorKey(i,j))));
  if (!distinct(paper.missed, key => key) || paper.missed.some(key => !keys.has(key))) throw Error('誤答番号を確認してください。');
  const max = paperMax(paper);
  if (!validScore(paper.manualScore, max) || (paper.entry === 'total' && paper.manualScore === null) ||
      (paper.entry === 'sections' && paper.manualScore !== null)) {
    throw Error('自己採点の得点を0点以上・満点以下で入力してください（小数は2桁まで）。');
  }
  if (paper.entry !== 'errors' && (paper.missed.length || paper.confirmed)) throw Error('記録方法と誤答が一致しません。');
  const canCalculate = canCalculateLoss(paper);
  let sectionScores = paper.entry === 'sections' ? paper.scores : s.map(() => null);
  if (paper.entry === 'errors' && paper.confirmed && canCalculate && paper.manualScore === null) {
    const missed = new Set(paper.missed);
    sectionScores = s.map((section,i) => sum(section.questions.filter((_,j) => !missed.has(errorKey(i,j))).map(q=>q.points)));
  }
  const score = paper.manualScore ?? (sectionScores.every(n => n !== null) ? sum(sectionScores) : null);
  return { score, max, sectionScores, canCalculate };
}
export function referenceSuggestions(state, references) {
  const unique = new Set();
  return references.flatMap(ref => {
    const key = ref.bookId + ':' + ref.sectionId;
    if (unique.has(key)) return [];
    unique.add(key);
    const book = state.books.find(b => b.outline?.id === ref.bookId);
    for (const chapter of book?.outline.chapters ?? []) {
      const section = chapter.sections.find(s => s.id === ref.sectionId);
      if (section) return [{ book, chapter, section, key }];
    }
    return [{ key }];
  });
}
