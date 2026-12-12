import { today, timerElapsed, daysUntil } from './core.mjs';
import { dayLimit, proposalsForDay, timeBudget, startedIds, examDate, runKey } from './study-plan.mjs';

export const focusAuto = settings => settings.focusAuto ?? Boolean(settings.weeklyMinutes);
export function planSubject(plan,state) {
  if (plan.auto?.kind==='review' && state) {
    const subjects=new Set(focusReviews(state,plan).map(r=>r.subject));
    if (subjects.size===1) return [...subjects][0];
  }
  return plan.auto?.subject || '学習';
}
export const focusStarted = (state,plan) => startedIds(state).has(plan.id);
export function todayDrafts(state, date=today()) {
  if (!focusAuto(state.settings) || state.focusDay===date || state.plans.some(p=>p.date===date)) return [];
  return proposalsForDay(state,date);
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
  const eligible=p=>!p.auto?.run || p.locked || !reserved.has(runKey(p.auto.run.templateId,p.auto.run.round)) ||
    (exam && daysUntil(exam,date)>0 && daysUntil(exam,date)<=7);
  return candidates.filter(p=>eligible(p) && p.minutes<=available).sort((a,b)=>order(a)-order(b))[0] ?? null;
}

export function reviseToday(state,date=today()) {
  const started=startedIds(state);
  const replaced=state.plans.filter(p=>p.date===date && p.auto && !p.done && !p.locked &&
    p.deferredOn!==date && !started.has(p.id));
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
