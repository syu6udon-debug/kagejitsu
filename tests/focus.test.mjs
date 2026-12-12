import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, today, validateState } from '../core.mjs';
import { studyPlan, timeBudget } from '../study-plan.mjs';
import { nextFocus, todayDrafts, reviseToday, postFocusTime, measuredMinutes } from '../focus.mjs';

const date='2026-12-12';
const plan=(id,values={})=>({id,date,title:id,reason:'',minutes:10,done:false,auto:{kind:'short',subject:'物理'},...values});

test('daily generation requires setup, has no duplicates, and rolls over at midnight JST',()=>{
  const state=defaultState();
  assert.deepEqual(todayDrafts(state,date),[]);
  state.settings.focusAuto=true;
  assert(todayDrafts(state,date).length>0);
  state.plans=[plan('manual',{auto:undefined})];
  assert.deepEqual(todayDrafts(state,date),[]);
  state.plans=[];
  state.focusDay=date;
  assert.deepEqual(todayDrafts(state,today(Date.parse('2026-12-12T14:59:59Z'))),[]);
  const drafts=todayDrafts(state,today(Date.parse('2026-12-12T15:00:00Z')));
  assert(drafts.length>0 && drafts.every(p=>p.date==='2026-12-13'));
});

test('stable next action prefers started plans, then fixed/manual and due review',()=>{
  const state=defaultState();
  const rows=[plan('short'),plan('due',{auto:{kind:'review'}}),plan('fixed',{locked:true})];
  state.plans=rows;
  for(let i=0;i<3;i++) assert.equal(nextFocus(state,date).id,'fixed');
  rows[0].startedAt=42;
  assert.equal(nextFocus(state,date).id,'short');
  rows[0].deferredOn=date;
  assert.equal(nextFocus(state,date).id,'fixed');
  rows[2].done=true;
  assert.equal(nextFocus(state,date).id,'due');
  rows[1].done=true;
  assert.equal(nextFocus(state,date),null);
});

test('zero time and completed plans cannot trigger extra work',()=>{
  const state=defaultState();
  state.settings.focusAuto=true;
  state.settings.focusLimit={date,minutes:0};
  assert.deepEqual(todayDrafts(state,date),[]);
  state.plans=[plan('past',{done:true})];
  delete state.settings.focusLimit;
  assert.deepEqual(todayDrafts(state,date),[]);
  assert.equal(nextFocus(state,date),null);
});

test('today adjustment and eight-day replans protect started, deferred and manual/fixed plans',()=>{
  const state=defaultState();
  state.settings.focusLimit={date,minutes:0};
  state.plans=[plan('manual',{auto:undefined}),plan('fixed',{locked:true}),plan('complete',{done:true}),
    plan('started',{startedAt:42}),plan('defer',{deferredOn:date}),plan('replace'),plan('tomorrow',{date:'2026-12-13'})];
  const adjusted=reviseToday(state,date);
  assert.deepEqual(adjusted.replaced.map(p=>p.id),['replace']);
  assert.deepEqual(adjusted.drafts,[]);
  assert.deepEqual(studyPlan(state,date).replaced.map(p=>p.id),['replace','tomorrow']);
  validateState(state);
});

test('one linked time entry replaces a stopped timer; completed planned time and actual time do not sum',()=>{
  const state=defaultState();
  const row=plan('linked',{minutes:30,done:true,startedAt:1});
  state.plans=[row];
  state.timer={planId:row.id,subject:'物理',date,elapsed:120000,started:null,limit:0};
  postFocusTime(state,row,measuredMinutes(state.timer),'session',date);
  assert.equal(state.timer,null);
  assert.equal(state.sessions[0].planId,row.id);
  assert.deepEqual(timeBudget(state,state.plans,date),{limit:120,actual:2,reserved:0,available:118});
  validateState(state);
});

test('carry over linked work on the first day only and keep rest days free',()=>{
  const state=defaultState();
  state.settings.budget=35;
  state.plans=[plan('past',{date:'2026-12-11',minutes:30})];
  state.sessions=[{id:'s',planId:'past',date:'2026-12-11',subject:'物理',minutes:5}];
  const restored=validateState(JSON.parse(JSON.stringify(state)));
  assert.equal(nextFocus(restored,date).id,'past');
  const days=studyPlan(restored,date).days;
  assert.equal(days[0].available,10);
  assert.equal(days[1].available,35);
  restored.settings.budget=0;
  assert.equal(nextFocus(restored,date),null);
  assert.equal(studyPlan(restored,date).days[0].rows.length,0);
});

test('regenerating eight days after completion leaves today alone; unlogged work consumes its slot',()=>{
  const state=defaultState();
  state.plans=[plan('done',{done:true,minutes:115})];
  assert.deepEqual(studyPlan(state,date).days[0].rows,[]);
  state.plans.push(plan('extra'));
  assert.equal(nextFocus(state,date),null);
  state.sessions=[{id:'s',date,minutes:5,planId:'done',subject:'物理'}];
  assert.equal(nextFocus(state,date).id,'extra');
});

test('a running or paused timer reserves only once even when a timed plan overruns',()=>{
  const state=defaultState();
  const day=today();
  state.plans=[plan('clock',{date:day,minutes:20,startedAt:1})];
  state.timer={planId:'clock',subject:'物理',date:day,elapsed:15*60000,started:null,limit:0};
  assert.equal(timeBudget(state,state.plans,day).available,100);
  state.timer.elapsed=25*60000;
  assert.equal(timeBudget(state,state.plans,day).available,95);
  postFocusTime(state,state.plans[0],25,'time',day);
  state.plans[0].done=true;
  assert.equal(timeBudget(state,state.plans,day).available,95);
});
