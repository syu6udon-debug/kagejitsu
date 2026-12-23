import { validateStrategy } from './strategy.mjs';
import { SECTION_RESULTS } from './section-progress.mjs';
import { ACTIVITIES } from './timing.mjs';
import { proposalsForDay, FOCUS } from './study-plan.mjs';
import { migratePaper, validatePaper, paperResult, validTemplates, validOutline } from './paper.mjs';

export const SUBJECTS = [
  ['国語', 200, 90], ['英語リーディング', 100, 80], ['英語リスニング', 100, 30],
  ['数学ⅠA', 100, 70], ['数学ⅡBC', 100, 70], ['物理', 100, 60], ['化学', 100, 60],
  ['地理総合・地理探究', 100, 60], ['情報Ⅰ', 100, 60],
].map(([name, max, minutes]) => ({ name, max, minutes }));
export const TYPES = ['共通テスト過去問', '共通テスト追試験', '予想問題集', '模擬試験', '大学別過去問', 'その他'];
export const CAUSES = ['知識不足', '方針が立たない', '計算ミス', '読み違い', '時間不足', '論証不足', 'その他'];
export const ABILITY = ['自力で完答', '部分的に解答', 'ヒントがあれば解答可能', '解答・解説を見れば理解できる', '解説を見ても理解できない'];
export const STAGES = ['問題理解', '解法の発想', '立式', '計算', '論証', '最終解答'];
export const EXAM_FIRST = '2027-01-16';
export const EXAM_LAST = '2027-01-17';
export const id = () => globalThis.crypto.randomUUID?.() ?? [...globalThis.crypto.getRandomValues(new Uint32Array(4))].join('-');
const tokyo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const today = (now = Date.now()) => tokyo.format(now);
export const addDays = (date, count) => new Date(Date.parse(date) + count * 86400000).toISOString().slice(0, 10);
export const daysUntil = (date, from = today()) => Math.round((Date.parse(date) - Date.parse(from)) / 86400000);
export const pct = (score, max) => Math.round(1000 * score / max) / 10;
export const ordered = rows => [...rows].reverse().sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
export const defaultState = () => ({
  version: 3, practiceTemplates: [], settings: { theme: 'system', mode: 'common', budget: 120, targets: {}, subjects: structuredClone(SUBJECTS) },
  practices: [], books: [], reviews: [], knowledgeCards: [], plans: [], sessions: [], keys: [], timer: null,
  universities: [{ id: 'kyushu', name: '九州大学', department: '理学部 物理学科', method: '', date: '', target: null, weights: [], secondary: [] }],
});
export const latest = (state, subject, mode = 'common', predicate = () => true) =>
  ordered(state.practices).find(row => row.subject === subject && row.mode === mode && predicate(row));
export const targetFor = (state, subject, mode = 'common') => state.settings.targets[mode + ':' + subject];
export const activeReviews = (state, date = today()) =>
  state.reviews.filter(row => row.due && (row.mode !== 'common' || row.carry || date <= EXAM_LAST))
    .sort((a, b) => a.due.localeCompare(b.due));
