import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, markReview, unitStats, validateState } from '../core.mjs';
import { examLabels, findExamOptions, practiceLabel, planLabel } from '../exam-labels.mjs';
import { importBatch } from '../paper.mjs';
import { proposalsForDay, timeBudget } from '../study-plan.mjs';
import { postFocusTime } from '../focus.mjs';
import { locateSection, problemReview, sectionHistory, sectionKey, sectionProblemPage, sectionRecord, undoSectionRecord } from '../section-progress.mjs';
import { outlineBody } from '../section-ui.mjs';

const date='2026-12-12';
const fixture=name=>JSON.parse(readFileSync(new URL('../templates/'+name+'.json',import.meta.url)));
const oneRun={round:1,sections:[{number:'1',points:10}]};
const exam=(id,subject='物理',type='共通テスト過去問',year=2025,extra={})=>({
  id,title:'架空の正式名称 '+id,publisher:'架空出版社',subject,type,year,mode:'common',
  source:{description:'架空',status:'fictional'},runs:[oneRun],...extra,
});

test('shared exam labels display year, verified session, abbreviation and status separately from scores',()=>{
  const s=defaultState();
  const math=exam('math','数学Ⅰ・A','共通テスト過去問',2021,{runs:[
    {...oneRun,examDay:1},{...oneRun,round:8,examDay:2}]});
  s.practiceTemplates=[
    exam('chem','化学','共通テスト過去問',2023),
    exam('makeup','物理','共通テスト追試験'),
    math,
    exam('pack','化学','予想問題集',2027,{title:'駿台パックV'}),
    exam('legacy','英語リーディング','共通テスト過去問',2021,{title:'架空 第２日程'}),
    exam('unknown','地理総合・地理探究','共通テスト過去問',2026,{source:{description:'未確認の架空',status:'unverified'}}),
  ];
  s.practices=[
    {id:'zero',score:0,paper:{templateId:'makeup',round:1},title:'正式な過去の記録'},
    {id:'no-score',score:null,paper:{templateId:'math',round:8}},
  ];
  const labels=examLabels(s);
  assert.equal(labels.get('chem:1').label,'共テ-化学-23年-本-未');
  assert.equal(practiceLabel(s.practices[0],labels),'共テ-物理-25年-追-済');
  assert.equal(labels.get('math:1').label,'共テ-数ⅠA-21年-本1-未');
  assert.equal(labels.get('math:8').label,'共テ-数ⅠA-21年-本2-済');
  assert.equal(labels.get('pack:1').label,'パV-化学-1-未');
  assert.equal(labels.get('legacy:1').label,'共テ-英R-21年-本2-未');
  assert.equal(labels.get('unknown:1').label,'共テ-地理-第1回-未');
  assert.equal(planLabel({auto:{run:{templateId:'math',round:1}}},labels),labels.get('math:1').label);
  assert.deepEqual(findExamOptions(labels,'架空の正式名称 math 第2日程','recorded').map(r=>r.key),['math:8']);
  assert.deepEqual(findExamOptions(labels,'数ⅠA ２０２１年度','new').map(r=>r.key),['math:1']);
  assert.deepEqual(findExamOptions(labels,'追試験','recorded').map(r=>r.key),['makeup:1']);
  assert.deepEqual(findExamOptions(labels,'Vパック 予想問題集','new').map(r=>r.key),['pack:1']);
  assert.deepEqual(s.practices.map(r=>r.score),[0,null]);
  assert.equal(s.practices[0].title,'正式な過去の記録');
});

