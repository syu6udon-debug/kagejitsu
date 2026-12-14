import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, addDays, today, validateState } from '../core.mjs';
import { proposalsForDay, studyPlan } from '../study-plan.mjs';
import { morningPlan, todayDrafts, recordForecast, plannedExamMinutes } from '../focus.mjs';

const date='2026-12-12';
const yesterday=addDays(date,-1);
const scenario=()=>{
  const state=defaultState();
  state.settings.subjects=state.settings.subjects.filter(s=>s.name==='物理');
  const [template]=JSON.parse(readFileSync(new URL('../templates/practice-templates.json',import.meta.url))).templates;
  template.runs=template.runs.slice(0,1);
  state.practiceTemplates=[template];
  const [book]=JSON.parse(readFileSync(new URL('../templates/reference-books.json',import.meta.url))).books;
  state.books=[{id:'sample-book',title:book.title,subject:book.subject,edition:'',unit:'',linked:'',pages:'',numbers:[],outline:book}];
  return state;
};

function draft(id,date,auto,overrides={}) {
  return {id,date,title:id,minutes:10,reason:'',done:false,auto,...overrides};
}

test('past unstarted auto plans release both the exact exam round and existing due review without changing history',()=>{
  const state=scenario();
  const [template]=state.practiceTemplates;
  const run={templateId:template.id,round:1,attempt:'first'};
  state.reviews=[{id:'debt',title:'架空の復習',number:'1',subject:'物理',unit:'',bookId:'',practiceId:'',
    mode:'shared',carry:false,step:0,due:yesterday,history:[{date:addDays(yesterday,-1),result:'×'}]}];
  state.plans=[draft('missed-run',yesterday,{kind:'practice',subject:'物理',run}),
    draft('missed-review',yesterday,{kind:'review',reviewIds:['debt']})];
  const original=structuredClone(state);
  for (const day of [date,addDays(date,20)]) {
    const plan=proposalsForDay(state,day);
    assert.equal(plan.find(p=>p.auto.run)?.auto.run.attempt,'first');
    assert.deepEqual(plan.find(p=>p.auto.kind==='review')?.auto.reviewIds,['debt']);
    assert.equal(studyPlan(state,day).days[0].limit,120);
  }
  assert.deepEqual(state,original);
  for (const p of state.plans) p.locked=true;
  assert(!proposalsForDay(state,date).some(p=>p.auto.run || p.auto.kind==='review'));
  for (const p of state.plans) p.locked=false;
  state.sessions=state.plans.map(p=>({id:p.id,planId:p.id,date:yesterday,subject:'物理',minutes:1}));
  assert(!proposalsForDay(state,date).some(p=>p.auto.run || p.auto.kind==='review'));
});

function paperRun(template,round=1) {
  return {kind:'practice',subject:template.subject,run:{templateId:template.id,round,attempt:'first'}};
}

test('the first JST check revises only todays eligible forecasts using yesterday’s score',()=>{
  const state=scenario();
  const [physics]=state.practiceTemplates;
  const chemistry={...physics,id:'fictional-chemistry',subject:'化学',runs:[...physics.runs,{...physics.runs[0],round:2}]};
  state.practiceTemplates.push(chemistry);
  state.settings.subjects.push({name:'化学',max:100,minutes:60});
  state.settings.focusAuto=true;
  state.settings.targets={'common:物理':90,'common:化学':90};
  const practice=(subject,score,index,when)=>({id:subject+index,title:'架空の記録',created:index,date:when,mode:'common',
    type:'共通テスト過去問',subject,score,max:100,attempt:'first',estimated:false,shortage:false,year:'',unit:'',cause:'',
    note:'',wrong:'',university:'',department:'',method:'',ability:'',stage:'',essay:'',minutes:0,details:[]});
  const older=addDays(date,-2);
  state.practices=[practice('化学',52,1,older),practice('化学',52,2,older),practice('化学',52,3,older),
    practice('物理',75,1,older),practice('物理',75,2,older)];
  state.plans=[draft('change',date,paperRun(chemistry),{minutes:72}),draft('fixed',date,{kind:'short'},{locked:true}),
    draft('started',date,{kind:'short'},{startedAt:1}),draft('completed',date,{kind:'short'},{done:true}),
    draft('actual',date,{kind:'short'}),draft('manual',date,undefined),
    draft('future',addDays(date,1),paperRun(chemistry,2))];
  state.sessions=[{id:'time',planId:'actual',date,subject:'物理',minutes:10}];
  state.settings.budget=122;
  assert.equal(proposalsForDay({...state,plans:state.plans.slice(1)},date).find(p=>p.auto.run)?.auto.subject,'化学');
  recordForecast(state,yesterday);
  assert.deepEqual(morningPlan(state,date)?.drafts,[]);
  assert.deepEqual(morningPlan(state,date)?.kept,state.plans);
  state.practices.push(practice('物理',0,3,yesterday));
  const atMidnight=today(Date.parse('2026-12-11T15:00:00Z'));
  const updated=morningPlan(validateState(state),atMidnight);
  assert.deepEqual(updated.replaced.map(p=>p.id),['change']);
  assert.deepEqual(updated.kept,state.plans.slice(1));
  assert.equal(updated.drafts.find(p=>p.auto.run)?.auto.subject,'物理');
  assert(updated.drafts.every(p=>p.date===date));
  state.focusDay=date;
  assert.equal(morningPlan(state,date),null);
});

