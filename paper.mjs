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
const rule = x => fields(x, 'kind note allOrNothing') && ['fixed', 'allCorrect', 'unordered', 'partial', 'choice', 'other', 'unknown'].includes(x.kind) &&
  optional(x.note, v => label(v, 500)) &&
  optional(x.allOrNothing, value => x.kind==='unordered' && typeof value==='boolean');
const refs = x => list(x, r => fields(r, 'bookId sectionId') && code(r.bookId) && code(r.sectionId), 0, 30) &&
  distinct(x, r => r.bookId + ':' + r.sectionId);
const question = q => fields(q, 'number answerNumbers points unit grading references correctAnswers') && label(q.number, 40) &&
  optional(q.answerNumbers, a => list(a, v => label(v, 40), 1, 30) && distinct(a, v => v)) &&
  optional(q.points, points) && optional(q.unit, label) && optional(q.grading, rule) && optional(q.references, refs) &&
  optional(q.correctAnswers, a => list(a, v => label(v, 80), 1, 30) && Boolean(q.answerNumbers && q.answerNumbers.length === a.length));
const section = s => fields(s, 'number points field grading references questions additive') && label(s.number, 40) && points(s.points) && optional(s.field,label) &&
  optional(s.additive, flag => typeof flag === 'boolean') &&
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
const run = r => fields(r, 'round additive totalAdditive sections choiceGroups source examYear examDay') && integer(r.round, 1, 999) &&
  optional(r.examYear, n=>integer(n,1900,2200)) && optional(r.examDay,n=>integer(n,1,2)) &&
  optional(r.additive, x => typeof x === 'boolean') && optional(r.totalAdditive, flag => typeof flag === 'boolean') &&
  sections(r.sections) && validChoices(r.choiceGroups, r.sections) && optional(r.source,source);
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