test('ambiguous labels have deterministic identifiers and never treat arbitrary round numbers as exam days',()=>{
  const s=defaultState();
  const first=exam('one','数学Ⅱ・B','共通テスト過去問',2021,{runs:[oneRun,{...oneRun,round:2}]});
  s.practiceTemplates=[first,exam('two','数学Ⅱ・B','共通テスト過去問',2021,{
    title:first.title,runs:[oneRun,{...oneRun,round:2}],
  })];
  const labels=examLabels(s);
  assert.equal(new Set([...labels.values()].map(r=>r.label)).size,4);
  assert([...labels.values()].every(r=>/第[12]回/.test(r.label) && !/本[12]/.test(r.label)));
  assert.deepEqual([...labels.values()].map(r=>r.label),[...examLabels(s).values()].map(r=>r.label));
  const sample={kind:'practice-templates',version:1,templates:[first]};
  assert.equal(importBatch(sample,sample.kind)[0],first);
  assert.throws(()=>importBatch({...sample,templates:[{...first,runs:[{...oneRun,examDay:3}]}]},sample.kind));
});

function referenceState() {
  const state=defaultState();
  const outline=fixture('reference-books').books[0];
  state.books=['a','b'].map(id=>({id,title:'架空の参考書'+id,subject:'物理',edition:'',unit:'',pages:'',linked:'',numbers:[],
    outline:structuredClone({...outline,id})}));
  return state;
}

test('reading the outline does not write progress; repeat visits update status with separate book histories',()=>{
  const state=referenceState();
  for (const book of state.books) assert.match(outlineBody(state,book),/記録した節 0 \/ 1/);
  assert.equal(state.sectionProgress,undefined);
  const a=locateSection(state,'a','motion');
  const b=locateSection(state,'b','motion');
  sectionRecord(state,a,{id:'1',date,result:'studied'});
  sectionRecord(state,a,{id:'2',date,result:'×'});
  sectionRecord(state,b,{id:'3',date,result:'○'});
  const restored=validateState(JSON.parse(JSON.stringify(state)));
  const index=sectionHistory(restored);
  assert.deepEqual(index.get(sectionKey('a','motion')).map(r=>r.result),['studied','×']);
  assert.equal(index.get(sectionKey('b','motion')).at(-1).result,'○');
  assert.equal(restored.sectionProgress[0].chapterTitle,'第1章 力学');
  assert.deepEqual(restored.sectionProgress[0].pages,{from:12,to:19});
  assert.deepEqual(restored.reviews,[]);
  assert.deepEqual(unitStats(restored),[]);
  undoSectionRecord(restored,restored.sectionProgress[1]);
  assert.equal(sectionHistory(restored).get(sectionKey('a','motion')).at(-1).result,'studied');
});

test('overlapping problem numbers stay independent by book and section, retaining a unique legacy record',()=>{
  const s=referenceState();
  const [book]=s.books;
  book.numbers=['1'];
  const raw={id:'legacy',bookId:'a',subject:'物理',unit:'力学',title:book.title,number:'1',practiceId:'',
    mode:'shared',carry:false,step:0,due:'',history:[]};
  s.reviews=[markReview(raw,'△',date)];
  assert.equal(problemReview(s,book,'1','motion').id,'legacy');
  book.outline.chapters[0].sections.push({id:'other',title:'架空の節',problems:[{from:1,to:2},'2','例題',{from:2,to:3}]});
  assert.equal(problemReview(s,book,'1','motion'),undefined);
  assert.deepEqual(sectionProblemPage(book.outline.chapters[0].sections[1],2,2),{numbers:['例題','3'],more:false});
  s.reviews.push(markReview({...raw,id:'scoped-a',sectionId:'motion'},'○',date),
    markReview({...raw,id:'scoped-b',sectionId:'other'},'×',date));
  assert.equal(problemReview(s,book,'1','motion').history.at(-1).result,'○');
  assert.equal(problemReview(s,book,'1','other').history.at(-1).result,'×');
  assert.equal(s.reviews.at(-1).due,'2026-12-13');
  const duplicate=structuredClone(s);
  duplicate.reviews.push({...duplicate.reviews.at(-1),id:'repeated'});
  assert.throws(()=>validateState(duplicate),/節の問題番号/);
  assert.equal(problemReview(s,s.books[1],'1','motion'),undefined);
  validateState(s);
});