export const dueReviews = (state, date = today()) => activeReviews(state, date).filter(r => r.due <= date);
export function markReview(row, result, date = today()) {
  const intervals = [1, 3, 7, 14];
  const step = result === '×' ? 0 : result === '△' ? Math.max(0, row.step - 1) :
    row.history.at(-1)?.result === '○' ? Math.min(4, row.step + 1) : row.step;
  return { ...row, step, due: step === 4 ? '' : addDays(date, intervals[step]), history: [...row.history, { date, result }] };
}
export function expandNumbers(raw) {
  const result = new Set();
  for (const part of raw.normalize('NFKC').split(/[\s,、]+/).filter(Boolean)) {
    const range = /^(\d+)\s*[-–〜~]\s*(\d+)$/.exec(part);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || end - start > 499) throw Error('連番は昇順で500問以内にしてください。');
      for (let n = start; n <= end; n++) result.add(String(n));
    } else {
      if (part.length > 80) throw Error('問題番号は80文字以内にしてください。');
      result.add(part);
    }
    if (result.size > 500) throw Error('一括登録は500問までです。');
  }
  return [...result];
}
export const hasComparableScore = row => Number.isFinite(row.score) && !row.paper?.unverified;
export function conversion(state, university) {
  function section(weights, mode) {
    const entries = weights.map(({ subject, points, rawMax }) => {
      const row = latest(state, subject, mode, r => hasComparableScore(r) && (mode !== 'secondary' || (r.university === university.name &&
        (!university.department || r.department === university.department) && (!university.method || r.method === university.method))));
      return { subject, points, available: Boolean(row && row.max === rawMax), value: row?.max === rawMax ? row.score / rawMax * points : null, estimated: Boolean(row?.estimated) };
    });
    const max = entries.reduce((sum, row) => sum + row.points, 0);
    const subtotal = entries.reduce((sum, row) => sum + (row.value ?? 0), 0);
    return { entries, max, subtotal, complete: entries.length > 0 && entries.every(r => r.available) };
  }
  const common = section(university.weights, 'common');
  const secondary = section(university.secondary, 'secondary');
  const total = common.complete && secondary.complete ? common.subtotal + secondary.subtotal : null;
  return { common, secondary, total, gap: total !== null && university.target !== null ? university.target - total : null };
}
export function unitStats(state, rows = state.practices) {
  const units = new Map();
  const add = (subject, unit, score, max, kind, attempt) => {
    if (!unit) return;
    const key = JSON.stringify([subject, unit, kind, attempt]);
    const row = units.get(key) ?? { subject, unit, kind, attempt, count: 0, score: 0, max: 0 };
    row.count++; row.score += score; row.max += max;
    units.set(key, row);
  };
  for (const row of rows) {
    if (row.paper) continue;
    if (row.details?.length) for (const item of row.details) add(row.subject, item.unit || row.unit, item.score, item.max, '演習', row.attempt);
    else add(row.subject, row.unit, row.score, row.max, '演習', row.attempt);
  }
  const reviews = new Map();
  for (const review of state.reviews) {
    if (review.bookId && review.history.length) {
      const key = JSON.stringify([review.bookId,review.sectionId??'',review.number]);
      if (!reviews.has(key)) reviews.set(key, review);
    }
  }
  const subjects=new Map(state.books.map(book=>[book.id,book]));
  for (const row of reviews.values()) {
    const book=subjects.get(row.bookId);
    if (book) add(book.subject,row.unit||book.unit,Number(row.history.at(-1).result==='○'),1,'教材');
  }
  return [...units.values()].sort((a, b) => a.score / a.max - b.score / b.max);
}
export const proposals = (state, date = today()) => proposalsForDay(state,date);
export const timerElapsed = (timer, now = Date.now(), cap = true) => {
  const elapsed = timer.elapsed + (timer.started === null ? 0 : Math.max(0, now - timer.started));
  return cap && timer.limit ? Math.min(timer.limit, elapsed) : elapsed;
};
export const timerSeconds = (timer, now = Date.now()) => timer.limit ?
  Math.ceil(Math.max(0, timer.limit - timerElapsed(timer, now)) / 1000) : Math.floor(timerElapsed(timer, now) / 1000);
const token = value => String(value).normalize('NFKC').trim();
function matches(answer, pattern, q) {
  if (answer.length !== pattern.length || answer.some(x => !token(x))) return false;
  const normal = values => (q.type === 'numeric' ? values.map(x => Number(token(x))) : values.map(token));
  const left = normal(answer);
  const right = normal(pattern);
  if (q.type === 'numeric' && answer.some(x => !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token(x)) || !Number.isFinite(Number(token(x))))) return false;
  if (q.ordered === false) { left.sort(); right.sort(); }
  return left.every((x, index) => x === right[index]);
}
export function grade(key, answers, selected = {}) {
  validateKey(key);
  const active = key.questions.filter(q => {
    if (!q.group) return true;
    if (!key.questions.some(item => item.group === q.group && item.option === selected[q.group])) throw Error(`選択問題「${q.group}」を選んでください。`);
    return selected[q.group] === q.option;
  });
  const details = active.map(q => {
    const raw = Object.hasOwn(answers, q.number) ? answers[q.number] : '';
    const answer = raw.normalize('NFKC').split(/[,、]/).map(token);
    const score = Math.max(0, ...q.patterns.filter(p => matches(answer, p.values, q)).map(p => p.points));
    return { number: q.number, unit: q.unit, score, max: q.max };
  });
  return { score: details.reduce((s, q) => s + q.score, 0), max: details.reduce((s, q) => s + q.max, 0), details };
}

