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
const section = s => fields(s, 'number points field grading references questions') && label(s.number, 40) && points(s.points) && optional(s.field,label) &&
  optional(s.grading, rule) && optional(s.references, refs) &&
  optional(s.questions, q => list(q, question, 1, 100) && distinct(q, item => item.number));
const sections = rows => list(rows, section, 1, 50) && distinct(rows, s => s.number) &&
  rows.reduce((n, s) => n + (s.questions?.length ?? 0), 0) <= 500 && points(sum(rows.map(s => s.points)));
function validChoices(groups, sections) {
  if (groups === undefined) return true;
  const numbers = new Set(sections.map(s => s.number));
  const used = new Set();
  return list(groups, g => fields(g, 'count sections') && list(g.sections, number => {
    if (!numbers.has(number) || used.has(number)) return false;
    used.add(number);
    return true;
  }, 2, 50) && integer(g.count, 1, g.sections.length - 1), 1, 25);
}
const source = s => fields(s, 'description status') && label(s.description, 500) && ['verified', 'unverified', 'fictional'].includes(s.status);
const run = r => fields(r, 'round additive sections choiceGroups source examYear examDay') && integer(r.round, 1, 999) &&
  optional(r.examYear, n=>integer(n,1900,2200)) && optional(r.examDay,n=>integer(n,1,2)) &&
  optional(r.additive, x => typeof x === 'boolean') && sections(r.sections) && validChoices(r.choiceGroups, r.sections) && optional(r.source,source);
const template = t => fields(t, 'id title publisher year subject type mode source runs curriculum') && code(t.id) && label(t.title, 150) &&
  optional(t.curriculum, value=>['new','old','unknown'].includes(value)) && label(t.publisher) && integer(t.year, 1900, 2200) && label(t.subject) && TYPES.includes(t.type) &&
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

export function mergeTemplate(previous, incoming) {
  if (!previous) return incoming;
  if (['year','subject','type','mode'].some(key=>previous[key]!==incoming[key])) {
    throw Error(`「${incoming.title}」の年度・科目・区分・モードを変更する場合は、別の教材IDを使用してください。`);
  }
  const updates = new Map(incoming.runs.map(run=>[run.round,run]));
  const retained = previous.runs.filter(run=>!updates.has(run.round))
    .map(run=>({...run,source:run.source ?? previous.source}));
  const merged = {...incoming,...(incoming.curriculum===undefined && previous.curriculum!==undefined && {curriculum:previous.curriculum}),runs:[...retained,...incoming.runs].sort((a,b)=>a.round-b.round)};
  if (!template(merged)) throw Error('更新後の教材が上限の50回を超えます。別の教材IDを使用してください。');
  return merged;
}

export function paperSnapshot(template, { round, additive, sections, choiceGroups, source }) {
  const unverified = (source ?? template.source)?.status==='unverified';
  return {
    templateId: template.id, round, additive: additive === true, ...(unverified && {unverified:true}), ...(template.curriculum && {curriculum:template.curriculum}), ...(choiceGroups && { choiceGroups }),
    sections: sections.map(s => ({
      ...s,
      ...(s.questions && { questions: s.questions.map(({correctAnswers, ...question}) => question) }),
    })),
  };
}
// Return the original section indices so a choice never changes saved question keys.
export function activeSectionIndices({ sections, choiceGroups = [], selected }) {
  const chosen = new Set(selected);
  const optionalSections = new Set(choiceGroups.flatMap(g => g.sections));
  if (chosen.size !== selected.length || selected.some(number => !optionalSections.has(number)) ||
      choiceGroups.some(g => g.sections.filter(number => chosen.has(number)).length !== g.count)) return null;
  return sections.flatMap((s, i) => !optionalSections.has(s.number) || chosen.has(s.number) ? [i] : []);
}
export const errorOptions = s => s.questions ?? [{ number: '', references:s.references }];
export const errorKey = (sectionIndex, questionIndex) => `${sectionIndex}:${questionIndex}`;
const fixed = q => q.grading?.kind === 'fixed' && q.points !== undefined && (q.answerNumbers?.length ?? 1) === 1;
function canCalculateSection(paper, section) {
  return !paper.unverified && paper.additive && (!section.grading || section.grading.kind === 'fixed') &&
    section.questions?.every(fixed) && sum(section.questions.map(q => q.points)) === section.points;
}
function errorAt(paper, key) {
  const [i, j] = key.split(':').map(Number);
  const section = paper.sections[i];
  const question = errorOptions(section)[j];
  return {
    key,
    number: question.number ? `${section.number} / ${question.number}` : section.number,
    unit: paper.unverified ? '' : question.unit ?? '',
    references: paper.unverified ? [] : question.number ? [...(question.references ?? []), ...(section.references ?? [])] : (section.references ?? []),
  };
}
export const paperError = (paper, key) => paper.missed.includes(key) ? errorAt(paper, key) : null;
export function selectedErrors(paper) {
  return paper.missed.map(key => errorAt(paper, key));
}