test('a linked section entry can be undone with its own completion and time only',()=>{
  const s=referenceState();
  const plan={id:'p',title:'架空',reason:'',date,minutes:20,done:true,startedAt:1,
    completedNote:'節の記録 △',completedOn:date,
    auto:{kind:'reinforce',subject:'物理',bookId:'a',sectionId:'motion'}};
  s.plans=[plan];
  const values={id:'entry',date,result:'△',planId:plan.id};
  const entry=sectionRecord(s,locateSection(s,'a','motion'),values);
  assert.throws(()=>sectionRecord(s,locateSection(s,'a','motion'),{...values,id:'second'}));
  postFocusTime(s,plan,9,entry.id,date);
  assert.equal(timeBudget(s,s.plans,date).actual,9);
  undoSectionRecord(s,entry);
  assert.equal(plan.done,false);
  assert.equal(plan.startedAt,1);
  assert.equal(timeBudget(s,s.plans,date).actual,0);
  assert.deepEqual(s.sectionProgress,[]);
  validateState(s);
});

test('a weak section provides a reinforcement candidate without affecting scored results or exposing questions',()=>{
  const s=referenceState();
  s.settings.budget=20;
  const target=locateSection(s,'b','motion');
  delete target.section.problems;
  sectionRecord(s,target,{id:'weak',date,result:'×'});
  const [task]=proposalsForDay(s,date);
  assert.equal(task.auto.bookId,'b');
  assert.equal(task.auto.sectionId,'motion');
  assert.equal(task.auto.kind,'reinforce');
  assert.match(task.reason,/目次の学習記録 ×/);
  assert.deepEqual(s.practices,[]);
  assert.deepEqual(unitStats(s),[]);
  sectionRecord(s,target,{id:'understood',date,result:'○'});
  assert(!proposalsForDay(s,date).some(task=>task.auto.kind==='reinforce'));
});

test('Pack V catalogue spelling is normalized and only ambiguous rounds show the edition year',()=>{
  const state=defaultState();
  const t=(id,title,year,subject,type='予想問題集')=>({id,title,year,subject,type,publisher:'架空',runs:[{round:1}],
    source:{status:'fictional'}});
  const full='２０２７年度　共通テスト　実戦問題パックⅤ 化学';
  const five=t('new-pack',full,2027,'化学');
  const older=t('older-pack','2026 共通テスト 実戦問題パックＶ 化学',2026,'化学');
  const different=t('other-series','2027 共通テスト 実戦問題パックＷ 化学',2027,'化学');
  const near=t('different-subject','2027 共通テスト 実戦問題パックⅤ 化学',2027,'物理');
  const geography={...t('geo-pack','2027 共通テスト 実戦問題パックV 地理',2027,'地理総合・地理探究'),runs:[{round:3}]};
  state.practiceTemplates=[five,different,near,geography];
  const labels=examLabels(state);
  assert.equal(labels.get('new-pack:1').label,'パV-化学-1-未');
  assert.equal(labels.get('geo-pack:3').label,'パV-地理-3-未');
  assert(!labels.get('other-series:1').title.startsWith('パV'));
  assert(!labels.get('different-subject:1').title.startsWith('パV'));
  assert.equal(findExamOptions(labels,'パＶ-化学-1-未','new')[0].key,'new-pack:1');
  assert(findExamOptions(labels,full,'new').some(row=>row.key==='new-pack:1'));
  state.practiceTemplates.push(older);
  const versions=examLabels(state);
  assert.equal(versions.get('older-pack:1').label,'パV-化学-26年-1-未');
  assert.equal(versions.get('new-pack:1').label,'パV-化学-27年-1-未');
  assert.equal(practiceLabel({title:'保存時の正式名称',paper:{templateId:'new-pack',round:1},score:0},versions),'パV-化学-27年-1-済');
  assert.equal(five.title,full);
});