const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const arr = (x, test, max = 10000) => Array.isArray(x) && x.length <= max && x.every(test);
const str = (x, max = 2000) => typeof x === 'string' && x.length <= max;
const name = x => str(x, 200) && Boolean(x.trim());
const num = (x, lo = 0, hi = 1000000) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const int = (x, lo, hi) => Number.isInteger(x) && num(x, lo, hi);
const date = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) && addDays(x, 0) === x;
const mode = x => ['common', 'secondary', 'shared'].includes(x);
const unique = (rows, key) => new Set(rows.map(key)).size === rows.length;
const score = row => object(row) && num(row.max, 0.01) && num(row.score, 0, row.max);
const weights = rows => arr(rows, w => object(w) && name(w.subject) && num(w.rawMax, 0.01) && num(w.points, 0.01), 100) && unique(rows, w => w.subject);
const rows = (value, check) => arr(value, row => object(row) && name(row.id) && check(row)) && unique(value, row => row.id);
const sectionId = x => typeof x==='string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(x);
const sectionPages = value => object(value) && int(value.from,1,99999) && int(value.to,value.from,99999);
const timestamp = x => num(x, 0, 8640000000000000);
const question = q => object(q) && name(q.number) && str(q.unit, 200) && num(q.max, 0.01) &&
  ['single', 'multiple', 'numeric'].includes(q.type) && typeof q.ordered === 'boolean' &&
  ((q.group === undefined && q.option === undefined) || (name(q.group) && name(q.option))) &&
  arr(q.patterns, p => object(p) && num(p.points, 0, q.max) && arr(p.values, v => name(v) &&
    !/[,、]/.test(token(v)) && (q.type !== 'numeric' || (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token(v)) && Number.isFinite(Number(token(v))))), 30) &&
    p.values.length > 0 && (q.type !== 'single' || p.values.length === 1), 100) && q.patterns.length > 0;
