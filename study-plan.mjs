import { addDays, daysUntil, today, ordered, EXAM_FIRST, activeReviews, targetFor, pct, unitStats, hasComparableScore } from './core.mjs';
import { paperUnitStats, paperError, referenceSuggestions } from './paper.mjs';

export const WEEKDAYS = ['月','火','水','木','金','土','日'];
export const FOCUS = {
  survey:'現状把握', repair:'弱点補強', mock:'実戦演習', taper:'最終調整',
};
export const CURRICULUM = { new:'新課程', old:'旧課程', unknown:'課程未確認' };
export const runKey = (templateId, round) => `${templateId}:${round}`;
export const weekday = date => (new Date(date).getUTCDay() + 6) % 7;
export const dayLimit = (settings, date) => settings.focusLimit?.date===date ? settings.focusLimit.minutes :
  settings.weeklyMinutes?.[weekday(date)] ?? settings.budget;
export const examDate = state => state.settings.mode === 'common' ? EXAM_FIRST : state.universities[0]?.date || '';
export function studyStages(state) {
  if (state.settings.stages) return state.settings.stages;
  const exam = examDate(state) || EXAM_FIRST;
  return [
    { start:addDays(exam,-365), focus:'survey' },
    { start:addDays(exam,-28), focus:'repair' },
    { start:addDays(exam,-17), focus:'mock' },
    { start:addDays(exam,-7), focus:'taper' },
  ];
}

const total = rows => rows.reduce((sum,row)=>sum+row.minutes,0);
export function startedIds(state) {
  const ids=new Set(state.plans.filter(p=>p.startedAt!==undefined).map(p=>p.id));
  for (const row of [...state.sessions,...state.practices,state.timer]) if (row?.planId) ids.add(row.planId);
  for (const row of state.reviews) for (const mark of row.history) if (mark.planId) ids.add(mark.planId);
  return ids;
}
export function timeBudget(state, plans, date, carry=true) {
  const sessions = state.sessions.filter(row=>row.date===date);
  const credited = new Map();
  for (const session of sessions) {
    if (session.planId) credited.set(session.planId,(credited.get(session.planId) ?? 0) + session.minutes);
  }
  const actual = total(sessions);
  const reserved = plans.filter(row=>row.date===date).reduce((sum,row)=>{
    const minutes = credited.get(row.id);
    return sum + (row.done && minutes !== undefined ? 0 : Math.max(0,row.minutes-(minutes ?? 0)));
  },0);
  let carried=0;
  if (carry && plans.length) {
    const active=startedIds(state);
    for (const p of plans) if (p.date<date && !p.done && active.has(p.id)) {
      carried+=Math.max(0,p.minutes-total(state.sessions.filter(s=>s.planId===p.id && s.date<=date)));
    }
  }
  const limit = dayLimit(state.settings,date);
  return {limit, actual, reserved:reserved+carried, available:Math.max(0,Math.floor(limit-actual-reserved-carried+1e-8))};
}

