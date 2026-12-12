import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, addDays, validateState } from '../core.mjs';
import { paperSnapshot, paperResult, selectedErrors } from '../paper.mjs';
import { studyPlan, proposalsForDay } from '../study-plan.mjs';
import { learningEvidence, classifiedAttempts, subjectEvidence, priority } from '../adaptive.mjs';
import { durationModel } from '../timing.mjs';
import { nextFocus, todayDrafts, reviseToday } from '../focus.mjs';

const date='2026-12-12';
const subject='物理';
const unit='架空単元';
const questions=Array.from({length:3},(_,i)=>({number:String(i+1),unit,points:2,grading:{kind:'fixed'}}));
const run=round=>({round,additive:true,sections:[{number:'1',points:6,questions}]});
function template(name=subject,id='paper',count=10) {
  return {id,subject:name,title:'架空演習'+id,year:2026,type:'共通テスト過去問',mode:'common',curriculum:'new',
    publisher:'架空',source:{description:'検証用',status:'fictional'},runs:Array.from({length:count},(_,i)=>run(i+1))};
}
function record(round,missed=[],extra={}) {
  const paper={...paperSnapshot(template(),run(round)),missed,selected:[],confirmed:true,scores:[null],manualScore:null};
  const {score,max}=paperResult(paper);
  return {id:'r'+round,mode:'common',date:addDays(date,round-12),created:round,attempt:'first',subject,
    title:'架空演習',score,max,paper,type:'共通テスト過去問',estimated:false,shortage:false,
    year:'2026',unit:'',cause:'',note:'',wrong:'',university:'',department:'',method:'',ability:'',stage:'',
    essay:'',minutes:0,details:[],...extra};
}
function mistake(r,id='err') {
  const error=selectedErrors(r.paper)[0];
  return {id,practiceId:r.id,subject,number:error.number,paperKey:error.key,unit,bookId:'',title:r.title,mode:'common',
    carry:false,step:0,due:date,history:[{date:r.date,result:'×'}]};
}
const full=rows=>rows.filter(r=>r.auto?.run);
const snapshot=s=>learningEvidence(s,date).units.find(u=>u.unit===unit && u.curriculum==='new');
const physics=s=>subjectEvidence(s,date).find(u=>u.subject===subject);
const sum=rows=>rows.reduce((n,r)=>n+r.minutes,0);

test('long days reserve marking, due reviews and reinforcement before extra papers; taper limits load',()=>{
  const s=defaultState();
  s.settings.budget=300;
  s.practiceTemplates=[template(),template('化学','b'),template('情報Ⅰ','c')];
  s.practices=[record(1,['0:0'])];
  s.reviews=[mistake(s.practices[0])];
  s.settings.reservedRuns=['b:1'];
  const rows=proposalsForDay(s,date);
  assert.equal(rows[0].auto.kind,'review');
  assert(rows.some(r=>r.auto.kind==='reinforce'));
  assert.equal(full(rows).length,2);
  assert.equal(new Set(full(rows).map(r=>r.auto.subject)).size,2);
  assert(full(rows).every(r=>r.minutes===72 && (r.auto.run.templateId==='c' || r.auto.run.round!==1)));
  assert.equal(full(proposalsForDay(s,'2027-01-02')).length,3);
  assert.equal(full(proposalsForDay(s,'2027-01-12')).length,1);
  assert.equal(full(proposalsForDay(s,'2027-01-15')).length,0);
  assert(sum(rows)<300);
  s.settings.budget=76;
  assert(!full(proposalsForDay(s,date)).length);
  s.settings.budget=4;
  assert.deepEqual(proposalsForDay(s,date),[]);
  s.settings.budget=0;
  assert.deepEqual(proposalsForDay(s,date),[]);
});