// v2 stored one input method at a time. Keep the data that method used.
export function migratePaper(paper) {
  if (!fields(paper, 'templateId round additive sections entry scores missed confirmed manualScore') ||
      !['total', 'sections', 'errors'].includes(paper.entry) ||
      !Array.isArray(paper.scores) || !Array.isArray(paper.missed) || typeof paper.confirmed !== 'boolean' ||
      (paper.entry !== 'errors' && (paper.missed.length || paper.confirmed)) ||
      (paper.entry === 'total' && paper.manualScore === null) ||
      (paper.entry === 'sections' && paper.manualScore !== null)) throw Error('旧形式の演習記録を読み込めません。');
  const { entry, ...record } = paper;
  return { ...record, selected: [], scores: entry === 'sections' ? paper.scores : paper.scores.map(() => null) };
}

const validScore = (n, max) => n === null || points(n, 0, max);
export function validatePaper(paper) {
  const s = paper?.sections;
  if (!fields(paper, 'templateId round additive sections choiceGroups selected scores missed confirmed manualScore unverified curriculum autoFill') || !code(paper.templateId) ||
      !integer(paper.round, 1, 999) || typeof paper.additive !== 'boolean' || !sections(s) ||
      !optional(paper.autoFill,value=>value===true) || !optional(paper.curriculum,value=>['new','old','unknown'].includes(value)) ||
      !optional(paper.unverified,value=>value===true) || !validChoices(paper.choiceGroups, s) || !list(paper.selected, number => label(number, 40), 0, 50) ||
      typeof paper.confirmed !== 'boolean' || !Array.isArray(paper.scores) || paper.scores.length !== s.length ||
      !paper.scores.every((n, i) => validScore(n, s[i].points)) ||
      !list(paper.missed, x => typeof x === 'string', 0, 550)) throw Error('大問別得点または誤答の形式が正しくありません。');
  const indices = activeSectionIndices(paper);
  if (!indices) throw Error('選択問題は各組で指定された数だけ選んでください。');
  const keys = new Set(indices.flatMap(i => errorOptions(s[i]).map((_, j) => errorKey(i,j))));
  if (!distinct(paper.missed, key => key) || paper.missed.some(key => !keys.has(key))) throw Error('誤答番号を確認してください。');
  if (paper.scores.some((score, i) => score !== null && !indices.includes(i))) throw Error('選択しなかった大問の得点は入力できません。');
  if (!validScore(paper.manualScore, sum(indices.map(i => s[i].points)))) {
    throw Error('自己採点の得点を0点以上・満点以下で入力してください（小数は2桁まで）。');
  }
  return paper;
}

export function paperResult(paper) {
  const indices = activeSectionIndices(paper);
  if (!indices) return null;
  const { sections, scores, manualScore } = paper;
  const max = sum(indices.map(i => sections[i].points));
  const missed = new Set(paper.missed);
  const previewScores = sections.map(() => null);
  for (const i of indices) {
    if (canCalculateSection(paper, sections[i])) {
      previewScores[i] = sum(sections[i].questions.filter((_, j) => !missed.has(errorKey(i,j))).map(q => q.points));
    }
  }
  const previewSubtotal = indices.every(i => previewScores[i] !== null)
    ? sum(indices.map(i => previewScores[i])) : null;
  // A discrepancy with any authoritative mark makes inferred point losses unreliable.
  const useInferred = paper.confirmed && previewSubtotal !== null &&
    (manualScore === null || manualScore === previewSubtotal) &&
    indices.every(i => scores[i] === null || scores[i] === previewScores[i]);
  const sectionScores = scores.slice();
  // Older backups keep their original all-or-nothing calculation.
  if (useInferred || (paper.autoFill && paper.confirmed)) {
    for (const i of indices) sectionScores[i] ??= previewScores[i];
  }
  const hasAllSections = indices.every(i => sectionScores[i] !== null);
  const subtotal = hasAllSections ? sum(indices.map(i => sectionScores[i])) : null;
  const score = manualScore ?? (paper.unverified ? null : subtotal);
  const conflictingConfirmation = paper.confirmed && !missed.size &&
    ((score !== null && score < max) || indices.some(i => scores[i] !== null && scores[i] < sections[i].points));
  return { indices, score, max, sectionScores, subtotal, previewScores, previewSubtotal,
    eligible:previewSubtotal !== null, useInferred, conflictingConfirmation };
}

export function paperUnitStats(records) {
  const units = new Map();
  for (const { paper, subject, attempt } of records) {
    if (!paper || paper.unverified) continue;
    const result = paperResult(paper);
    const confirmed = paper.confirmed && !result.conflictingConfirmation;
    const missed = new Set(paper.missed);
    for (const i of result.indices) {
      paper.sections[i].questions?.forEach((question, j) => {
        const wrong = missed.has(errorKey(i,j));
        if (!question.unit || (!confirmed && !wrong)) return;
        const curriculum=paper.curriculum??'unknown';
        const key = JSON.stringify([subject, question.unit, attempt,curriculum]);
        const row = units.get(key) ?? {
          subject, unit: question.unit, attempt, curriculum, errors: 0, count: 0, confirmedErrors: 0, loss: 0, lossCount: 0,
        };
        if (wrong) row.errors++;
        if (confirmed) {
          row.count++;
          if (wrong) row.confirmedErrors++;
        }
        if (result.useInferred) {
          row.lossCount++;
          if (wrong) row.loss += cents(question.points);
        }
        units.set(key, row);
      });
    }
  }
  return [...units.values()].map(row => ({ ...row, loss: row.loss / 100, rate: row.count ? row.confirmedErrors / row.count : null }));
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