test('adapting a day releases a stale first attempt and does not take a future reserved review or run',()=>{
  const state=scenario();
  state.settings.focusAuto=true;
  const [template]=state.practiceTemplates;
  template.runs.push({...template.runs[0],round:2});
  state.plans=[draft('today',date,paperRun(template)),draft('tomorrow',addDays(date,1),paperRun(template,2)),
    draft('tomorrow-review',addDays(date,1),{kind:'review',reviewIds:['due']})];
  state.reviews=[{id:'due',title:'架空の復習',number:'1',subject:'物理',unit:'',bookId:'',practiceId:'',
    mode:'shared',carry:false,step:0,due:date,history:[]}];
  const {kept,drafts}=morningPlan(state,date);
  assert.deepEqual(kept,state.plans.slice(1));
  assert.equal(drafts.find(p=>p.auto.run)?.auto.run.round,1);
  assert(drafts.every(p=>p.auto.kind!=='review'));
  state.settings.focusLimit={date,minutes:0};
  assert.deepEqual(todayDrafts(state,date),[]);
  delete state.settings.focusLimit;
  assert.deepEqual(todayDrafts(state,'2027-01-16'),[]);
  assert.deepEqual(todayDrafts(state,'2027-01-17'),[]);
  state.plans[0].done=true;
  assert.equal(morningPlan(state,date),null);
  state.plans[0].done=false;
  state.settings.focusAuto=false;
  assert.equal(morningPlan(state,date),null);
});

test('short practice picks one verified scope, skips recorded problems and does not expand section completion',()=>{
  const state=scenario();
  state.settings.budget=25;
  const book=state.books[0];
  book.numbers=['1'];
  const preferred=structuredClone(book);
  preferred.id='priority';
  preferred.title='架空の優先参考書';
  preferred.preferred=true;
  state.books.push(preferred);
  const registered=()=>proposalsForDay(state,date).find(p=>p.auto.kind==='short');
  state.reviews=[{id:'progress',bookId:preferred.id,number:'1',history:[{date:yesterday,result:'×'}],mode:'shared'}];
  state.plans=[draft('done-section',yesterday,{kind:'reinforce',subject:'物理',bookId:preferred.id,sectionId:'motion'},{done:true})];
  const row=registered();
  assert.equal(row.auto.bookId,preferred.id);
  assert.equal(row.auto.problem,'2');
  assert.match(row.reason,/架空の優先参考書.*第1章.*第1節.*p\. 12–19.*問題 2/);
  assert.equal(row.auto.kind,'short');
  assert.deepEqual(preferred.numbers,['1']);
  assert.equal(state.reviews.length,1);
  state.plans.push({...row,id:'attempt',done:true,date:yesterday});
  assert.equal(registered().auto.problem,'3');
  state.plans[1].done=false; // missed short task releases the same problem
  assert.equal(registered().auto.problem,'2');
  state.books=[];
  assert.match(registered().reason,/使う教材・試験回は未指定/);
});

test('shorter time evidence never reduces a first practice’s exam limit or leaves out marking',()=>{
  const state=scenario();
  const [subject]=state.settings.subjects;
  state.sessions=Array.from({length:3},(_,i)=>({id:'solve'+i,subject:'物理',date:yesterday,minutes:20,activity:'solve'}));
  const first=proposalsForDay(state,date).find(p=>p.auto.run);
  assert.equal(first.auto.examMinutes,subject.minutes);
  assert.equal(first.minutes,72);
  assert.match(first.reason,/本番形式 60 分.*解答時間の予測 45 分/);
  assert.equal(plannedExamMinutes(state,first),60);
  state.settings.budget=71;
  assert(!proposalsForDay(state,date).some(p=>p.auto.run));
  assert.equal(plannedExamMinutes(state,{auto:paperRun(state.practiceTemplates[0])}),60);
  assert.equal(plannedExamMinutes(state,{auto:{...first.auto,run:{...first.auto.run,attempt:'redo'}}}),0);
});

test('a changed review due date and newly imported material affect the morning within the original limit',()=>{
  const state=scenario();
  state.settings.focusAuto=true;
  state.settings.budget=30;
  const imported=state.books.pop();
  state.practiceTemplates=[];
  state.reviews=[{id:'due',title:'架空の復習',number:'1',subject:'物理',unit:'',bookId:'',practiceId:'',
    mode:'shared',carry:false,step:0,due:date,history:[{date:yesterday,result:'×'}]}];
  state.plans=proposalsForDay(state,date).map((p,i)=>({...p,id:'forecast'+i,done:false}));
  assert(state.plans.some(p=>p.auto.kind==='review'));
  recordForecast(state,yesterday);
  state.reviews[0].due=addDays(date,2);
  state.reviews[0].history.push({date:yesterday,result:'○'});
  state.books.push(imported);
  state.sessions=[{id:'independent',date,subject:'物理',minutes:10}];
  const {drafts}=morningPlan(state,date);
  assert.equal(drafts.length,1);
  assert.equal(drafts[0].minutes,20);
  assert.equal(drafts[0].auto.problem,'1');
  assert.equal(drafts[0].auto.bookId,imported.id);
});