test('duplicate first attempts including earlier than 45 days and prior redos are not independent',()=>{
  const s=defaultState();
  s.practices=[record(1,['0:0']),record(1,[],{id:'dup',date,aid:'solo'}),record(2,[],{attempt:'redo'})];
  assert.equal(physics(s).first,1);
  assert.equal(snapshot(s).count,3);
  assert.equal(snapshot(s).redo,2);
  assert.equal(snapshot(s).status,'データ不足');
  assert.equal(s.practices[1].attempt,'first');
  s.practices[0].date=addDays(date,-60);
  assert.equal(physics(s).first,0);
  s.practices.push(record(2,[],{date,id:'late'}));
  assert.equal(physics(s).first,0);
  const key={answerKeyId:'fake',date,attempt:'first'};
  assert.deepEqual(classifiedAttempts([key,key]).map(r=>r.attempt),['redo','first']);
});

test('review and book progress mitigate a weakness; mastery requires later independent unseen successes',()=>{
  const s=defaultState();
  const a=record(1,['0:0']), b=record(2,['0:0']);
  s.practices=[a,b];
  s.reviews=[mistake(a),mistake(b,'b')];
  let u=snapshot(s);
  assert.equal(u.status,'重点補強');
  assert.deepEqual([u.runs,u.count,u.errors,u.rate,u.loss,u.reviews.length],[2,6,2,2/6,4,0]);
  const original=physics(s);
  assert.equal(original.weakness,5.8); // max of related signals, not a sum
  s.plans=[{id:'book',date:addDays(date,-10),done:true,minutes:20,title:'架空の補強',reason:'',
    auto:{kind:'reinforce',subject,unit}}];
  assert.equal(snapshot(s).status,'補強中');
  s.reviews.forEach(r=>r.history.push({date:addDays(date,-9),result:'○'}));
  assert.equal(snapshot(s).status,'改善傾向');
  assert(priority(physics(s),'repair')<priority(original,'repair'));
  s.practices.push(record(1,[],{id:'redo',attempt:'redo',aid:'solo',date:addDays(date,-8)}),
    record(5,[],{aid:'help'}),record(6));
  assert.equal(snapshot(s).status,'改善傾向');
  assert.equal(snapshot(s).help,1);
  s.practices.push(record(7,[],{aid:'solo'}));
  assert.notEqual(snapshot(s).status,'定着確認済み');
  s.practices.push(record(8,[],{aid:'solo'}));
  assert.equal(snapshot(s).status,'定着確認済み');
  s.practices.push(record(9,['0:0']));
  assert.notEqual(snapshot(s).status,'定着確認済み');
  validateState(s);
});

test('zero, missing, unverified, estimated, old, non-selected and partial marks stay distinct',()=>{
  const s=defaultState();
  const zero=record(1,['0:0','0:1','0:2']);
  const incomplete=record(2);
  Object.assign(incomplete.paper,{confirmed:false,missed:['0:0']});
  incomplete.score=null;
  const provisional=record(3);
  provisional.paper.unverified=true;
  provisional.paper.manualScore=0;
  provisional.score=0;
  const old=record(4);
  old.paper.curriculum='old';
  const partial=record(5,['0:0']);
  partial.paper.sections=structuredClone(partial.paper.sections);
  partial.paper.sections[0].questions[0].grading.kind='partial';
  partial.score=null;
  partial.paper.sections.push({number:'2',points:1,questions:[{number:'B',unit:'対象外'}]});
  Object.assign(partial.paper,{choiceGroups:[{count:1,sections:['1','2']}],selected:['1'],scores:[null,null]});
  s.practices=[zero,incomplete,provisional,old,partial,record(6,[],{estimated:true})];
  const u=snapshot(s);
  assert.equal(physics(s).first,1);
  assert.equal(physics(s).average,0);
  assert.deepEqual([u.count,u.confirmedErrors,u.errors,u.loss,u.lossCount],[6,4,5,6,3]);
  assert.equal(learningEvidence(s,date).units.some(u=>u.unit==='対象外'),false);
  validateState(s);
});

