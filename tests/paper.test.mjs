import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, validateState, conversion, unitStats } from '../core.mjs';
import { importBatch, mergeTemplate, paperSnapshot, paperResult, paperScoreSummary, validatePaper, paperUnitStats, selectedErrors, referenceSuggestions, UNIT_SCORING_VERSION } from '../paper.mjs';

const fixture = kind => JSON.parse(readFileSync(new URL(`../templates/${kind}.json`,import.meta.url)));
const [template] = importBatch(fixture('practice-templates'),'practice-templates');
const [outline] = importBatch(fixture('reference-books'),'reference-books');
const paper = (i=0, values={}) => ({
  ...paperSnapshot(template,template.runs[i]), selected:[],
  scores:template.runs[i].sections.map(()=>null), missed:[], confirmed:false, manualScore:null, ...values,
});
test('batch import validates every material and keeps IDs unique',()=>{
  assert.equal(template.runs.length,3);
  assert.equal(importBatch({kind:'reference-books',version:1,books:[outline,{...outline,id:'another'}]},'reference-books').length,2);
  const data=fixture('practice-templates');
  data.templates.push({...template,id:'second',mode:'bad'});
  assert.throws(()=>importBatch(data,'practice-templates'),/2 件目/);
  data.templates[1]=template;
  assert.throws(()=>importBatch(data,'practice-templates'),/重複/);
  data.templates.pop();
  data.templates[0].runs[0].sections[0].body='invalid field';
  assert.throws(()=>importBatch(data,'practice-templates'));
  const book=fixture('reference-books');
  book.books[0].chapters[0].sections[0].pages={from:25,to:10};
  assert.throws(()=>importBatch(book,'reference-books'));
});
test('selection declarations reject unknown sections, impossible counts and overlaps',()=>{
  const data=fixture('practice-templates');
  const run=data.templates[0].runs[2];
  for (const groups of [
    [{count:4,sections:['2','3','4','5']}],
    [{count:1,sections:['2','9']}],
    [{count:1,sections:['2','2']}],
    [{count:1,sections:['2','3']},{count:1,sections:['3','4']}],
  ]) {
    run.choiceGroups=groups;
    assert.throws(()=>importBatch(data,'practice-templates'));
  }
});
test('total, section scores and errors coexist, with explicit zero and manual priority',()=>{
  assert.equal(paperResult(paper(0,{manualScore:0})).score,0);
  assert.equal(paperResult(paper(0,{scores:[0,null]})).score,null);
  assert.equal(paperResult(paper(0,{scores:[0,7]})).score,7);
  assert.throws(()=>validatePaper(paper(0,{scores:[11,0]})));
  const input=validatePaper(paper(0,{manualScore:7.25,scores:[0,9],missed:['0:0'],confirmed:true}));
  const result=paperResult(input);
  assert.equal(result.score,7.25);
  assert.equal(result.subtotal,9);
  assert.deepEqual(result.sectionScores,[0,9]);
  assert.equal(result.useInferred,false);
  assert.equal(paperResult(paper(0,{confirmed:true,manualScore:0})).conflictingConfirmation,true);
});
test('error-based scoring requires a confirmed and fully independent allocation',()=>{
  assert.equal(paperResult(paper(0,{missed:['0:0']})).score,null);
  assert.equal(paperResult(paper(0,{missed:['0:0'],confirmed:true})).score,16);
  assert.equal(paperResult(paper(0,{missed:['0:0'],confirmed:true,manualScore:0})).score,0);
  assert.equal(paperResult(paper(1,{confirmed:true})).score,null);
  assert.equal(paperResult(paper(1,{manualScore:6})).score,6);
  const insufficient=paper(0,{confirmed:true});
  insufficient.sections[0].questions[0].points=3;
  assert.equal(paperResult(insufficient).score,null);
  assert.throws(()=>validatePaper(paper(0,{missed:['0:100']})));
});
test('only selected sections contribute to maxima, scores and unit evidence',()=>{
  const input=validatePaper(paper(2,{selected:['2','3','4'],missed:['2:0'],confirmed:true}));
  const result=paperResult(input);
  assert.equal(result.score,30);
  assert.equal(result.max,40);
  assert.deepEqual(result.sectionScores,[10,10,0,10,null]);
  assert.equal(selectedErrors(input)[0].unit,'架空の選択単元B');
  assert(!paperUnitStats([{paper:input,subject:'物理',attempt:'first'}]).some(row=>row.unit==='架空の選択単元D'));
  const special=paperResult(validatePaper(paper(2,{selected:['2','3','5'],confirmed:true,missed:['4:0']})));
  assert.equal(special.max,45);
  assert.equal(special.score,null);
  assert.equal(special.useInferred,false);
  assert.throws(()=>validatePaper(paper(2,{selected:['2','3']})),/指定された数/);
  assert.throws(()=>validatePaper(paper(2,{selected:['2','2','3']})),/指定された数/);
  assert.throws(()=>validatePaper(paper(2,{selected:['2','3','4'],scores:[0,null,null,null,0]})),/選択しなかった/);
  assert.throws(()=>validatePaper(paper(2,{selected:['2','3','4'],missed:['4:0']})),/誤答番号/);
});
test('checkbox changes give a provisional result, then confirmed full and zero marks',()=>{
  const snapshot=paper(0,{autoFill:true});
  for (const [missed,sections,total] of [
    [[],[10,10],20], [['0:0'],[6,10],16], [['0:0','0:1','1:0'],[0,0],0], [['0:1'],[4,10],14],
  ]) {
    const preview=paperResult({...snapshot,missed});
    assert.deepEqual(preview.previewScores,sections);
    assert.equal(preview.previewSubtotal,total);
    assert.equal(preview.score,null);
    const result=paperResult(validatePaper({...snapshot,missed,confirmed:true}));
    assert.deepEqual(result.sectionScores,sections);
    assert.equal(result.score,total);
  }
});
test('a mixed allocation needs manual marks only for the affected selected sections',()=>{
  const snapshot=paper(2,{selected:['2','3','5'],confirmed:true,missed:['2:0','4:0']});
  const incomplete=paperResult({...snapshot,autoFill:true});
  assert.deepEqual(incomplete.previewScores,[10,10,0,null,null]);
  assert.deepEqual(incomplete.sectionScores,[10,10,0,null,null]);
  assert.equal(incomplete.previewSubtotal,null);
  assert.equal(incomplete.score,null);
  const combined={...snapshot,scores:[null,9,null,null,0]};
  assert.equal(paperResult(validatePaper(combined)).score,null);
  const result=paperResult(validatePaper({...combined,autoFill:true}));
  assert.deepEqual(result.sectionScores,[10,9,0,null,0]);
  assert.equal(result.score,19);
  assert.equal(result.useInferred,false);
  assert.equal(paperResult({...combined,autoFill:true,manualScore:21}).score,21);
  assert.equal(paperResult({...combined,autoFill:true,unverified:true}).score,null);
  assert.deepEqual(paperResult({...combined,autoFill:true,unverified:true}).previewScores,[null,null,null,null,null]);
});
const allocationQuestions=[
  {number:'1',answerNumbers:['1'],points:2,unit:'架空固定',grading:{kind:'fixed'}},
  {number:'2',answerNumbers:['2','3'],points:3,unit:'架空完全',grading:{kind:'allCorrect'}},
  {number:'3',answerNumbers:['4','5'],points:3,unit:'架空順不同',grading:{kind:'unordered'}},
  {number:'4',answerNumbers:['6','7'],points:4,unit:'架空部分',grading:{kind:'partial'}},
];
test('unknown aggregation keeps registered unit scores separate and requires scope confirmation',()=>{
  const snapshot=paper(0,{additive:false,sections:[{number:'1',points:12,questions:allocationQuestions}],
    scores:[null],missed:['0:1','0:2'],unitScoring:{marks:{'0:3':2}}});
  const preview=paperResult(validatePaper(snapshot));
  assert.deepEqual(preview.allocations[0].units.map(unit=>unit.score),[2,0,0,2]);
  assert.equal(preview.previewScores[0],4);
  assert.equal(preview.score,null);
  assert.equal(paperResult({...snapshot,confirmed:true}).sectionScores[0],null);
  const oneScope={...snapshot,confirmed:true,unitScoring:{...snapshot.unitScoring,sections:['0']}};
  assert.equal(paperResult(validatePaper(oneScope)).sectionScores[0],4);
  assert.equal(paperResult(oneScope).score,null);
  const complete={...oneScope,unitScoring:{...oneScope.unitScoring,total:true}};
  assert.equal(paperResult(validatePaper(complete)).score,4);
  assert.deepEqual(selectedErrors(complete).map(row=>row.key),['0:1','0:2','0:3']);
  const byUnit=paperUnitStats([{paper:complete,subject:'物理',attempt:'first'}]);
  assert.equal(byUnit.find(row=>row.unit==='架空完全').loss,3);
  assert.equal(byUnit.find(row=>row.unit==='架空部分').loss,2);
  const override={...complete,unitScoring:{...complete.unitScoring,marks:{'0:1':3,'0:3':0}}};
  assert.equal(paperResult(validatePaper(override)).score,5);
  assert.deepEqual(selectedErrors(override).map(row=>row.key),['0:2','0:3']);
});
test('verified scope does not legalize missing or overlapping allocations or override a known total adjustment',()=>{
  const section={number:'1',points:12,additive:true,questions:allocationQuestions};
  const snapshot=paper(0,{additive:false,totalAdditive:false,confirmed:true,scores:[null],sections:[section],
    unitScoring:{marks:{'0:3':0}}});
  assert.equal(paperResult(validatePaper(snapshot)).sectionScores[0],8);
  assert.equal(paperResult(snapshot).score,null);
  assert.throws(()=>validatePaper({...snapshot,unitScoring:{total:true}}));
  assert.equal(paperResult(validatePaper({...snapshot,totalAdditive:true})).score,8);
  assert.equal(paperResult({...snapshot,unverified:true,unitScoring:{}}).previewScores[0],null);
  for (const questions of [
    allocationQuestions.map((q,j)=>j===0?{...q,answerNumbers:['2']}:q),
    allocationQuestions.map((q,j)=>j===0?{...q,points:undefined}:q),
  ]) {
    const incomplete={...snapshot,sections:[{...section,questions}]};
    assert.equal(paperResult(validatePaper(incomplete)).sectionScores[0],null);
    assert.throws(()=>validatePaper({...incomplete,unitScoring:{marks:{'0:0':1}}}));
  }
  const notSelected=paper(2,{selected:['2','3','4'],unitScoring:{marks:{'4:0':0}}});
  assert.throws(()=>validatePaper(notSelected),/配点を確認/);
});
test('an incomplete points map can use a verified remainder without inventing per-unit points',()=>{
  const questions=allocationQuestions.map((q,j)=>j===3?{...q,points:undefined}:q);
  const snapshot=paper(0,{additive:false,totalAdditive:true,confirmed:true,scores:[null],missed:['0:1','0:3'],
    sections:[{number:'1',points:12,questions}],unitScoring:{sections:['0']}});
  const missing=paperResult(validatePaper(snapshot));
  assert.equal(missing.allocations[0].remainingMax,4);
  assert.equal(missing.score,null);
  const complete={...snapshot,unitScoring:{...snapshot.unitScoring,remainders:{0:0}}};
  assert.equal(paperResult(validatePaper(complete)).score,5);
  assert.equal(paperUnitStats([{paper:complete,subject:'物理',attempt:'first'}])
    .find(row=>row.unit==='架空部分').lossCount,0);
  assert.throws(()=>validatePaper({...complete,unitScoring:{remainders:{0:5}}}));
});
test('unit scoring combines checkbox results and manual points without blocking other selected sections',()=>{
  const questions=[
    ...allocationQuestions.map(q=>q.grading.kind==='unordered' ?
      {...q,grading:{...q.grading,allOrNothing:true}} : q),
    {number:'5',points:4,unit:'架空順不同の部分点',grading:{kind:'unordered'}},
    {number:'6',points:2,unit:'架空の条件付き',grading:{kind:'other'}},
    {number:'7',points:1,unit:'架空の条件不明',grading:{kind:'unknown'}},
  ];
  const snapshot=paper(0,{additive:true,sections:[{number:'1',points:19,questions},
    {number:'2',points:10,questions:[{...allocationQuestions[0],points:10,unit:'選択済み'}]},
    {number:'3',points:15,questions:[{...allocationQuestions[0],points:15,unit:'選択外'}]}],
    choiceGroups:[{count:1,sections:['2','3']}], selected:['2'], scores:[null,null,null],
    missed:['0:0','0:1','0:2','1:0'], unitScoring:{version:UNIT_SCORING_VERSION,marks:{'0:3':2.5,'0:5':0}}});
  assert.equal(paperResult(validatePaper(snapshot)).score,null);
  const incomplete={...snapshot,confirmed:true};
  const partial=paperResult(validatePaper(incomplete));
  assert.equal(partial.max,29);
  assert.deepEqual(partial.sectionScores,[null,0,null]);
  assert.equal(partial.score,null);
  const lossFor=(record,unit)=>paperUnitStats([{paper:record,subject:'物理',attempt:'first'}]).find(row=>row.unit===unit)?.loss;
  assert.equal(lossFor(incomplete,'架空固定'),2);
  assert.equal(lossFor(incomplete,'架空完全'),3);
  assert.equal(lossFor(incomplete,'架空順不同'),3);
  assert.equal(lossFor(incomplete,'架空部分'),1.5);
  assert.equal(lossFor(incomplete,'架空順不同の部分点'),undefined);
  assert.equal(lossFor(incomplete,'選択済み'),10);
  assert.equal(lossFor(incomplete,'選択外'),undefined);
  const plausible={...incomplete,scores:[3,null,null]};
  assert.equal(paperResult(validatePaper(plausible)).score,3);
  assert.equal(lossFor(plausible,'架空固定'),2);
  const impossible={...incomplete,scores:[8,null,null]};
  assert.deepEqual(paperResult(validatePaper(impossible)).sectionConflicts,[0]);
  assert.equal(lossFor(impossible,'架空固定'),0);
  const filled={...incomplete,unitScoring:{...incomplete.unitScoring,
    marks:{...incomplete.unitScoring.marks,'0:4':1,'0:6':1}}};
  assert.equal(paperResult(validatePaper(filled)).score,4.5);
  assert.equal(lossFor(filled,'架空順不同の部分点'),3);

  const corrected={...filled,scores:[null,2,null],unitScoring:{
    ...filled.unitScoring,marks:{...filled.unitScoring.marks,'0:1':1}}};
  const result=paperResult(validatePaper(corrected));
  assert.deepEqual(result.sectionConflicts,[1]);
  assert.equal(result.allocations[0].units[1].conflictingMark,true);
  assert.deepEqual(result.sectionScores,[5.5,2,null]);
  assert.equal(lossFor(corrected,'架空完全'),2);
  assert.equal(lossFor(corrected,'選択済み'),0);
  assert.equal(paperUnitStats([{paper:corrected,subject:'物理',attempt:'first'}])
    .find(row=>row.unit==='選択済み').lossCount,0);
  assert.equal(paperResult({...corrected,manualScore:9}).totalConflict,true);
  assert.equal(paperResult({...corrected,manualScore:9}).score,9);
  assert.equal(paperResult({...corrected,totalAdditive:false,manualScore:9}).totalConflict,false);
  assert.equal(paperResult({...corrected,totalAdditive:false}).score,null);
});
test('unordered scoring from an older snapshot stays unchanged across serialization',()=>{
  const earlier=paper(0,{sections:[{number:'1',points:3,questions:[allocationQuestions[2]]}],
    scores:[null],confirmed:true,missed:['0:0'],unitScoring:{}});
  const raw=JSON.stringify(earlier);
  assert.equal(paperResult(validatePaper(JSON.parse(raw))).score,0);
  assert.equal(JSON.stringify(earlier),raw);
  const current={...earlier,unitScoring:{version:UNIT_SCORING_VERSION}};
  assert.equal(paperResult(validatePaper(current)).score,null);
  assert.equal(paperResult(validatePaper({...current,unitScoring:{...current.unitScoring,marks:{'0:0':0}}})).score,0);
});
test('a 100- or 200-point review previews perfect and zero marks before confirmation',()=>{
  const review = record => paperScoreSummary(record,paperResult(record));
  for (const max of [100,200]) {
    const record=paper(0,{scores:[null],sections:[{number:'1',points:max,questions:[
      {number:'問1',points:max,grading:{kind:'fixed'}},
    ]}],unitScoring:{version:UNIT_SCORING_VERSION}});
    for (const [missed,score] of [[[],max],[['0:0'],0]]) {
      const draft={...record,missed};
      assert.deepEqual(review(draft).total,{kind:'ready',score,max,assumesAddition:false});
      assert.equal(paperResult(draft).score,null);
      assert.deepEqual(review({...draft,confirmed:true}).total,{kind:'calculated',max,score});
    }
  }
});
test('partial marks give a reference or a bounded range while preserving manual scores and loss evidence',()=>{
  const review = record => paperScoreSummary(record,paperResult(record));
  const record=paper(0,{scores:[null,null,null],sections:[
    {number:'1',points:50,questions:[{number:'問1',points:50,unit:'架空の部分点',grading:{kind:'partial'}}]},
    {number:'2',points:50,questions:[{number:'問2',points:50,grading:{kind:'fixed'}}]},
    {number:'3',points:100},
  ],selected:['2'],choiceGroups:[{count:1,sections:['2','3']}],
    unitScoring:{version:UNIT_SCORING_VERSION},missed:['0:0']});
  assert.deepEqual(review(record).total,{kind:'reference',score:50,max:100,assumesAddition:false});
  assert.equal(review({...record,missed:[]}).total.score,100);
  assert.deepEqual(review(record).sections.map(row=>row.number),['1','2']);
  const approved={...record,confirmed:true,manualScore:72};
  assert.equal(review(approved).total.score,72);
  assert.equal(review(approved).comparison.score,50);
  assert.equal(paperUnitStats([{paper:approved,subject:'架空',attempt:'first'}])[0].lossCount,0);
  const awarded={...approved,manualScore:null,unitScoring:{...record.unitScoring,marks:{'0:0':20}}};
  assert.equal(review(awarded).total.score,70);
  const incomplete={...record,sections:[record.sections[0],{...record.sections[1],questions:[
    {number:'問2',points:25,grading:{kind:'fixed'}}]},record.sections[2]]};
  assert.deepEqual(review(incomplete).total,{kind:'range',max:100,low:25,high:100,known:25,knownMax:75,assumesAddition:false});
  assert.equal(review({...record,additive:false}).total.assumesAddition,true);
  assert.equal(review({...record,totalAdditive:false}).total.kind,'unavailable');
  assert.equal(review({...record,unverified:true}).total.kind,'unavailable');
});
test('75 fictional papers with 2,727 units import without changing conservative round flags',()=>{
  const templates=Array.from({length:75},(_,i)=>({
    ...template,id:'fictional-scoring-'+i,runs:[{round:1,additive:false,totalAdditive:true,sections:[{
      number:'1',additive:true,points:i<27?37:36,questions:Array.from({length:i<27?37:36},(_,j)=>({
        number:String(j+1),answerNumbers:[String(j*2+1),String(j*2+2)],points:1,
        grading:{kind:['allCorrect','unordered','partial'][j%3]},
      })),
    }]}],
  }));
  const imported=importBatch({kind:'practice-templates',version:1,templates},'practice-templates');
  assert.equal(imported.reduce((n,t)=>n+t.runs[0].sections[0].questions.length,0),2727);
  for (const item of imported) {
    const snapshot=paperSnapshot(item,item.runs[0]);
    const marks=Object.fromEntries(snapshot.sections[0].questions.flatMap((q,j)=>q.grading.kind==='partial'?[[`0:${j}`,0.5]]:[]));
    const score=paperResult(validatePaper({...snapshot,selected:[],scores:[null],confirmed:true,
      manualScore:null,missed:['0:0'],unitScoring:{marks}})).score;
    assert.equal(snapshot.additive,false);
    assert.equal(score,snapshot.sections[0].points-1-Object.keys(marks).length/2);
  }
});
test('unit rates use complete answer evidence and separate first and repeat attempts',()=>{
  const rows = [
    { paper:paper(0,{missed:['0:0'],confirmed:true}), attempt:'first' },
    { paper:paper(0,{missed:['0:0']}), attempt:'first' },
    { paper:paper(0,{confirmed:true}), attempt:'redo' },
    { paper:paper(0,{confirmed:true,manualScore:0}), attempt:'redo' },
  ].map(row=>({...row,subject:'物理'}));
  const unit=paperUnitStats(rows).filter(r=>r.unit==='等加速度運動');
  const [first,redo]=unit;
  assert.deepEqual([first.errors,first.count,first.rate,first.loss,first.lossCount],[2,1,1,4,1]);
  assert.deepEqual([redo.errors,redo.count,redo.rate,redo.loss,redo.lossCount],[0,1,0,0,1]);
});
test('large-only errors preserve title and references without inventing a small unit',()=>{
  const row=paper(1,{missed:['0:0','1:0']});
  const [question,section]=selectedErrors(row);
  assert.equal(question.unit,'運動方程式');
  assert.equal(section.unit,'');
  assert.equal(section.number,'2');
  assert.equal(referenceSuggestions({books:[]},question.references)[0].section,undefined);
  const [match]=referenceSuggestions({books:[{id:'available',outline}]},question.references);
  assert.deepEqual(match.section.pages,{from:12,to:19});
});
test('v1 and v2 backup migration retains records, including old numeric zero and error evidence',()=>{
  const {practiceTemplates, ...current}=defaultState();
  const old={...current,version:1};
  old.sessions.push({id:'old',date:'2026-12-01',subject:'物理',minutes:12});
  assert.deepEqual(validateState(old),{...old,version:3,practiceTemplates:[]});
  assert.equal(old.version,1);

  const {selected, curriculum, ...snapshot}=paper(0,{missed:['0:0'],confirmed:true,manualScore:0});
  const record={
    id:'v2', title:'架空の記録', subject:'物理', mode:'common', type:'その他', score:0, max:20,
    date:'2026-12-01', created:1, attempt:'first', estimated:false, shortage:false, minutes:0, details:[],
    year:'', unit:'', cause:'', note:'', wrong:'', university:'', department:'', method:'', ability:'', stage:'', essay:'',
  };
  const before={...current,version:2,practices:[{...record,paper:{...snapshot,entry:'errors'}}],practiceTemplates:[template]};
  const after=validateState(before);
  assert.equal(after.version,3);
  assert.deepEqual(after.practices[0],{...record,paper:{...snapshot,selected:[]}});
  assert.deepEqual(after.practiceTemplates,before.practiceTemplates);
  assert.equal(before.practices[0].paper.entry,'errors');
  assert.equal(paperResult(after.practices[0].paper).useInferred,false);
});
test('unscored paper rows do not become zero in conversion and legacy stats separate attempts',()=>{
  const state=defaultState();
  state.practices.push({subject:'物理',mode:'common',date:'2026-12-02',score:null,max:20});
  const university={weights:[{subject:'物理',rawMax:20,points:40}],secondary:[]};
  assert.equal(conversion(state,university).common.complete,false);
  const rows=['first','redo'].map(attempt=>({subject:'物理',score:1,max:2,unit:'架空単元',attempt}));
  assert.deepEqual(unitStats(state,rows).map(r=>r.attempt),['first','redo']);
});

