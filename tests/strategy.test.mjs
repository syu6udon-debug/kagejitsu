import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, validateState } from '../core.mjs';
import { emptyStrategy, strategyForDate, validateStrategy } from '../strategy.mjs';
import { proposalsForDay, studyPlan } from '../study-plan.mjs';
import { nextFocus } from '../focus.mjs';

const date='2026-12-12';
const round=number=>({round:number,sections:[{number:'1',points:100}]});
const paper=(id,subject,type='共通テスト過去問',curriculum='new')=>({
  id,title:'架空の演習 '+id,publisher:'架空の出版社',year:2026,subject,type,mode:'common',curriculum,
  source:{status:'fictional',description:'検証用'},runs:[round(1)],
});

function setup() {
  const state=defaultState();
  state.settings.subjects=state.settings.subjects.filter(s=>['物理','化学'].includes(s.name));
  state.settings.strategy=emptyStrategy();
  state.practiceTemplates=[paper('physics','物理'),paper('chem','化学')];
  return state;
}

const run=(state,when=date)=>proposalsForDay(state,when).find(row=>row.auto.run);
const school=(values={})=>({id:'school-mock',subject:'化学',date:'2026-12-14',category:'予想問題集',...values});

test('dated subject priorities affect only their inclusive period and explain the ranking',()=>{
  const s=setup();
  s.settings.strategy.priorities=[{id:'temporary',subject:'化学',level:'highest',start:date,end:'2026-12-13'}];
  assert.equal(run(s,'2026-12-11').auto.subject,'物理');
  assert.equal(run(s).auto.subject,'化学');
  assert.match(run(s).reason,/科目設定で最優先.*2026-12-12〜2026-12-13/);
  assert.equal(run(s,'2026-12-13').auto.subject,'化学');
  assert.equal(run(s,'2026-12-14').auto.subject,'物理');
  assert(!run(s,'2026-12-14').reason.includes('最優先'));
  s.settings.strategy.priorities[0].level='high';
  assert.equal(run(s).auto.subject,'化学');
});

test('suppressed subjects retain due mistakes and are omitted from fresh papers',()=>{
  const s=setup();
  s.settings.budget=200;
  s.settings.strategy.priorities=[{id:'pause',subject:'物理',level:'low',end:date}];
  s.reviews=[{id:'known-error',title:'架空の誤答',subject:'物理',unit:'',number:'1',bookId:'',practiceId:'',
    mode:'common',carry:false,step:0,due:date,history:[{date:'2026-12-10',result:'×'}]}];
  const tasks=proposalsForDay(s,date);
  assert.deepEqual(tasks[0].auto.reviewIds,['known-error']);
  assert(tasks.some(row=>row.auto.run?.templateId==='chem'));
  assert(!tasks.some(row=>row.auto.run?.templateId==='physics'));
  assert(proposalsForDay(s,'2026-12-13').some(row=>row.auto.run?.templateId==='physics'));
  s.settings.strategy.priorities.push({id:'pause-chem',subject:'化学',level:'low',end:date});
  const short=proposalsForDay(s,date).find(row=>row.auto.kind==='short');
  assert(short.minutes<=10);
  assert.match(short.reason,/科目設定で抑制/);
});

test('school preparation favors the same subject past paper and weak unit only before the event',()=>{
  const s=setup();
  s.practiceTemplates[1].curriculum='old';
  s.practiceTemplates.push(paper('prediction','化学','予想問題集'));
  s.settings.strategy.school=[school({templateId:'prediction'})];
  s.settings.strategy.priorities=[{id:'physics-high',subject:'物理',level:'high'}];
  s.reviews=[{id:'chem-error',title:'架空の誤答',subject:'化学',unit:'架空単元',number:'1',bookId:'',practiceId:'',
    mode:'common',carry:false,step:0,due:'2026-12-20',history:[{date:'2026-12-09',result:'×'}]}];
  assert.equal(run(s,'2026-12-10').auto.subject,'物理');
  assert.equal(run(s).auto.run.templateId,'chem');
  assert.match(run(s).reason,/2026-12-14の学校の予想問題演習/);
  const reinforcement=proposalsForDay(s,date).find(row=>row.auto.kind==='reinforce');
  assert.equal(reinforcement.auto.subject,'化学');
  assert.match(reinforcement.reason,/過去問・弱点補強を優先/);
  assert.equal(run(s,'2026-12-14').auto.subject,'物理');
  assert.equal(run(s,'2026-12-15').auto.subject,'物理');
  assert.equal(strategyForDate(s.settings,'2026-12-14').preparation.size,0);
});