export function validateKey(key) {
  if (!object(key) || !name(key.id) || !name(key.title) || !name(key.subject) || typeof key.demo !== 'boolean' ||
      !int(key.year, 1900, 2200) || !TYPES.includes(key.type) ||
      !arr(key.questions, question, 500) || !key.questions.length || !unique(key.questions, q => q.number)) {
    throw Error('正答データの形式が正しくありません。テンプレートを確認してください。');
  }
  const groups = new Map();
  for (const q of key.questions.filter(q => q.group)) {
    const options = groups.get(q.group) ?? new Map();
    options.set(q.option, (options.get(q.option) ?? 0) + q.max);
    groups.set(q.group, options);
  }
  if ([...groups.values()].some(options => options.size < 2 || Math.max(...options.values()) - Math.min(...options.values()) > 1e-8)) {
    throw Error('選択問題の各選択肢には同じ合計配点を設定してください。');
  }
  return key;
}
function paperScore(row) {
  const result = paperResult(validatePaper(row.paper));
  return row.max === result.max && row.score === result.score;
}
function planMetadata(value) {
  return object(value) && ['practice','short','review','reinforce'].includes(value.kind) &&
    (value.subject===undefined || name(value.subject)) &&
    (value.bookId===undefined || name(value.bookId)) && (value.sectionId===undefined || name(value.sectionId)) && (value.unit===undefined || name(value.unit)) &&
    (value.problem===undefined || (name(value.problem) && value.problem.length<=80 && value.kind==='short' && name(value.bookId))) &&
    (value.examMinutes===undefined || (int(value.examMinutes,1,600) && value.run?.attempt==='first')) &&
    (value.reviewIds===undefined || arr(value.reviewIds, name, 5) && unique(value.reviewIds, x=>x)) &&
    (value.run===undefined || object(value.run) && name(value.run.templateId) && int(value.run.round,1,999) &&
      ['first','redo'].includes(value.run.attempt));
}
export function validateState(data) {
  const check = (condition, label) => { if (!condition) throw Error(label + 'の形式が正しくありません。'); };
  check(object(data) && [1, 2, 3].includes(data.version), 'バックアップのバージョン');
  if (data.version === 1) data = { ...data, version:2, practiceTemplates:[] };
  if (data.version === 2) {
    check(arr(data.practices, object), '演習記録');
    data = {
      ...data, version:3,
      practices: data.practices.map(row => row.paper ? { ...row, paper:migratePaper(row.paper) } : row),
    };
  }
  check(validTemplates(data.practiceTemplates), '演習テンプレート');
  const s = data.settings;
  check(object(s) && ['system', 'light', 'dark'].includes(s.theme) && ['common', 'secondary'].includes(s.mode) &&
    int(s.budget, 0, 720) && object(s.targets) && Object.entries(s.targets).every(([k, v]) => /^(common|secondary):.+/.test(k) && num(v, 0, 100)) &&
    arr(s.subjects, row => object(row) && name(row.name) && num(row.max, 1) && int(row.minutes, 1, 600), 100) &&
    s.subjects.length && unique(s.subjects, row => row.name), '設定');
  if (s.strategy!==undefined) validateStrategy(s.strategy);
  check(s.focusLimit===undefined || (object(s.focusLimit)&&date(s.focusLimit.date)&&int(s.focusLimit.minutes,0,720)), '今日の学習時間');
  check(s.focusAuto===undefined || typeof s.focusAuto==='boolean', '当日の自動計画設定');
  check(data.focusForecast===undefined || (object(data.focusForecast) && date(data.focusForecast.date) &&
    typeof data.focusForecast.basis==='string' && /^[0-9a-f]{16}$/.test(data.focusForecast.basis)), '事前の学習計画');
  check(data.focusDay===undefined || date(data.focusDay), '当日の計画生成日');
  check(s.weeklyMinutes===undefined || (arr(s.weeklyMinutes,n=>int(n,0,720),7) && s.weeklyMinutes.length===7), '曜日別の学習時間');
  check(s.stages===undefined || (arr(s.stages,r=>object(r) && date(r.start) && Object.hasOwn(FOCUS,r.focus),4) &&
    s.stages.length===4 && s.stages.every((r,i)=>i===0 || s.stages[i-1].start<r.start)), '学習段階の日程');
  check(s.reservedRuns===undefined || (arr(s.reservedRuns,r=>str(r,84)&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}:[1-9]\d{0,2}$/.test(r),25000) &&
    unique(s.reservedRuns,r=>r)), '本番直前用の試験回');
  check(rows(data.practices, r => date(r.date) && timestamp(r.created) && mode(r.mode) && r.mode !== 'shared' &&
    (r.aid===undefined || ['solo','help'].includes(r.aid)) && (r.answerKeyId===undefined || name(r.answerKeyId)) &&
    TYPES.includes(r.type) && name(r.subject) && name(r.title) && (r.paper === undefined ? score(r) : paperScore(r)) && ['first', 'redo'].includes(r.attempt) && (r.planId===undefined || name(r.planId)) &&
    ['year', 'unit', 'cause', 'note', 'wrong', 'university', 'department', 'method', 'ability', 'stage', 'essay'].every(k => str(r[k])) &&
    typeof r.estimated === 'boolean' && typeof r.shortage === 'boolean' && num(r.minutes, 0, 1440) &&
    arr(r.details, d => score(d) && name(d.number) && str(d.unit, 200), 500) && unique(r.details, d => d.number)), '演習記録');
  check(rows(data.books, r => (r.preferred===undefined || typeof r.preferred==='boolean') && name(r.title) && name(r.subject) && str(r.edition) && str(r.unit, 200) && str(r.pages) &&
    str(r.linked, 200) && (r.outline === undefined || validOutline(r.outline)) && arr(r.numbers, x => str(x, 80) && Boolean(x), 5000) && unique(r.numbers, x => x)), '教材');
  check(unique(data.books.filter(r => r.outline), r => r.outline.id), '参考書ID');
  const bookIds=new Set(data.books.map(book=>book.id));
  check(data.sectionProgress===undefined || (rows(data.sectionProgress, r=>bookIds.has(r.bookId) &&
    sectionId(r.sectionId) && date(r.date) && typeof r.result==='string' && Object.hasOwn(SECTION_RESULTS,r.result) &&
    [r.bookTitle,r.subject,r.chapterTitle,r.sectionTitle].every(name) && str(r.unit,200) &&
    (r.pages===undefined || sectionPages(r.pages)) && (r.note===undefined || str(r.note)) &&
    (r.planId===undefined || name(r.planId))) &&
    unique(data.sectionProgress.filter(r=>r.planId),r=>r.planId)), '参考書の節の学習記録');
  check(rows(data.reviews, r => name(r.title) && name(r.subject) && str(r.unit, 200) && name(r.number) &&
    str(r.bookId, 200) && (r.sectionId===undefined || (r.bookId && sectionId(r.sectionId))) && str(r.practiceId, 200) && (r.paperKey === undefined || (str(r.paperKey, 10) && /^\d+:\d+$/.test(r.paperKey))) && mode(r.mode) && typeof r.carry === 'boolean' &&
    int(r.step, 0, 4) && (r.due === '' || date(r.due)) && arr(r.history, h => object(h) && date(h.date) && ['×', '△', '○'].includes(h.result) && (h.planId===undefined || name(h.planId)))), '復習');
  check(unique(data.reviews.filter(r=>r.sectionId),r=>JSON.stringify([r.bookId,r.sectionId,r.number])), '節の問題番号');
  const practiceIds = new Set(data.practices.map(row => row.id));
  const bookNumbers = new Map(data.books.map(book => [book.id, new Set(book.numbers)]));
  check(data.reviews.every(r => (!r.bookId || (r.sectionId ? bookIds.has(r.bookId) : bookNumbers.get(r.bookId)?.has(r.number))) &&
    (!r.practiceId || practiceIds.has(r.practiceId))), '復習の参照');
  check(data.knowledgeCards===undefined || rows(data.knowledgeCards, r => name(r.subject) && name(r.front) && name(r.back) && (r.definition===undefined || str(r.definition,2000)) && (r.formula===undefined || str(r.formula,2000)) && str(r.tags,500) && str(r.source,1000) && date(r.created) && int(r.step,0,7) && int(r.interval,1,365) && (r.due==='' || date(r.due)) && arr(r.history, h => object(h) && date(h.date) && ['again','hard','good','easy'].includes(h.rating),500)), '暗記カード');
  check(rows(data.plans, r => date(r.date) && name(r.title) && int(r.minutes, 0, 720) && str(r.reason) && typeof r.done === 'boolean' &&
    (r.startedAt===undefined || timestamp(r.startedAt)) && (r.deferredOn===undefined || date(r.deferredOn)) &&
    (r.completedOn===undefined || date(r.completedOn)) && (r.completedNote===undefined || str(r.completedNote,300)) && (r.locked===undefined || typeof r.locked==='boolean') && (r.auto===undefined || planMetadata(r.auto))), '学習計画');
  check(rows(data.sessions, r => (r.activity===undefined || ACTIVITIES.some(([key])=>key===r.activity)) && date(r.date) && name(r.subject) && num(r.minutes, 0.01, 1440) && (r.planId===undefined || name(r.planId))), '学習時間');
  check(rows(data.universities, r => name(r.name) && str(r.department) && str(r.method) && (r.date === '' || date(r.date)) &&
    (r.target === null || num(r.target)) && weights(r.weights) && weights(r.secondary)), '志望校');
  check(rows(data.keys, () => true), '正答データ');
  data.keys.forEach(validateKey);
  check(data.timer === null || (object(data.timer) && name(data.timer.subject) && num(data.timer.limit, 0, 36000000) &&
    num(data.timer.elapsed, 0, 8640000000000000) && (data.timer.started === null || timestamp(data.timer.started)) && date(data.timer.date) && (data.timer.planId===undefined || name(data.timer.planId))), 'タイマー');
  return data;
}
export const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export function csv(practices) {
  const cell = x => {
    const value = String(x ?? '');
    return '"' + (/^\s*[=+\-@]|^[\t\r\n]/.test(value) && typeof x === 'string' ? "'" : '') + value.replaceAll('"', '""') + '"';
  };
  return '\uFEFF' + [
    ['演習日', 'モード', '科目', '教材・試験名', '区分', '年度', '試行', '得点', '満点', '推定', '単元', '解答分', '失点原因', 'メモ'],
    ...ordered(practices).map(r => [r.date, r.mode === 'common' ? '共通テスト' : '二次試験', r.subject, r.title, r.type, r.year,
      r.attempt === 'first' ? '初見' : '解き直し', r.score, r.max, r.paper?.unverified ? '配点未確認' : r.estimated ? '推定' : '', r.unit, r.minutes, r.cause, r.note]),
  ].map(row => row.map(cell).join(',')).join('\r\n');
}