test('resolve actual reference IDs first, honor optional preferences and never expand book progress',()=>{
  const s=defaultState();
  const r=record(1,['0:0']);
  r.paper.sections=structuredClone(r.paper.sections);
  r.paper.sections[0].references=[{bookId:'missing',sectionId:'unknown'},{bookId:'ref1',sectionId:'s'},{bookId:'ref2',sectionId:'s'}];
  s.practices=[r];
  s.reviews=[mistake(r)];
  s.books=[0,1,2].map(i=>({id:'local'+i,subject,title:'架空'+i,unit:'',edition:'',pages:'',numbers:[],linked:'',
    preferred:i!==1,outline:{id:'ref'+i,title:'架空'+i,subject,chapters:[{title:'章',sections:[{id:'s',title:'節',unit}]}]}}));
  const pick=()=>proposalsForDay(s,date).find(p=>p.auto.kind==='reinforce');
  assert.equal(pick().auto.bookId,'local2');
  assert.equal(pick().auto.sectionId,'s');
  assert.match(pick().reason,/ページ未確認.*問題番号未確認/);
  assert(s.books.every(b=>b.numbers.length===0));
  validateState(s);
  s.books=s.books.slice(0,1);
  assert.equal(pick().auto.bookId,'local0');
  s.books=[];
  assert.match(pick().reason,/参考書は未確認/);
});

test('time estimates use recent medians, suppress extremes and do not infer components from totals',()=>{
  const s=defaultState();
  const item={subject,minutes:60};
  const sample=(activity,minutes,extra={})=>s.sessions.push({id:'t'+s.sessions.length,subject,date,minutes,...(activity && {activity}),...extra});
  const model=()=>durationModel(s,date);
  for (const n of [80,82,1400]) {
    const id='plan'+n;
    s.plans.push({id,title:'架空'+n,date,reason:'',minutes:72,done:true,auto:{kind:'practice',subject,run:{templateId:'paper',round:1,attempt:'first'}}});
    sample(null,n-10,{planId:id});
    sample(null,10,{planId:id});
    if (n!==1400) assert.equal(model().paper(item,'first').total,72);
  }
  assert.equal(model().paper(item,'first').total,82);
  assert.match(model().paper(item,'first').reason,/内訳未確認/);
  assert.equal(model().estimate(subject,'mark',6),6);
  assert.equal(model().paper(item,'redo').total,72);
  for (const activity of ['mark','explain','review','reinforce','redo','solve']) {
    for (const n of [7,8,1400]) sample(activity,n);
  }
  assert.equal(model().estimate(subject,'review',5),8);
  assert.equal(model().estimate(subject,'reinforce',20),15);
  assert.equal(model().paper(item,'redo').total,45+8+8);
  assert.equal(model().estimate('化学','review',5),5);
  validateState(s);
  s.sessions[0].activity='unknown';
  assert.throws(()=>validateState(s),/学習時間/);
});

test('progressive four-week history with 90 unseen runs remains reproducible without spoilers',()=>{
  const s=defaultState();
  s.settings.budget=260;
  s.settings.focusAuto=true;
  s.practiceTemplates=[template(subject,'paper',30),template('情報Ⅰ','b',30),template('化学','c',30)];
  s.settings.reservedRuns=['paper:30'];
  for (let week=0;week<=4;week++) {
    const day=addDays(date,week*7-28);
    if (week) for (let n=0;n<3;n++) {
      const r=record((week-1)*3+n+1,n===0?['0:0']:[],{date:addDays(day,n-3),aid:'solo'});
      s.practices.push(r);
      if (!n) s.reviews.push(mistake(r,'e'+week));
    }
    const raw=JSON.stringify(s);
    const plan=studyPlan(s,day);
    assert.deepEqual(plan,studyPlan(validateState(JSON.parse(raw)),day));
    assert.equal(JSON.stringify(s),raw);
    const papers=full(plan.days.flatMap(d=>d.rows));
    const keys=papers.map(p=>p.auto.run.templateId+':'+p.auto.run.round);
    assert.equal(new Set(keys).size,keys.length);
    assert(!keys.includes('paper:30'));
    assert(!JSON.stringify(papers).includes(unit));
    assert(papers.every(p=>p.auto.run.attempt==='first'));
    assert(plan.days.every(d=>sum(d.rows)<=d.available));
    assert.equal(physics(s).first,Math.min(3,week*3));
  }
  const drafts=todayDrafts(s,date);
  s.plans=drafts.map((r,i)=>({...r,id:String(i),done:false}));
  const before=nextFocus(s,date);
  s.practices.push(record(21,['0:0'],{date}));
  assert.equal(nextFocus(s,date),before);
  s.plans[0].startedAt=1;
  assert(reviseToday(s,date).kept.includes(s.plans[0]));
});