test('partial re-import preserves omitted rounds and their provenance',()=>{
  const previous=fixture('practice-templates').templates[0];
  previous.source={status:'unverified',description:'架空の保留中'};
  const fresh=fixture('practice-templates').templates[0];
  fresh.runs=fresh.runs.slice(0,1);
  fresh.source={status:'verified',description:'架空の確認済み'};
  const merged=mergeTemplate(previous,fresh);
  assert.deepEqual(merged.runs.map(r=>r.round),[1,2,3]);
  assert.equal(paperSnapshot(merged,merged.runs[1]).unverified,true);
  assert.equal(paperSnapshot(merged,merged.runs[0]).unverified,undefined);
  assert.throws(()=>mergeTemplate(previous,{...fresh,year:2027}),/別の教材ID/);
});

test('unverified allocations never infer points, loss or unit and retain a manually entered zero',()=>{
  const source={...template,source:{status:'unverified',description:'架空'}};
  const snapshot={...paperSnapshot(source,source.runs[0]),selected:[],scores:[6,10],missed:['0:0'],
    confirmed:true,manualScore:null};
  assert.equal(paperResult(validatePaper(snapshot)).score,null);
  assert.equal(paperResult(snapshot).eligible,false);
  assert.equal(paperResult({...snapshot,manualScore:0}).score,0);
  assert.deepEqual(paperUnitStats([{paper:snapshot,subject:'物理',attempt:'first'}]),[]);
  assert.equal(selectedErrors(snapshot)[0].unit,'');
  assert.deepEqual(selectedErrors(snapshot)[0].references,[]);
  const state=defaultState();
  state.practices=[{paper:snapshot,subject:'物理',mode:'common',score:0,max:20,date:'2026-12-12'}];
  assert.equal(conversion(state,{weights:[{subject:'物理',rawMax:20,points:30}],secondary:[]}).common.complete,false);
});
