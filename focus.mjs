import { strategyForDate, PREDICTION_BOOK } from './strategy.mjs';
import { today, timerElapsed, daysUntil } from './core.mjs';
import { dayLimit, proposalsForDay, timeBudget, startedIds, adjustablePlan, expiredPlan, examDate, runKey } from './study-plan.mjs';

export const focusAuto = settings => settings.focusAuto ?? Boolean(settings.weeklyMinutes);
export function planSubject(plan,state) {
  if (plan.auto?.kind==='review' && state) {
    const subjects=new Set(focusReviews(state,plan).map(r=>r.subject));
    if (subjects.size===1) return [...subjects][0];
  }
  return plan.auto?.subject || '学習';
}
export const focusStarted = (state,plan) => startedIds(state).has(plan.id);
// Track whether the inputs for a forecast have changed. The short fingerprint
// is for comparing plans on this device and is not used to validate backups.
function planningBasis(state) {
  const {theme,focusAuto,...settings}=state.settings;
  const started=startedIds(state);
  const protectedPlans=state.plans.filter(p=>!adjustablePlan(p,started));
  const snapshot=JSON.stringify([settings,state.universities,state.practiceTemplates,state.books,
    state.practices,state.reviews,state.sectionProgress??[],state.sessions,state.timer,protectedPlans]);
  let first=0x811c9dc5, second=0x12345678;
  for (let i=0;i<snapshot.length;i++) {
    const code=snapshot.charCodeAt(i);
    first=Math.imul(first^code,0x01000193);
    second=Math.imul(second^code,0x5bd1e995);
  }
  return [first,second].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
}

export function recordForecast(state,date) {
  state.focusForecast={date,basis:planningBasis(state)};
}

export function morningPlan(state, date=today()) {
  const exam=examDate(state);
  if (!focusAuto(state.settings) || state.focusDay===date || dayLimit(state.settings,date)===0 || (exam && date>=exam)) return null;
  const current=state.plans.filter(p=>p.date===date);
  const started=startedIds(state);
  if (current.length && !current.some(p=>adjustablePlan(p,started) && p.deferredOn!==date)) return null;
  const forecast=state.focusForecast;
  const lastChecked=state.focusDay>forecast?.date ? state.focusDay : forecast?.date;
  const missed=forecast && state.plans.some(p=>p.date>=lastChecked && expiredPlan(p,date,started));
  if (current.length && forecast?.date<=date && !missed && forecast.basis===planningBasis(state))
    return {kept:state.plans,replaced:[],drafts:[]};
  return reviseToday(state,date);
}

export function todayDrafts(state,date=today()) {
  return morningPlan(state,date)?.drafts??[];
}

export function plannedExamMinutes(state,plan) {
  if (plan.auto?.run?.attempt!=='first') return 0;
  return plan.auto.examMinutes ?? state.settings.subjects.find(s=>s.name===plan.auto.subject)?.minutes ?? 0;
}

export function nextFocus(state, date=today()) {
  const started=startedIds(state);
  const candidates=state.plans.filter(p=>!p.done && p.deferredOn!==date &&
    (p.date===date || (p.date<date && started.has(p.id))));
  if (dayLimit(state.settings,date)===0) return null;
  const {available}=timeBudget(state,state.plans.filter(p=>p.done),date);
  const sort=(a,b)=>(b.startedAt??0)-(a.startedAt??0) || a.date.localeCompare(b.date);
  const active=candidates.filter(p=>started.has(p.id)).sort(sort);
  if (active.length) return active.find(p=>p.id===state.timer?.planId) ?? active[0];
  if (!available) return null;
  const order=p=>!p.auto || p.locked ? 0 : p.auto.kind==='review' ? 1 : 2;
  const reserved=new Set(state.settings.reservedRuns??[]);
  const exam=examDate(state);
  const strategy=strategyForDate(state.settings,date);
  const eligible=p=>{
    if (!p.auto || p.locked) return true;
    if (exam && date>=exam) return false;
    const run=p.auto.run;
    if (run) {
      const template=state.practiceTemplates.find(row=>row.id===run.templateId);
      if (template?.type===PREDICTION_BOOK && strategy.held(run.templateId,run.round,template.subject)) return false;
      if (run.attempt==='first' && strategy.suppresses(p.auto.subject)) return false;
    }
    if (p.auto.kind==='short' && p.minutes>10 && strategy.suppresses(p.auto.subject)) return false;
    return !run || !reserved.has(runKey(run.templateId,run.round)) ||
      (exam && daysUntil(exam,date)<=7);
  };
  return candidates.filter(p=>eligible(p) && p.minutes<=available).sort((a,b)=>order(a)-order(b))[0] ?? null;
}

export function reviseToday(state,date=today()) {
  const started=startedIds(state);
  const replaced=state.plans.filter(p=>p.date===date && adjustablePlan(p,started) && p.deferredOn!==date);
  const ids=new Set(replaced.map(p=>p.id));
  const kept=state.plans.filter(p=>!ids.has(p.id));
  return {kept,replaced,drafts:replaced.length || !state.plans.some(p=>p.date===date) ? proposalsForDay({...state,plans:kept},date,true) : []};
}

export const remainingForToday = (state,date) => timeBudget(state,[],date).available;
export function focusReviewDone(row, plan, date=today()) {
  return row.history.some(h=>h.planId===plan.id) ||
    ((row.history.at(-1)?.date ?? '')>=plan.date && (!row.due || row.due>date));
}

export function focusReviews(state, plan) {
  const ids=new Set(plan.auto?.reviewIds ?? []);
  return state.reviews.filter(r=>ids.has(r.id));
}

export const measuredMinutes = (timer,now=Date.now()) => Math.min(1440,Math.round(timerElapsed(timer,now)/600)/100);

export function postFocusTime(state, plan, minutes, key, date=today(), subject=planSubject(plan,state)) {
  if (!Number.isFinite(minutes) || minutes<0 || minutes>1440) throw Error('学習時間は0〜1440分で入力してください。');
  if (minutes>0) state.sessions.push({id:key,planId:plan.id,subject,date,minutes});
  if (state.timer?.planId===plan.id) state.timer=null;
}
