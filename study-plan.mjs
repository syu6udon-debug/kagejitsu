import { addDays, daysUntil, today, EXAM_FIRST, activeReviews, pct, timerElapsed } from './core.mjs';
import { referenceSuggestions } from './paper.mjs';
import { subjectEvidence, priority, currentReviews } from './adaptive.mjs';
import { durationModel } from './timing.mjs';
import { bookTarget, shortMaterials } from './study-material.mjs';
import { sectionDateProgress, sectionKey } from './section-progress.mjs';
import { strategyForDate, PREDICTION_BOOK } from './strategy.mjs';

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
export function adjustablePlan(plan, started) {
  return Boolean(plan.auto && !plan.done && !plan.locked && !started.has(plan.id));
}
export function expiredPlan(plan, date, started) {
  return plan.date<date && adjustablePlan(plan,started);
}
export function timeBudget(state, plans, date, carry=true) {
  const sessions = state.sessions.filter(row=>row.date===date);
  if (carry && state.timer && date===today()) {
    const minutes=timerElapsed(state.timer)/60000;
    if (minutes>0) sessions.push({minutes,planId:state.timer.planId});
  }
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
      carried+=Math.max(0,p.minutes-(credited.get(p.id)??0)-total(state.sessions.filter(s=>s.planId===p.id && s.date<date)));
    }
  }
  const limit = dayLimit(state.settings,date);
  return {limit, actual, reserved:reserved+carried, available:Math.max(0,Math.floor(limit-actual-reserved-carried+1e-8))};
}

const pastExamTypes=new Set(['共通テスト過去問','共通テスト追試験','大学別過去問']);
const normalized = s => s?.normalize('NFKC').trim().toLowerCase();
function bookFor(state,item) {
  const key=normalized(item.unit);
  if (!key) return null;
  const direct=referenceSuggestions(state,item.refs).filter(r=>r.section && r.book.subject===item.subject);
  const byPreference=(a,b)=>Number(Boolean(b.book.preferred))-Number(Boolean(a.book.preferred));
  if (direct.length) return direct.sort(byPreference)[0];
  const choices=[];
  for (const book of state.books.filter(b=>b.subject===item.subject)) {
    for (const chapter of book.outline?.chapters ?? []) {
      const section=chapter.sections.find(s=>[s.unit,s.title].some(x=>normalized(x)===key));
      if (section) choices.push({book,chapter,section});
    }
    if (normalized(book.unit)===key) choices.push({book});
  }
  return choices.sort((a,b)=>Number(Boolean(b.section))-Number(Boolean(a.section)) || byPreference(a,b))[0];
}

function explain(item) {
  return [
    item.first<3 && `初見の得点記録 ${item.first} 件。現状把握を優先`,
    item.first===3 && item.gap>0 && `直近の初見3件の平均で目標まで ${Math.round(item.gap)} ポイント`,
    item.maintain && '初見3件の得点水準を維持',
    item.weight>0 && `第1志望の換算配点 ${item.weight} 点`,
    item.stale>=7 && item.last && `最終演習 ${item.last}`,
  ].filter(Boolean).join('・') || '科目を偏らせずに演習';
}

