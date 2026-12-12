import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, validateState } from '../core.mjs';
import { paperSnapshot, importBatch } from '../paper.mjs';
import { studyPlan, timeBudget, studyStages } from '../study-plan.mjs';

const start = '2026-12-12';
const fixture = name=>JSON.parse(readFileSync(new URL(`../templates/${name}.json`,import.meta.url)));
const flat = (state,date=start)=>studyPlan(state,date).days.flatMap(day=>day.rows);
const schedule = (state,date=start)=>flat(state,date).filter(row=>row.auto.run);
const sample = ()=>fixture('practice-templates').templates[0];
function learner() {
  const state=defaultState();
  state.settings.subjects=state.settings.subjects.filter(s=>s.name==='物理');
  return state;
}

test('eight JST calendar dates respect weekday limits and provide a fallback without invented materials',()=>{
  const state=learner();
  state.settings.weeklyMinutes=[25,0,30,0,20,10,0];
  const {days}=studyPlan(state,start);
  assert.equal(days.length,8);
  assert.deepEqual(days.map(d=>d.limit),[10,0,25,0,30,0,20,10]);
  assert.equal(days.at(-1).date,'2026-12-19');
  for (const day of days) {
    assert(day.rows.reduce((sum,row)=>sum+row.minutes,0)<=day.limit);
    assert(day.rows.every(row=>row.title.includes('現状把握') && !row.auto.run && !row.reason.includes('換算配点')));
  }
  assert.equal(days[0].rows[0].reason.includes('自己採点') || days[0].rows[0].reason.includes('採点・見直し'),true);
});
test('linked actuals displace plan time; unrelated actuals and unlogged completions consume budget',()=>{
  const state=learner();
  state.settings.budget=100;
  state.plans=[
    {id:'unfinished',date:start,minutes:40},
    {id:'done',date:start,minutes:20,done:true},
    {id:'unlogged',date:start,minutes:10,done:true},
  ];
  state.sessions=[
    {date:start,minutes:25,planId:'unfinished'},
    {date:start,minutes:12,planId:'done'},
    {date:start,minutes:8},
    {date:'2026-12-11',minutes:40,planId:'unfinished'},
  ];
  assert.deepEqual(timeBudget(state,state.plans,start),{limit:100,actual:45,reserved:25,available:30});
});
test('reevaluation replaces only unstarted open auto plans in its window',()=>{
  const state=learner();
  const dates=[start,start,start,start,start,'2026-12-11','2026-12-20'];
  state.plans=dates.map((date,i)=>({id:String(i),date,minutes:20,done:i===2,locked:i===3,
    ...(i!==1&&{auto:{kind:'short'}})}));
  state.sessions=[{date:start,minutes:5,planId:'4'}];
  const {kept,replaced,days}=studyPlan(state,start);
  assert.deepEqual(replaced.map(r=>r.id),['0']);
  assert.deepEqual(kept.map(r=>r.id),['1','2','3','4','5','6']);
  assert.equal(days[0].available,40);
});
test('choose fitting known first attempts, distinguish curricula, keep held runs until the final week',()=>{
  const state=learner();
  const base=sample();
  state.practiceTemplates=[
    {...base,id:'old',curriculum:'old'},
    {...base,id:'new',curriculum:'new'},
  ];
  state.settings.reservedRuns=['new:1'];
  const first=schedule(state);
  assert.equal(first[0].auto.run.templateId,'new');
  assert.equal(first[0].auto.run.round,2);
  assert.equal(first[0].minutes,72);
  assert.match(first[0].title,/新課程.*初見/);
  assert.match(first.find(row=>row.auto.run.templateId==='old').title,/旧課程/);
  assert(!first.some(row=>row.auto.run.templateId==='new'&&row.auto.run.round===1));
  assert.equal(new Set(first.map(row=>JSON.stringify(row.auto.run))).size,first.length);
  const final=schedule(state,'2027-01-09');
  assert.equal(final[0].auto.run.round,1);
  assert.match(final[0].reason,/確保した回/);
  assert(!final.some(row=>row.date>='2027-01-15'));
});
test('a run already recorded is eligible only as redo and editable stage dates are applied',()=>{
  const state=learner();
  const base=sample();
  base.runs=base.runs.slice(0,1);
  state.practiceTemplates=[base];
  state.practices=[{id:'old',mode:'common',subject:'物理',date:'2026-12-11',attempt:'first',score:null,max:20,
    paper:{templateId:base.id,round:1,sections:[],scores:[],selected:[],missed:[]}}];
  const stages=studyStages(state);
  state.settings.stages=[{start:'2026-01-01',focus:'mock'},{start:'2026-12-14',focus:'taper'},...stages.slice(2)];
  const plan=studyPlan(state,start);
  assert.equal(plan.days[0].focus,'mock');
  assert.equal(plan.days[2].focus,'taper');
  assert.equal(schedule(state)[0].auto.run.attempt,'redo');
  assert.equal(schedule(state)[0].date,'2026-12-14');
  state.practices=[];
  state.plans=[{id:'done-practice',title:'架空の完了',date:start,minutes:72,done:true,
    auto:{kind:'practice',run:{templateId:base.id,round:1,attempt:'first'}}}];
  assert.equal(schedule(state)[0].auto.run.attempt,'redo');
  assert.equal(schedule(state)[0].date,'2026-12-15');
});
test('distribution uses measured first-attempt gaps and configured weights rather than a low redo',()=>{
  const state=defaultState();
  state.settings.subjects=state.settings.subjects.filter(s=>['物理','化学'].includes(s.name));
  state.settings.targets={'common:物理':90,'common:化学':80};
  state.universities[0].weights=[{subject:'物理',points:100,rawMax:100}];
  state.practices=['物理','化学'].flatMap(subject=>[0,1,2].map(i=>({
    subject,mode:'common',attempt:'first',date:`2026-12-0${i+6}`,score:subject==='物理'?50:85,max:100,
  })));
  state.practices.push({subject:'化学',mode:'common',attempt:'redo',date:start,score:0,max:100});
  const [row]=flat(state);
  assert.equal(row.auto.subject,'物理');
  assert.match(row.reason,/目標まで 40 ポイント/);
  assert.match(row.reason,/換算配点 100 点/);
});

