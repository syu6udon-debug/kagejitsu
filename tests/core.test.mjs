import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  today, addDays, markReview, dueReviews, activeReviews, expandNumbers, pct, conversion,
  validateState, validateKey, defaultState, grade, timerSeconds, csv, proposals, escape, latest,
} from '../core.mjs';
import { reportText } from '../views.mjs';
import demo from '../demo.mjs';

const fixture = JSON.parse(readFileSync(new URL('../templates/answer-key.json',import.meta.url)));

test('Tokyo day boundary and calendar arithmetic',()=>{
  assert.equal(today(Date.parse('2027-01-15T15:00:00Z')),'2027-01-16');
  assert.equal(today(Date.parse('2027-01-15T14:59:59Z')),'2027-01-15');
  assert.equal(addDays('2028-02-28',1),'2028-02-29');
});
test('review progression, reset, and carry-over',()=>{
  let row={step:0,history:[],mode:'common',carry:false};
  for (const [date,due] of [['2027-01-01','2027-01-02'],['2027-01-02','2027-01-05'],['2027-01-05','2027-01-12'],['2027-01-12','2027-01-26']]) {
    row=markReview(row,'○',date); assert.equal(row.due,due);
  }
  assert.equal(markReview(row,'○','2027-01-26').due,'');
  assert.equal(markReview(row,'△','2027-01-26').due,'2027-02-02');
  assert.equal(markReview(row,'×','2027-01-26').due,'2027-01-27');
  assert.equal(activeReviews({reviews:[row]},'2027-01-18').length,0);
  assert.equal(dueReviews({reviews:[{...row,carry:true}]},'2027-01-26').length,1);
});
test('bulk numbers support ranges and reject unbounded expansion',()=>{
  assert.deepEqual(expandNumbers('１-３、 2 A(2)'),['1','2','3','A(2)']);
  assert.throws(()=>expandNumbers('1-100000'));
  assert.throws(()=>expandNumbers('9-2'));
  assert.throws(()=>expandNumbers('9007199254740991-9007199254740992'));
});
test('scoring handles ordered numbers, partial points, alternate answers, and choice groups',()=>{
  validateKey(fixture);
  const first=grade(fixture,{'1':'２','2':'３,２','3A':'0.50,-1','3B':'4'},{'選択3':'A'});
  assert.deepEqual([first.score,first.max,first.details.length],[14,14,3]);
  const second=grade(fixture,{'2':'3','3A':'-1,0.5'},{'選択3':'A'});
  assert.equal(second.score,2);
  assert.equal(grade(fixture,{'3B':'4'},{'選択3':'B'}).score,4);
  assert.throws(()=>grade(fixture,{}));
  assert.throws(()=>validateKey({...fixture,questions:fixture.questions.slice(0,-1)}));
  assert.deepEqual(grade(demo,{}).score,0);
});
test('conversion distinguishes zero, missing, and incompatible raw maxima',()=>{
  const state=defaultState();
  const u={name:'九州大学',department:'理学部 物理学科',method:'前期',target:90,
    weights:[{subject:'物理',rawMax:100,points:40}],secondary:[{subject:'物理',rawMax:200,points:100}]};
  const common={subject:'物理',mode:'common',score:0,max:100,date:'2026-12-01',created:1,attempt:'first'};
  const secondary={...common,mode:'secondary',university:u.name,department:u.department,method:u.method,score:120,max:200,attempt:'redo'};
  state.practices=[common,secondary];
  const converted=conversion(state,u);
  assert.equal(converted.common.subtotal,0);
  assert.equal(converted.total,60);
  assert.equal(converted.gap,30);
  assert.equal(pct(0,100),0);
  assert.equal(latest(state,'物理','common').attempt,'first');
  assert.equal(latest(state,'物理','secondary').attempt,'redo');
  state.practices=[secondary];
  assert.equal(conversion(state,u).total,null);
  state.practices=[{...common,max:50},secondary];
  assert.equal(conversion(state,u).common.entries[0].value,null);
});
test('backup version and field validation distinguishes zero from missing',()=>{
  const state=defaultState();
  state.settings.targets={'common:物理':0};
  assert.deepEqual(validateState(JSON.parse(JSON.stringify(state))),state);
  for (const invalid of [
    {...state,version:4}, {...state,settings:{...state.settings, budget:-1}},
    {...state,sessions:[{id:'1',subject:'物理',date:'2027-02-30',minutes:20}]},
    {...state,universities:[...state.universities,...state.universities]},
  ]) assert.throws(()=>validateState(invalid));
});
test('timer restores elapsed or remaining time from persisted timestamps',()=>{
  const timer={limit:60000,started:10000,elapsed:5000};
  assert.equal(timerSeconds(timer,25000),40);
  assert.equal(timerSeconds({...timer,started:null},100000),55);
  assert.equal(timerSeconds(timer,1000000),0);
  assert.equal(timerSeconds({...timer,limit:0},25000),20);
});
test('proposal respects available time and already logged work',()=>{
  const state=defaultState();
  state.settings.budget=30;
  state.plans=[{title:'数学',minutes:20,date:'2026-12-10'}];
  state.sessions=[{minutes:4,date:'2026-12-10'}];
  assert.equal(proposals(state,'2026-12-10').reduce((sum,p)=>sum+p.minutes,0),6);
  state.settings.budget=20;
  assert.deepEqual(proposals(state,'2026-12-10'),[]);
});
test('report indicates missing data, and HTML/CSV protect user text',()=>{
  assert.match(reportText(defaultState(),{type:4}),/記録なし/);
  assert.equal(escape('<img onerror="x">'),'&lt;img onerror=&quot;x&quot;&gt;');
  assert.match(csv([{title:'=A1',date:'2026-12-10'}]),/"'=A1"/);
});