function buildPlan(state, start, count, kept, revising=false) {
  const mode = state.settings.mode;
  const exam = examDate(state);
  const stages = studyStages(state);
  const subjects = subjectEvidence(state,start);
  const timing=durationModel(state,start);
  const started=startedIds(state);
  const taken = new Map();
  const rememberRun = (run, date)=>{
    const key = runKey(run.templateId,run.round);
    if (!taken.has(key) || date>taken.get(key)) taken.set(key,date);
  };
  for (const row of state.practices) if (row.paper) rememberRun(row.paper,row.date);
  const scheduled = new Set();
  const reviewed = new Map();
  const activePlans=kept.filter(p=>!expiredPlan(p,start,started));
  const materials=shortMaterials(state,activePlans);
  const sectionCandidates=sectionDateProgress(state,start);
  const queuedSections=new Set(activePlans.filter(p=>!p.done && p.auto?.bookId && p.auto.sectionId)
    .map(p=>sectionKey(p.auto.bookId,p.auto.sectionId)));
  for (const p of activePlans) {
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
  const reinforced = new Set(kept.filter(p=>p.auto?.unit && (p.date>=start || (!p.done && started.has(p.id)))).map(p=>JSON.stringify([p.auto.subject,p.auto.unit])));
  const maintained = new Set();
  const typeOrder = ['共通テスト過去問','共通テスト追試験','大学別過去問','予想問題集','模擬試験'];
  const runs = state.practiceTemplates.filter(t=>t.mode===mode &&
    typeOrder.includes(t.type))
    .flatMap(t=>t.runs.map(run=>({t,run,key:runKey(t.id,run.round),unverified:(run.source??t.source)?.status==='unverified'})))
    .sort((a,b)=>Number(b.t.curriculum==='new')-Number(a.t.curriculum==='new') ||
      Number(a.t.curriculum==='old')-Number(b.t.curriculum==='old') ||
      typeOrder.indexOf(a.t.type)-typeOrder.indexOf(b.t.type) || Number(a.unverified)-Number(b.unverified) || b.t.year-a.t.year ||
      a.t.id.localeCompare(b.t.id) || a.run.round-b.run.round);
  const references = new Map(subjects.map(item=>[item.subject,bookFor(state,item)]));
  const current=new Set(currentReviews(state,start,mode).map(({row})=>row.id));
  const queue = activeReviews(state,start).filter(row=>current.has(row.id));
  return Array.from({length:count},(_,index)=>{
    const date = addDays(start,index);
    const focus = stages.findLast(stage=>stage.start<=date)?.focus ?? 'survey';
    const days = exam ? daysUntil(exam,date) : null;
    const strategy=strategyForDate(state.settings,date);
    const budget = timeBudget(state,kept,date,index===0);
    const day = {date, focus, days, ...budget, rows:[]};
    let remaining = budget.available;
    const existing=state.plans.filter(p=>p.date===date);
    if ((days!==null && days<=0) || (!revising && existing.length && existing.every(p=>p.done))) return day;
    const todayPlans=kept.filter(p=>p.date===date || (index===0 && !p.done && p.date<date && started.has(p.id)));
    const existingTitles = new Set(todayPlans.map(row=>row.title));
    const countSubject=subject=>planned.set(subject,(planned.get(subject)??0)+1);
    for (const p of todayPlans) if (p.auto?.subject) countSubject(p.auto.subject);
    const add = (title, reason, minutes, auto)=>{
      if (minutes<(auto.kind==='review'?1:5) || minutes>remaining || existingTitles.has(title)) return false;
      day.rows.push({date,title:title.slice(0,200),reason:reason.slice(0,2000),minutes,auto});
      existingTitles.add(title);
      remaining -= minutes;
      return true;
    };

    const due=[];
    let reviewMinutes=0;
    for (const r of queue) {
      if (r.due>date || due.length===5) break;
      if (reviewed.has(r.id) && reviewed.get(r.id)>=r.due) continue;
      const minutes=timing.estimate(r.subject,'review',5);
      if (reviewMinutes+minutes>remaining) continue;
      due.push(r);
      reviewMinutes+=minutes;
    }
    if (due.length && add('期限が来た問題を復習',`期限を迎えた ${due.length} 問（合計目安 ${reviewMinutes} 分）`,reviewMinutes,
      {kind:'review',reviewIds:due.map(r=>r.id)}))
      due.forEach(r=>reviewed.set(r.id,date));

    const near = days!==null && days<=7;
    const canUse = r => !scheduled.has(r.key) && (!reserved.has(r.key) || near) &&
      (r.t.type!==PREDICTION_BOOK || !strategy.held(r.t.id,r.run.round,r.t.subject)) &&
      (taken.has(r.key) ? daysUntil(date,taken.get(r.key))>=3 : !strategy.suppresses(r.t.subject));
    const rank=(item,preparing=false)=>priority(item,focus,planned.get(item.subject)??0)+strategy.points(item.subject,preparing);
    const rankSubjects=(preparing=false)=>[...subjects].sort((a,b)=>rank(b,preparing)-rank(a,preparing) || a.index-b.index);
    const ranked=rankSubjects();
    const withStrategy=(subject,reason,preparing=false)=>[reason,strategy.reason(subject,preparing)].filter(Boolean).join('。');
    const unitKey = item=>JSON.stringify([item.subject,item.unit]);
    const shortTask=(item,minutes,brief,reason,material)=>{
      const auto=material??{kind:'short',subject:item.subject};
      const title=material ? item.subject+'｜参考書で'+brief : item.subject+'｜手元の問題で'+brief;
      const target=material ? bookTarget(state,material) : '使う教材・試験回は未指定';
      if (!add(title,withStrategy(item.subject,reason)+'。 '+target,minutes,auto)) return false;
      materials.reserve(material);
      if (material?.sectionId) queuedSections.add(sectionKey(material.bookId,material.sectionId));
      return true;
    };
    const weak = rankSubjects(true).find(item=>item.unit && !reinforced.has(unitKey(item)));
    function sectionReview() {
      if (remaining<10) return false;
      const orderedSections=[...sectionCandidates].sort((a,b)=>strategy.points(b.book.subject,true)-strategy.points(a.book.subject,true));
      const known=orderedSections.find(({book,section})=>!queuedSections.has(sectionKey(book.id,section.id)));
      if (!known) return false;
      const {book,section,last}=known;
      const auto={kind:'reinforce',subject:book.subject,bookId:book.id,sectionId:section.id,
        ...(section.unit && {unit:section.unit})};
      const minutes=timing.estimate(book.subject,'reinforce',focus==='repair'?30:20);
      if (!add(`${book.subject}｜${section.title}を再確認`,
        withStrategy(book.subject,`目次の学習記録 ${last.result}（${last.date}）。 ${bookTarget(state,auto)}`,true),Math.min(minutes,remaining),auto)) return false;
      queuedSections.add(sectionKey(book.id,section.id));
      materials.reserve(auto);
      countSubject(book.subject);
      return true;
    }
    const reinforce = item=>{
      if (!item || remaining<10) return false;
      const unit = item.unit;
      const ref = references.get(item.subject);
      const pages = ref?.section?.pages ?? ref?.chapter?.pages;
      const material = ref ? [ref.book.title,ref.chapter?.title,ref.section?.title??'節未確認',
        pages ? `p. ${pages.from}–${pages.to}` : ref.book.pages || 'ページ未確認',!ref.section?.problems?.length && '問題番号未確認'].filter(Boolean).join('｜') : '関連参考書は未確認';
      const reason = item.weak ? `${item.weak.status}・初見の誤答率 ${pct(item.weak.confirmedErrors,item.weak.count)}%（${item.weak.count}問）${item.weak.lossCount ? `・確認できた失点 ${item.weak.loss} 点` : ''}` :
        '未克服問題の関連単元を確認（傾向の判断は保留）';
      const minutes=timing.estimate(item.subject,'reinforce',focus==='repair'?30:20);
      if (!add(`${item.subject}｜${unit}の補強`.slice(0,200),withStrategy(item.subject,`${reason}。 ${material}`,true),Math.min(minutes,remaining),
        {kind:'reinforce',subject:item.subject,unit,...(ref && {bookId:ref.book.id,...(ref.section && {sectionId:ref.section.id})})})) return false;
      if (ref?.section) queuedSections.add(sectionKey(ref.book.id,ref.section.id));
      reinforced.add(unitKey(item));
      countSubject(item.subject);
      return true;
    };

    if (focus==='repair' && remaining>=35 && !near) {
      if (!reinforce(weak)) sectionReview();
    }
    const fullToday=todayPlans.filter(p=>p.auto?.run);
    const otherPapers=state.practices.filter(r=>r.mode===mode && r.paper && r.date===date &&
      !fullToday.some(p=>p.id===r.planId || (r.paper.templateId===p.auto.run.templateId && r.paper.round===p.auto.run.round)));
    const limit=days===1?0:focus==='taper'?1:focus==='mock'?3:2;
    const usedSubjects=new Set([...fullToday.map(p=>p.auto.subject),...otherPapers.map(r=>r.subject)]);
    const passes=[runs.filter(r=>near && reserved.has(r.key) && !taken.has(r.key)),
      runs.filter(r=>!taken.has(r.key)),runs.filter(r=>taken.has(r.key))];
    function addFull() {
      // Only metadata determines selection. Never inspect unseen sections or units.
      for (const pass of passes) {
        const eligible=pass.filter(canUse);
        const options=ranked.filter(item=>item.minutes!==null && !usedSubjects.has(item.subject)).flatMap(item=>{
          const candidates=eligible.filter(r=>r.t.subject===item.subject);
          const past=strategy.preparation.has(item.subject) && candidates.find(r=>pastExamTypes.has(r.t.type));
          const selected=past || candidates[0];
          return selected ? [{item,selected,preparing:Boolean(past)}] : [];
        });
        options.sort((a,b)=>rank(b.item,b.preparing)-rank(a.item,a.preparing) || a.item.index-b.item.index);
        for (const {item,preparing,selected} of options) {
          const {t,run,key,unverified}=selected;
          const attempt=taken.has(key)?'redo':'first';
          const {total,reason:duration}=timing.paper(item,attempt);
          if (total>remaining) continue;
          const reason=[duration,withStrategy(t.subject,explain(item),preparing),unverified && '出典・配点未確認',reserved.has(key) && '本番直前用に確保した回',
            days!==null && days<=14 && `本番まで ${days} 日`].filter(Boolean).join('。');
          const label=t.type==='共通テスト過去問'?'共通テスト過去問（本試験）':t.type;
          const suffix=`｜${t.year}年度・${label}・第${run.round}回 · ${CURRICULUM[t.curriculum ?? 'unknown']} · ${attempt==='first'?'初見':'解き直し'}`;
          if (!add(t.title.slice(0,200-suffix.length)+suffix,reason,total,
            {kind:'practice',subject:t.subject,run:{templateId:t.id,round:run.round,attempt},...(attempt==='first' && {examMinutes:item.minutes})})) continue;
          scheduled.add(key);
          usedSubjects.add(t.subject);
          countSubject(t.subject);
          return true;
        }
      }
      return false;
    }
    let fullCount=fullToday.length+new Set(otherPapers.map(r=>runKey(r.paper.templateId,r.paper.round))).size;
    if (fullCount<limit && addFull()) fullCount++;
    const prepReinforcement=!fullCount && weak && strategy.preparation.has(weak.subject) &&
      !day.rows.some(row=>row.auto.kind==='reinforce') && reinforce(weak);
    const addedSectionReview=!fullCount && !day.rows.some(row=>row.auto.kind==='reinforce') && sectionReview();
    if (!fullCount && !addedSectionReview && !prepReinforcement) {
      const open=ranked.filter(item=>!strategy.suppresses(item.subject));
      const choices=open.length ? open : ranked;
      const minutes=Math.min(remaining,!open.length ? 10 : focus==='taper'||days===1?20:30);
      if (choices.length && minutes>=5) {
        let item=choices[0], material=null;
        for (const candidate of choices) {
          material=materials.pick(candidate,references.get(candidate.subject));
          if (material) { item=candidate; break; }
        }
        const marking=Math.min(timing.estimate(item.subject,'mark',5),Math.floor(minutes/3));
        const brief=days===1?'最終確認':item.first<3?'現状把握':item.maintain?'得点維持':'短時間演習';
        if (shortTask(item,minutes,brief,`演習・確認 ${minutes-marking} 分＋採点・見直し ${marking} 分。 ${explain(item)}`,material))
          countSubject(item.subject);
      }
    }
    if (!day.rows.some(row=>row.auto.kind==='reinforce') && !reinforce(weak)) sectionReview();
    while (fullCount<limit && addFull()) fullCount++;
    const maintenance = ranked.find(item=>item.maintain && !strategy.suppresses(item.subject) && !maintained.has(item.subject) &&
      !usedSubjects.has(item.subject) && !day.rows.some(row=>row.auto.subject===item.subject) &&
      !kept.some(row=>row.date>=start && row.date<=addDays(start,count-1) &&
        row.auto?.kind==='short' && row.auto.subject===item.subject && row.title.endsWith('得点維持')));
    if (maintenance && remaining>=10 &&
      shortTask(maintenance,Math.min(15,remaining),'得点維持','初見3件の得点水準を維持するため、解法と自己採点を確認',
        materials.pick(maintenance,references.get(maintenance.subject)))) maintained.add(maintenance.subject);
    return day;
  });
}

export function studyPlan(state, start = today()) {
  const end = addDays(start,7);
  const started = startedIds(state);
  const replaced = state.plans.filter(row=>adjustablePlan(row,started) && row.deferredOn!==start && row.date>=start && row.date<=end);
  const ids = new Set(replaced.map(row=>row.id));
  const kept = state.plans.filter(row=>!ids.has(row.id));
  const days = buildPlan(state,start,8,kept);
  return { kept, replaced, days };
}

export function proposalsForDay(state, date, revising=false) {
  return buildPlan(state,date,1,state.plans,revising)[0].rows;
}