export function paperSnapshot(template, { round, additive, totalAdditive, sections, choiceGroups, source }) {
  const unverified = (source ?? template.source)?.status==='unverified';
  return {
    templateId: template.id, round, additive: additive === true, ...(unverified && {unverified:true}), ...(template.curriculum && {curriculum:template.curriculum}), ...(choiceGroups && { choiceGroups }),
    ...(totalAdditive !== undefined && {totalAdditive}),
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
export const UNIT_SCORING_VERSION = 2;
const fixed = q => q.grading?.kind === 'fixed' && q.points !== undefined && (q.answerNumbers?.length ?? 1) === 1;
function canCalculateLegacySection(paper, section) {
  return !paper.unverified && paper.additive && (!section.grading || section.grading.kind === 'fixed') &&
    section.questions?.every(fixed) && sum(section.questions.map(q => q.points)) === section.points;
}
function isBinaryUnit(grading,version) {
  return grading?.kind==='fixed' || grading?.kind==='allCorrect' ||
    (grading?.kind==='unordered' && (version===undefined || grading.allOrNothing===true));
}
function sectionUnits(paper, i, missed) {
  const section = paper.sections[i];
  const questions = section.questions ?? [];
  const slots = new Set();
  const overlapping = new Set();
  for (const {answerNumbers} of questions) for (const number of answerNumbers ?? []) {
    if (slots.has(number)) overlapping.add(number);
    slots.add(number);
  }
  const units = questions.map((question,j) => {
    const key = errorKey(i,j);
    const shared = question.answerNumbers?.some(number => overlapping.has(number));
    const mode = shared ? 'overlap' : paper.unverified || question.points===undefined ? 'unknown' :
      isBinaryUnit(question.grading,paper.unitScoring.version) ? 'binary' : 'manual';
    const typed = paper.unitScoring.marks?.[key];
    const mark = mode==='binary' || mode==='manual' ? typed ?? null : null;
    const checkedScore = mode==='binary' ? (missed.has(key) ? 0 : question.points) : null;
    const conflictingMark = checkedScore!==null && mark!==null && checkedScore!==mark && (paper.confirmed || missed.has(key));
    return {key,mode,points:question.points,score:mark??checkedScore,mark,checkedScore,conflictingMark};
  });
  const registered=units.filter(unit=>unit.mode==='binary' || unit.mode==='manual');
  const difference=cents(section.points)-cents(sum(questions.map(q=>q.points??0)));
  const canSum = !paper.unverified && !overlapping.size && section.additive!==false &&
    (!section.grading || section.grading.kind==='fixed') && registered.length>0 &&
    (difference>0 || (difference===0 && registered.length===units.length));
  const remainingMax=canSum && difference>0 ? difference/100 : null;
  const remainder=paper.unitScoring.remainders?.[i];
  const minimum=canSum ? sum(registered.map(unit=>unit.score??0).concat(remainder??0)) : null;
  const maximum=canSum ? sum(registered.map(unit=>unit.score??unit.points).concat(remainder??remainingMax??0)) : null;
  const declared = section.additive ?? (paper.additive || undefined);
  return {units,canSum,remainingMax,minimum,maximum,needsConfirmation:canSum && declared===undefined,
    accepted:canSum && (declared===true || paper.unitScoring.sections?.includes(String(i))),
    preview:minimum===maximum ? minimum : null};
}

function missedWithUnitMarks(paper) {
  const missed = new Set(paper.missed);
  for (const [key,score] of Object.entries(paper.unitScoring?.marks ?? {})) {
    const [i,j] = key.split(':').map(Number);
    const max = paper.sections[i].questions[j].points;
    if (score<max) missed.add(key);
    else missed.delete(key);
  }
  return missed;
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
export const paperError = (paper, key) => missedWithUnitMarks(paper).has(key) ? errorAt(paper, key) : null;
export function selectedErrors(paper) {
  return [...missedWithUnitMarks(paper)].map(key => errorAt(paper, key));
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
  if (!fields(paper, 'templateId round additive totalAdditive sections choiceGroups selected scores missed confirmed manualScore unverified curriculum autoFill unitScoring') || !code(paper.templateId) ||
      !integer(paper.round, 1, 999) || typeof paper.additive !== 'boolean' || !sections(s) ||
      !optional(paper.totalAdditive, flag=>typeof flag==='boolean') ||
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
  if (paper.unitScoring!==undefined) validateUnitScoring(paper,indices);
  return paper;
}

function validateUnitScoring(paper, indices) {
  const settings=paper.unitScoring;
  if (!fields(settings,'version marks sections total remainders') ||
      !optional(settings.version,value=>value===UNIT_SCORING_VERSION) ||
      !optional(settings.marks,object) || !optional(settings.remainders,object) || !optional(settings.total,value=>value===true) ||
      !optional(settings.sections,values=>list(values, i=>typeof i==='string',0,50) && distinct(values,i=>i))) {
    throw Error('採点単位の記録形式を確認してください。');
  }
  const allowedSections=new Set();
  const allowedMarks=new Map();
  const allowedRemainders=new Map();
  for (const i of indices) {
    const allocation=sectionUnits(paper,i,new Set());
    if (allocation.needsConfirmation) allowedSections.add(String(i));
    if (allocation.remainingMax!==null) allowedRemainders.set(String(i),allocation.remainingMax);
    allocation.units.forEach(({key,mode},j)=>{
      if (mode==='binary' || mode==='manual') allowedMarks.set(key,paper.sections[i].questions[j].points);
    });
  }
  if (settings.sections?.some(i=>!allowedSections.has(i)) ||
      (settings.total && (paper.unverified || paper.totalAdditive!==undefined || paper.additive)) ||
      Object.entries(settings.marks??{}).some(([key,mark])=>!allowedMarks.has(key) || !points(mark,0,allowedMarks.get(key))) ||
      Object.entries(settings.remainders??{}).some(([key,mark])=>!allowedRemainders.has(key) || !points(mark,0,allowedRemainders.get(key)))) {
    throw Error('選んだ大問の採点条件と配点を確認してください。');
  }
}

export function paperResult(paper) {
  const indices = activeSectionIndices(paper);
  if (!indices) return null;
  const { sections, scores, manualScore } = paper;
  const max = sum(indices.map(i => sections[i].points));
  const missed = new Set(paper.missed);
  const previewScores = sections.map(() => null);
  const allocations = [];
  for (const i of indices) {
    if (paper.unitScoring) {
      allocations[i]=sectionUnits(paper,i,missed);
      previewScores[i]=allocations[i].preview;
    } else if (canCalculateLegacySection(paper, sections[i])) {
      previewScores[i] = sum(sections[i].questions.filter((_, j) => !missed.has(errorKey(i,j))).map(q => q.points));
    }
  }
  const previewSubtotal = indices.every(i => previewScores[i] !== null)
    ? sum(indices.map(i => previewScores[i])) : null;
  const totalRule = paper.totalAdditive ?? (paper.additive || undefined);
  const needsTotalConfirmation = Boolean(paper.unitScoring && !paper.unverified && totalRule===undefined);
  const canSumTotal = !paper.unverified && (!paper.unitScoring || totalRule===true ||
    (needsTotalConfirmation && paper.unitScoring.total));
  // A discrepancy with any authoritative mark makes inferred point losses unreliable.
  const useInferred = paper.confirmed && previewSubtotal !== null &&
    (!paper.unitScoring || (canSumTotal && indices.every(i=>allocations[i].accepted))) &&
    (manualScore === null || manualScore === previewSubtotal) &&
    indices.every(i => scores[i] === null || scores[i] === previewScores[i]);
  const sectionScores = scores.slice();
  // Older backups keep their original all-or-nothing calculation.
  if (useInferred || ((paper.autoFill || paper.unitScoring) && paper.confirmed)) {
    for (const i of indices) {
      if (!paper.unitScoring || allocations[i].accepted) sectionScores[i] ??= previewScores[i];
    }
  }
  const hasAllSections = indices.every(i => sectionScores[i] !== null);
  const subtotal = hasAllSections ? sum(indices.map(i => sectionScores[i])) : null;
  const autoTotal=canSumTotal ? subtotal : null;
  const score = manualScore ?? autoTotal;
  const sectionConflicts = paper.confirmed ? indices.filter(i=>{
    if (scores[i]===null) return false;
    const allocation=allocations[i];
    if (!allocation) return previewScores[i]!==null && scores[i]!==previewScores[i];
    return allocation.accepted && (scores[i]<allocation.minimum || scores[i]>allocation.maximum);
  }) : [];
  const totalConflict = manualScore!==null && autoTotal!==null && manualScore!==autoTotal;
  const conflictingConfirmation = paper.confirmed && !missedWithUnitMarks(paper).size &&
    ((score !== null && score < max) || indices.some(i => scores[i] !== null && scores[i] < sections[i].points));
  return { indices, score, max, sectionScores, subtotal, autoTotal, previewScores, previewSubtotal, allocations, needsTotalConfirmation,
    sectionConflicts, totalConflict,
    eligible:previewSubtotal !== null, useInferred, conflictingConfirmation };
}

export const paperUnitPreview = (unit, missed) => unit.score ?? (unit.mode==='manual' ? (missed.has(unit.key) ? 0 : unit.points) : null);

// Display-only estimates. Saving and weakness analysis continue to use paperResult.
export function paperScoreSummary(paper, result) {
  if (!result) return null;
  const missed = new Set(paper.missed);
  const sections = result.indices.map(i => {
    const {number,points:max} = paper.sections[i];
    const score = result.sectionScores[i];
    const row = {i,number,max};
    if (score!==null) return {...row,score,kind:paper.scores[i]!==null?'manual':'calculated',
      conflict:result.sectionConflicts.includes(i)};
    if (paper.unverified) return {...row,kind:'unavailable'};
    const allocation = result.allocations[i];
    const preview = result.previewScores[i];
    if (!allocation?.canSum) {
      return preview!==null ? {...row,score:preview,kind:'ready'} :
        {...row,kind:'range',low:0,high:max,known:0,knownMax:0};
    }
    const remainder = paper.unitScoring?.remainders?.[i];
    const units = allocation.units.filter(unit=>unit.mode==='binary' || unit.mode==='manual');
    const known = sum(units.map(unit=>paperUnitPreview(unit,missed)).concat(remainder??0));
    if (allocation.remainingMax!==null && remainder===undefined) {
      return {...row,kind:'range',low:allocation.minimum,high:allocation.maximum,known,
        knownMax:sum(units.map(unit=>unit.points))};
    }
    return {...row,score:known,kind:preview!==null && allocation.accepted?'ready':'reference',
      low:allocation.minimum,high:allocation.maximum};
  });
  const {max} = result;
  const assumesAddition = result.needsTotalConfirmation && !paper.unitScoring.total;
  let preview = {kind:'unavailable',max};
  if (!paper.unverified && paper.totalAdditive!==false) {
    if (sections.some(row=>row.kind==='range')) {
      preview = {kind:'range',max,assumesAddition,low:sum(sections.map(row=>row.low??row.score)),
        high:sum(sections.map(row=>row.high??row.score)),known:sum(sections.map(row=>row.known??row.score)),
        knownMax:sum(sections.map(row=>row.knownMax??row.max))};
    } else {
      const reference = paper.confirmed || assumesAddition || sections.some(row=>row.kind==='reference');
      preview = {kind:reference?'reference':'ready',max,score:sum(sections.map(row=>row.score)),assumesAddition};
    }
  }
  const total = paper.manualScore!==null ? {kind:'manual',max,score:paper.manualScore} :
    result.autoTotal!==null ? {kind:'calculated',max,score:result.autoTotal} : preview;
  return {sections,total,
    comparison:total.kind==='manual' && preview.score!==undefined && preview.score!==total.score ? preview : null};
}

export function paperUnitStats(records) {
  const units = new Map();
  for (const { paper, subject, attempt } of records) {
    if (!paper || paper.unverified) continue;
    const result = paperResult(paper);
    const confirmed = paper.confirmed && !result.conflictingConfirmation;
    const missed = missedWithUnitMarks(paper);
    for (const i of result.indices) {
      const allocation = result.allocations[i];
      const sectionConflict = result.sectionConflicts.includes(i);
      // A disagreement with a paper total cannot be attributed to a particular question.
      const canCertifyLoss = allocation ? confirmed && allocation.accepted && !result.totalConflict && !sectionConflict :
        result.useInferred;
      paper.sections[i].questions?.forEach((question, j) => {
        const wrong = missed.has(errorKey(i,j));
        const unit = allocation?.units[j];
        if (unit?.mode==='overlap') return;
        const checked = confirmed && (!unit || unit.mode==='binary' || unit.mark!==null || wrong);
        if (!question.unit || (!checked && !wrong)) return;
        const curriculum=paper.curriculum??'unknown';
        const key = JSON.stringify([subject, question.unit, attempt,curriculum]);
        const row = units.get(key) ?? {
          subject, unit: question.unit, attempt, curriculum, errors: 0, count: 0, confirmedErrors: 0, loss: 0, lossCount: 0,
        };
        if (wrong) row.errors++;
        if (checked) {
          row.count++;
          if (wrong) row.confirmedErrors++;
        }
        if (canCertifyLoss && (!unit || unit.score!==null)) {
          row.lossCount++;
          if (wrong) row.loss += cents(question.points)-cents(unit?.score ?? 0);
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