function evidence(state, date) {
  const { mode } = state.settings;
  const rows = ordered(state.practices.filter(r=>r.mode===mode && r.date<=date));
  const recent = rows.filter(r=>r.attempt==='first' && r.paper?.curriculum!=='old' && daysUntil(date,r.date)<=45);
  const paper = paperUnitStats(recent);
  const units = unitStats(state,recent).filter(r=>r.kind==='演習');
  const weights = new Map(((mode==='common' ? state.universities[0]?.weights : state.universities[0]?.secondary) ?? [])
    .map(row=>[row.subject,row.points]));
  const weightMax = Math.max(1,...weights.values());
  const subjects = new Set([...state.settings.subjects.map(s=>s.name),...rows.map(r=>r.subject),
    ...state.practiceTemplates.filter(r=>r.mode===mode).map(r=>r.subject)]);
  const reviews = activeReviews(state,date).filter(r=>r.history.at(-1)?.result!=='○' &&
    (r.mode===mode || r.mode==='shared' || (mode==='secondary' && r.carry)));
  const mitigated = new Set();
  const progress = new Map();
  for (const r of state.reviews) {
    if (!r.unit || (r.mode!==mode && r.mode!=='shared' && !(mode==='secondary' && r.carry))) continue;
    const key=JSON.stringify([r.subject,r.unit]);
    const history=r.history.filter(h=>h.date<=date);
    const last=history.at(-1);
    if (!last) continue;
    const status=progress.get(key)??{resolved:true,count:0};
    status.resolved &&= last.result==='○';
    status.count += Number(history.some(h=>h.result==='×'||h.result==='△'));
    progress.set(key,status);
  }
  for (const [key,value] of progress) if (value.resolved && value.count) mitigated.add(key);
  const stillWeak = r=>!mitigated.has(JSON.stringify([r.subject,r.unit]));
  return [...subjects].map((subject,index)=>{
    const first = recent.filter(r=>r.subject===subject && hasComparableScore(r)).slice(0,3);
    const last = rows.find(r=>r.subject===subject)?.date;
    const target = targetFor(state,subject,mode);
    const average = first.length ? first.reduce((s,r)=>s+pct(r.score,r.max),0)/first.length : null;
    const gap = first.length>=3 && target!=null ? Math.max(0,target-average) : 0;
    const maintain = first.length>=3 && average>=(target ?? 80);
    const enoughExercises = recent.filter(r=>r.subject===subject).length>=2;
    const weak = enoughExercises && paper.filter(r=>r.subject===subject && r.count>=5 && r.rate>=.2 && stillWeak(r))
      .sort((a,b)=>b.rate-a.rate)[0];
    const legacy = enoughExercises && units.find(r=>r.subject===subject && r.count>=5 && r.score/r.max<=.8 && stillWeak(r));
    const stale = last ? Math.min(21,Math.max(0,daysUntil(date,last))) : 21;
    const pending = reviews.filter(r=>r.subject===subject);
    return {subject,index,first:first.length,last,gap,maintain,weak,legacy,stale,pending,
      weight:weights.get(subject) ?? 0, relativeWeight:(weights.get(subject) ?? 0)/weightMax,
      minutes:state.settings.subjects.find(s=>s.name===subject)?.minutes ?? null};
  });
}

const normalized = s => s?.normalize('NFKC').trim().toLowerCase();
function bookFor(state, item, practices) {
  const unit = item.weak?.unit || item.legacy?.unit;
  const related = item.pending.filter(r=>!unit || normalized(r.unit)===normalized(unit));
  for (const review of related) {
    const paper = practices.get(review.practiceId)?.paper;
    const refs = paper && paperError(paper,review.paperKey)?.references;
    const found = refs && referenceSuggestions(state,refs).find(r=>r.book);
    if (found?.book) return found;
  }
  const key = normalized(unit || related.find(r=>r.unit)?.unit);
  if (!key) return null;
  for (const book of state.books.filter(b=>b.subject===item.subject)) {
    for (const chapter of book.outline?.chapters ?? []) {
      const section = chapter.sections.find(s=>[s.unit,s.title].some(x=>normalized(x)===key));
      if (section) return {book,chapter,section};
    }
    if (normalized(book.unit)===key) return {book};
  }
  return null;
}

function explain(item) {
  return [
    item.first<3 && `初見の得点記録 ${item.first} 件。現状把握を優先`,
    item.gap>0 && `直近の初見3件の平均で目標まで ${Math.round(item.gap)} ポイント`,
    item.maintain && '初見3件の得点水準を維持',
    item.weight>0 && `第1志望の換算配点 ${item.weight} 点`,
    item.stale>=7 && item.last && `最終演習 ${item.last}`,
  ].filter(Boolean).join('・') || '科目を偏らせずに演習';
}