test('standalone exercise times and homogeneous review sessions adapt without increasing stored totals',()=>{
  const s=defaultState();
  for (let n=1;n<=3;n++) {
    s.practices.push(record(n,[],{paper:undefined,max:100,minutes:65,score:80}));
    const id='plan'+n;
    const ids=[1,2].map(j=>id+'-'+j);
    s.plans.push({id,date,title:'架空の復習',minutes:10,reason:'',done:true,auto:{kind:'review',reviewIds:ids}});
    s.sessions.push({id:'time'+n,date,planId:id,subject,minutes:14});
    for (const key of ids) s.reviews.push({id:key,bookId:'',practiceId:'',title:'架空',number:key,subject,
      mode:'shared',step:0,unit,carry:false,due:'',history:[{date,result:'○',planId:id}]});
  }
  const model=durationModel(validateState(s),date);
  assert.equal(model.estimate(subject,'review',5),7);
  assert.equal(model.paper({subject,minutes:60},'first').total,77);
  assert.equal(studyPlan(s,date).days[0].actual,42);
});

test('no weak-unit double count from a repeated question or a total-only score',()=>{
  const s=defaultState();
  const a=record(1,['0:0']);
  const b=record(1,['0:0'],{date,id:'duplicate'});
  s.practices=[a,b,record(3,[],{paper:undefined,unit,score:0})];
  s.reviews=[mistake(a),mistake(b,'other')];
  assert.equal(physics(s).pending.length,1);
  assert.deepEqual(proposalsForDay(s,date).find(p=>p.auto.kind==='review').auto.reviewIds,['other']);
  assert.equal(snapshot(s).loss,2);
  const manual=learningEvidence(s,date).units.find(u=>u.curriculum==='unknown');
  assert.equal(manual.count,0);
  assert.equal(manual.rate,null);
  assert.equal(manual.totalLoss,6);
  assert.equal(manual.status,'データ不足');
});

test('one poor result has bounded weight and the plan keeps opportunities for other subjects',()=>{
  const s=defaultState();
  s.settings.targets['common:'+subject]=95;
  s.practices=[record(1,['0:0','0:1','0:2'],{date})];
  const item=physics(s);
  assert.equal(priority(item,'survey'),16);
  assert.equal(priority(item,'mock'),9);
  assert.equal(priority(item,'mock',1),-5);
  s.settings.budget=300;
  s.practiceTemplates=[template(),template('化学','b'),template('情報Ⅰ','c')];
  const extra=full(proposalsForDay(s,date));
  assert.equal(extra.length,1);
  assert.notEqual(extra[0].auto.subject,subject);
  const before=studyPlan(s,date);
  for (const t of s.practiceTemplates) for (const r of t.runs) {
    r.sections=[{number:'1',points:6,questions:[{number:'Q',unit:'未演習の非表示単元'}]}];
  }
  assert.deepEqual(studyPlan(s,date),before);
  assert(!JSON.stringify(before).includes('未演習の非表示単元'));
});
