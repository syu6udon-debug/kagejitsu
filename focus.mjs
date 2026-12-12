import { today, timerElapsed, daysUntil } from './core.mjs';
import { dayLimit, proposalsForDay, timeBudget, examDate, runKey } from './study-plan.mjs';

export const focusAuto = settings => settings.focusAuto ?? Boolean(settings.weeklyMinutes);
export const planSubject = plan => plan.auto?.subject || '学習';
const partial = (state, plan) => state.sessions.some(s=>s.planId===plan.id);
export const focusStarted = (state, plan) => plan.startedAt !== undefined || partial(state,plan) || state.timer?.planId===plan.id;
export function todayDrafts(state, date=today()) {
  if (!focusAuto(state.settings) || state.focusDay===date || state.plans.some(p=>p.date===date)) return [];
  return proposalsForDay(state,date);
}
export function nextFocus(state, date=today()) {
  const candidates=state.plans.filter(p=>!p.done && p.deferredOn!==date &&
    (p.date===date || (p.date<date && p.startedAt!==undefined)));
  const limit=dayLimit(state.settings,date);
  const actual=state.sessions.filter(s=>s.date===date).reduce((sum,s)=>sum+s.minutes,0);
  const linked=new Map();
  for (const s of state.sessions.filter(s=>s.date===date && s.planId)) {
    linked.set(s.planId,(linked.get(s.planId)??0)+s.minutes);
  }
  const sort=(a,b)=>(b.startedAt??0)-(a.startedAt??0) || a.date.localeCompare(b.date);
  const active=candidates.filter(p=>focusStarted(state,p)).sort(sort);
  if (active.length) return active.find(p=>p.id===state.timer?.planId) ?? active[0];
  if (limit===0 || actual>=limit) return null;
  const order=p=>!p.auto || p.locked ? 0 : p.auto.kind==='review' ? 1 : 2;
  const reserved=new Set(state.settings.reservedRuns??[]);
  const exam=examDate(state);
  const available=p=>!p.auto?.run || p.locked || !reserved.has(runKey(p.auto.run.templateId,p.auto.run.round)) ||
    (exam && daysUntil(exam,date)>0 && daysUntil(exam,date)<=7);
  return candidates.filter(p=>available(p) && p.minutes-(linked.get(p.id)??0)<=limit-actual+1e-8).sort((a,b)=>order(a)-order(b))[0] ?? null;
}

export function reviseToday(state,date=today()) {
  const replaced=state.plans.filter(p=>p.date===date && p.auto && !p.done && !p.locked &&
    p.deferredOn!==date && !focusStarted(state,p));
  const ids=new Set(replaced.map(p=>p.id));
  const kept=state.plans.filter(p=>!ids.has(p.id));
  return {kept,replaced,drafts:replaced.length || !state.plans.some(p=>p.date===date) ? proposalsForDay({...state,plans:kept},date) : []};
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

export function postFocusTime(state, plan, minutes, key, date=today(), subject=planSubject(plan)) {
  if (!Number.isFinite(minutes) || minutes<0 || minutes>1440) throw Error('学習時間は0〜1440分で入力してください。');
  if (minutes>0) state.sessions.push({id:key,planId:plan.id,subject,date,minutes});
  if (state.timer?.planId===plan.id) state.timer=null;
}