function buildPlan(state, start, count, kept, revising=false) {
  const mode = state.settings.mode;
  const exam = examDate(state);
  const stages = studyStages(state);
  const subjects = evidence(state,start);
  const practices = new Map(state.practices.map(row=>[row.id,row]));
  const taken = new Map();
  const rememberRun = (run, date)=>{
    const key = runKey(run.templateId,run.round);
    if (!taken.has(key) || date>taken.get(key)) taken.set(key,date);
  };
  for (const row of state.practices) if (row.paper) rememberRun(row.paper,row.date);
  const scheduled = new Set();
  const reviewed = new Map();
  for (const p of kept) {
    if (p.auto?.run) {
      if (p.done) rememberRun(p.auto.run,p.date);
      else scheduled.add(runKey(p.auto.run.templateId,p.auto.run.round));
    }
    if (!p.done || p.date>=start) for (const key of p.auto?.reviewIds ?? []) {
      if (!reviewed.has(key) || p.date>reviewed.get(key)) reviewed.set(key,p.date);
    }
  }
  const reserved = new Set(state.settings.reservedRuns ?? []);
  const planned = new Map();
  const reinforced = new Set(kept.filter(p=>!p.done && p.date>=start && p.auto?.unit).map(p=>JSON.stringify([p.auto.subject,p.auto.unit])));
  const maintained = new Set();
  const typeOrder = ['共通テスト過去問','共通テスト追試験','大学別過去問','予想問題集','模擬試験'];
  const runs = state.practiceTemplates.filter(t=>t.mode===mode &&
    typeOrder.includes(t.type))
    .flatMap(t=>t.runs.map(run=>({t,run,key:runKey(t.id,run.round),unverified:(run.source??t.source)?.status==='unverified'})))
    .sort((a,b)=>Number(b.t.curriculum==='new')-Number(a.t.curriculum==='new') ||
      Number(a.t.curriculum==='old')-Number(b.t.curriculum==='old') ||
      typeOrder.indexOf(a.t.type)-typeOrder.indexOf(b.t.type) || Number(a.unverified)-Number(b.unverified) || b.t.year-a.t.year ||
      a.t.id.localeCompare(b.t.id) || a.run.round-b.run.round);
  const references = new Map(subjects.map(item=>[item.subject,bookFor(state,item,practices)]));
  const queue = activeReviews(state,start).filter(row=>row.mode===mode || row.mode==='shared' || (mode==='secondary' && row.carry));
  return Array.from({length:count},(_,index)=>{
    const date = addDays(start,index);
    const focus = stages.findLast(stage=>stage.start<=date)?.focus ?? 'survey';
    const days = exam ? daysUntil(exam,date) : null;
    const budget = timeBudget(state,kept,date,index===0);
    const day = {date, focus, days, ...budget, rows:[]};
    let remaining = budget.available;
    const existing=state.plans.filter(p=>p.date===date);
    if ((days!==null && days<=0) || (!revising && existing.length && existing.every(p=>p.done))) return day;
    const existingTitles = new Set(kept.filter(row=>row.date===date).map(row=>row.title));
    const add = (title, reason, minutes, auto)=>{
      if (minutes<5 || minutes>remaining || existingTitles.has(title)) return false;
      day.rows.push({date,title,reason,minutes,auto});
      existingTitles.add(title);
      remaining -= minutes;
      return true;
    };

    const due = queue.filter(r=>r.due<=date && (!reviewed.has(r.id) || reviewed.get(r.id)<r.due))
      .slice(0,Math.min(5,Math.floor(remaining/5)));
    if (due.length && add('期限が来た問題を復習',`期限を迎えた ${due.length} 問（1問の目安5分）`,due.length*5,
      {kind:'review',reviewIds:due.map(r=>r.id)})) due.forEach(r=>reviewed.set(r.id,date));

    const near = days!==null && days<=7;
    const fit = item => item.minutes!==null && item.minutes+Math.max(5,Math.ceil(item.minutes*.2))<=remaining;
    const canUse = r => !scheduled.has(r.key) && (!reserved.has(r.key) || near) &&
      (!taken.has(r.key) || daysUntil(date,taken.get(r.key))>=3);
    const rank = item => Math.min(16,item.gap*.4) + item.relativeWeight*6 + item.stale*.6 +
      Math.max(Math.min(7,item.pending.length*2),item.weak ? 5+Math.min(4,item.weak.loss/5) : item.legacy ? 5 : 0) +
      (item.first<3 ? (focus==='survey'?12:5) : 0) - (planned.get(item.subject) ?? 0)*14;
    const ranked = [...subjects].sort((a,b)=>rank(b)-rank(a) || a.index-b.index);
    const unitFor = item=>item.weak?.unit || item.legacy?.unit || item.pending.find(r=>r.unit)?.unit;
    const unitKey = item=>JSON.stringify([item.subject,unitFor(item)]);
    const weak = ranked.find(item=>unitFor(item) && !reinforced.has(unitKey(item)));
    const reinforce = item=>{
      if (!item || remaining<10) return false;
      const unit = unitFor(item);
      const ref = references.get(item.subject);
      const pages = ref?.section?.pages ?? ref?.chapter?.pages;
      const material = ref ? [ref.book.title,ref.chapter?.title,ref.section?.title,
        pages ? `p. ${pages.from}–${pages.to}` : ref.book.pages || 'ページ未確認'].filter(Boolean).join('｜') : '関連参考書は未確認';
      const reason = item.weak ? `初見の誤答率 ${pct(item.weak.confirmedErrors,item.weak.count)}%（${item.weak.count}問）${item.weak.lossCount ? `・確認できた失点 ${item.weak.loss} 点` : ''}` :
        item.legacy ? `初見の単元別記録 ${item.legacy.count} 件を見直す` : '未克服問題から関連単元を復習';
      if (!add(`${item.subject}｜${unit}の補強`.slice(0,200),`${reason}。 ${material}`,Math.min(focus==='repair'?30:20,remaining),
        {kind:'reinforce',subject:item.subject,unit,...(ref?.book.outline && {bookId:ref.book.id,...(ref.section && {sectionId:ref.section.id})})})) return false;
      reinforced.add(unitKey(item));
      planned.set(item.subject,(planned.get(item.subject) ?? 0)+1);
      return true;
    };

    if (focus==='repair' && remaining>=35 && !near) reinforce(weak);
    const full = days===1 ? [] : ranked.filter(fit);
    let selected, subject;
    if (full.length) {
      for (const pass of [runs.filter(r=>near && reserved.has(r.key) && !taken.has(r.key)),
        runs.filter(r=>!taken.has(r.key)),runs.filter(r=>taken.has(r.key))]) {
        subject = full.find(item=>pass.some(r=>r.t.subject===item.subject && canUse(r)));
        if (subject) {
          selected = pass.find(r=>r.t.subject===subject.subject && canUse(r));
          break;
        }
      }
    }
    if (selected) {
      const {t,run,key,unverified} = selected;
      const attempt = taken.has(key)?'redo':'first';
      const marking = Math.max(5,Math.ceil(subject.minutes*.2));
      const reason = [`演習 ${subject.minutes} 分＋自己採点 ${marking} 分`,explain(subject),
        unverified && '出典・配点未確認', reserved.has(key) && '本番直前用に確保した回', days!==null && days<=14 && `本番まで ${days} 日`].filter(Boolean).join('。');
      if (add(`${t.title}｜${t.year}年度・${t.type==='共通テスト過去問'?'共通テスト過去問（本試験）':t.type}・第${run.round}回 · ${CURRICULUM[t.curriculum ?? 'unknown']} · ${attempt==='first'?'初見':'解き直し'}`,
        reason,subject.minutes+marking,{kind:'practice',subject:t.subject,run:{templateId:t.id,round:run.round,attempt}})) {
        scheduled.add(key);
        planned.set(t.subject,(planned.get(t.subject) ?? 0)+1);
      }
    } else {
      const item = ranked[0];
      const minutes = Math.min(remaining,focus==='taper'||days===1?20:30);
      if (item && minutes>=5) {
        const marking = Math.min(5,Math.floor(minutes/3));
        const brief = days===1 ? '手元の教材で最終確認' : item.first<3 ? '手元の問題で現状把握' : item.maintain ? '手元の問題で得点維持' : '手元の問題で短時間演習';
        if (add(`${item.subject}｜${brief}`,`演習・確認 ${minutes-marking} 分＋採点・見直し ${marking} 分。 ${explain(item)}。使う教材・試験回は未指定`,
          minutes,{kind:'short',subject:item.subject})) planned.set(item.subject,(planned.get(item.subject) ?? 0)+1);
      }
    }
    if (day.rows.length<3 && !day.rows.some(row=>row.auto.kind==='reinforce')) reinforce(weak);
    const maintenance = ranked.find(item=>item.maintain && !maintained.has(item.subject) &&
      !day.rows.some(row=>row.auto.subject===item.subject) &&
      !kept.some(row=>row.date>=start && row.date<=addDays(start,count-1) && row.title===item.subject+'｜得点維持'));
    if (day.rows.length<3 && maintenance && remaining>=10 &&
      add(maintenance.subject+'｜得点維持','初見3件の得点水準を維持するため、手元の教材で解法と自己採点を確認',Math.min(15,remaining),
        {kind:'short',subject:maintenance.subject})) maintained.add(maintenance.subject);
    return day;
  });
}

export function studyPlan(state, start = today()) {
  const end = addDays(start,7);
  const started = startedIds(state);
  const replaced = state.plans.filter(row=>row.auto && !row.done && !row.locked && row.deferredOn!==start && !started.has(row.id) && row.date>=start && row.date<=end);
  const ids = new Set(replaced.map(row=>row.id));
  const kept = state.plans.filter(row=>!ids.has(row.id));
  const days = buildPlan(state,start,8,kept);
  return { kept, replaced, days };
}

export function proposalsForDay(state, date, revising=false) {
  return buildPlan(state,date,1,state.plans,revising)[0].rows;
}