test('whole prediction books and individual rounds stay excluded through the school date',()=>{
  const s=setup();
  s.settings.subjects=s.settings.subjects.filter(x=>x.name==='化学');
  s.practiceTemplates=[{...paper('prediction','化学','予想問題集'),runs:[round(1),round(2)]}];
  s.settings.strategy.school=[school({templateId:'prediction'})];
  for (const when of ['2026-12-08',date,'2026-12-14']) assert.equal(run(s,when),undefined);
  assert.equal(run(s,'2026-12-15').auto.run.round,1);
  s.settings.strategy.school[0].round=1;
  assert.equal(run(s).auto.run.round,2);
  assert.equal(run(s,'2026-12-15').auto.run.round,1);
  s.settings.strategy.school.push(school({id:'later',date:'2026-12-18',templateId:'prediction',round:1}));
  assert.equal(run(s,'2026-12-15').auto.run.round,2);
});

test('held new suggestions are skipped in Focus while started, locked and completed plans retain identity and time',()=>{
  const s=setup();
  s.settings.strategy.school=[school({templateId:'prediction'})];
  s.practiceTemplates.push(paper('prediction','化学','予想問題集'));
  const row={id:'p',title:'架空の予定',minutes:72,date,done:false,reason:'',
    auto:{kind:'practice',subject:'化学',run:{templateId:'prediction',round:1,attempt:'first'}}};
  s.plans=[row];
  assert.equal(nextFocus(s,date),null);
  row.startedAt=1;
  assert.equal(nextFocus(s,date),row);
  delete row.startedAt;
  row.locked=true;
  assert.equal(nextFocus(s,date),row);
  const done={id:'done',title:'完了済み',minutes:20,date,done:true,reason:'済み'};
  s.plans.push(done);
  s.sessions=[{id:'time',date,minutes:10,subject:'物理',planId:'done'}];
  const forecast=studyPlan(validateState(s),date);
  assert.deepEqual(forecast.kept,[row,done]);
  assert.equal(forecast.days[0].available,38);
  assert(forecast.days.every(day=>day.rows.reduce((n,p)=>n+p.minutes,0)<=day.available));
});

test('standalone strategy JSON rejects unsafe shapes, invalid periods and overlap without modifying older backups',()=>{
  const s=setup();
  delete s.settings.strategy;
  const original=structuredClone(s);
  assert.deepEqual(validateState(s),original);
  const strategy=emptyStrategy();
  strategy.priorities=[{id:'one',subject:'物理',level:'normal',start:'2026-12-11',end:date}];
  strategy.school=[school({templateId:'not-yet-imported',round:2})];
  assert.deepEqual(validateStrategy(JSON.parse(JSON.stringify(strategy))),strategy);
  assert.throws(()=>validateStrategy({...strategy,practices:[]}),/形式/);
  assert.throws(()=>validateStrategy({...strategy,school:[school({date:'2026-02-30'})]}),/形式/);
  assert.throws(()=>validateStrategy({...strategy,priorities:[...strategy.priorities,
    {id:'two',subject:'物理',level:'high',start:date}]}),/重複/);
  assert.deepEqual(s,original);
});

test('the published fictional import example validates and references a bundled prediction round',()=>{
  const read=name=>JSON.parse(readFileSync(new URL('../templates/'+name,import.meta.url),'utf8'));
  const strategy=validateStrategy(read('study-strategy.example.json'));
  const {templates}=read('practice-templates.json');
  const [event]=strategy.school;
  const template=templates.find(row=>row.id===event.templateId);
  assert.equal(template?.subject,event.subject);
  assert.equal(template?.type,event.category);
  assert(template.runs.some(row=>row.round===event.round));
  assert(strategyForDate({strategy},event.date).held(template.id,event.round,event.subject));
});