test('large selection never leaks units and scheduled runs are not repeated across the horizon',()=>{
  const state=learner();
  state.practiceTemplates=Array.from({length:80},(_,i)=>({...sample(),id:'fictional-'+i,runs:sample().runs.slice(0,1)}));
  const planned=schedule(state);
  assert.equal(planned.length,8);
  assert.equal(new Set(planned.map(row=>row.auto.run.templateId)).size,8);
  assert(!planned.some(row=>/力学|等加速度運動|問1/.test(row.title+' '+row.reason)));
});
test('review work uses existing due dates and picks one real reference from a 17-book, 624-section library',()=>{
  const state=learner();
  const template=sample();
  const paper={...paperSnapshot(template,template.runs[0]),selected:[],scores:[null,null],missed:['0:0'],confirmed:true,manualScore:null};
  state.practices=[{id:'prev',mode:'common',subject:'物理',date:'2026-12-11',attempt:'first',score:16,max:20,paper}];
  state.reviews=[{id:'review',practiceId:'prev',paperKey:'0:0',title:'架空',unit:'等加速度運動',subject:'物理',mode:'common',
    due:start,history:[{date:'2026-12-11',result:'×'}]}];
  const base=fixture('reference-books').books[0];
  state.books=[{ id:'real',title:base.title,subject:base.subject,numbers:[],outline:base },
    ...Array.from({length:16},(_,i)=>({id:'fake-'+i,title:'架空 '+i,subject:'物理',numbers:[],
      outline:{...base,id:'dummy-'+i,chapters:[{title:'架空',sections:Array.from({length:i<15?39:38},(_,j)=>({id:'s'+j,title:'節'+j,unit:'等加速度運動'}))}]}}))];
  assert.equal(state.books.flatMap(b=>b.outline.chapters.flatMap(c=>c.sections)).length,624);
  const rows=flat(state);
  assert.equal(rows.filter(r=>r.auto.kind==='review').length,1);
  const reinforce=rows.filter(r=>r.auto.kind==='reinforce');
  assert.equal(reinforce.length,1);
  assert.match(reinforce[0].reason,/第1節 運動の法則｜p\. 12–19/);
  state.books=[];
  assert.match(flat(state).find(r=>r.auto.kind==='reinforce').reason,/参考書は未確認/);
});
test('older v3 backups retain original settings and optional new declarations are validated',()=>{
  const state=defaultState();
  assert.deepEqual(validateState(JSON.parse(JSON.stringify(state))),state);
  state.settings.weeklyMinutes=[100];
  assert.throws(()=>validateState(state),/曜日別/);
  const data=fixture('practice-templates');
  data.templates[0].curriculum='unrecognized';
  assert.throws(()=>importBatch(data,'practice-templates'));
});

test('major-only new-course main papers are eligible and provisional papers are clearly marked',()=>{
  const state=learner();
  const base=sample();
  base.runs=[{round:1,sections:[{number:'1',points:20}]}];
  state.practiceTemplates=[
    {...base,id:'old-main',type:'共通テスト過去問',curriculum:'old'},
    {...base,id:'new-mock',curriculum:'new',type:'予想問題集'},
    {...base,id:'new-makeup',curriculum:'new',type:'共通テスト追試験'},
    {...base,id:'new-main',type:'共通テスト過去問',curriculum:'new',source:{status:'unverified',description:'架空'}},
  ];
  const rows=schedule(state);
  assert.deepEqual(rows.map(row=>row.auto.run.templateId),['new-main','new-makeup','new-mock','old-main']);
  assert.match(rows[0].reason,/自己採点.*配点未確認/);
  assert.match(rows[0].title,/本試験/);
  assert.match(rows[1].title,/追試験/);
});

test('confirmed strengths get maintenance alongside review and limited initial evidence',()=>{
  const state=defaultState();
  state.settings.subjects=state.settings.subjects.filter(s=>['物理','化学'].includes(s.name));
  state.settings.targets={'common:物理':85,'common:化学':85};
  state.practices=[
    ...[0,1,2].map(i=>({subject:'物理',mode:'common',attempt:'first',date:`2026-12-0${i+6}`,score:90,max:100})),
    {subject:'化学',mode:'common',attempt:'first',date:'2026-12-11',score:0,max:100},
  ];
  state.reviews=[{id:'due',date:start,due:start,subject:'化学',mode:'shared',history:[{result:'×'}]}];
  const first=studyPlan(state,start).days[0].rows;
  assert.equal(first[0].auto.kind,'review');
  assert.match(first.find(row=>row.auto.subject==='化学').reason,/現状把握/);
  assert(!first.find(row=>row.auto.subject==='化学').reason.includes('85 ポイント'));
  assert.match(first.find(row=>row.auto.subject==='物理').title,/得点維持/);
});
