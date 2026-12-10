import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, validateState, conversion } from '../core.mjs';
import { importBatch, paperSnapshot, paperResult, selectedErrors, referenceSuggestions } from '../paper.mjs';

const fixture = kind => JSON.parse(readFileSync(new URL(`../templates/${kind}.json`,import.meta.url)));
const [template] = importBatch(fixture('practice-templates'),'practice-templates');
const [outline] = importBatch(fixture('reference-books'),'reference-books');
const paper = (i=0,entry='errors',values={}) => ({
  ...paperSnapshot(template,template.runs[i]),entry,scores:[null,null],missed:[],confirmed:false,manualScore:null,...values,
});
test('batch import validates every material and keeps IDs unique',()=>{
  assert.equal(template.runs.length,2);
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
test('total and section scores distinguish blank from zero',()=>{
  assert.equal(paperResult(paper(0,'total',{manualScore:0})).score,0);
  assert.throws(()=>paperResult(paper(0,'total')),/自己採点/);
  assert.equal(paperResult(paper(0,'sections',{scores:[0,null]})).score,null);
  assert.equal(paperResult(paper(0,'sections',{scores:[0,7]})).score,7);
  assert.throws(()=>paperResult(paper(0,'sections',{scores:[11,0]})));
});
test('error-based scoring requires explicit complete and independent allocations',()=>{
  assert.equal(paperResult(paper(0,'errors',{missed:['0:0']})).score,null);
  assert.equal(paperResult(paper(0,'errors',{missed:['0:0'],confirmed:true})).score,16);
  assert.equal(paperResult(paper(0,'errors',{missed:['0:0'],confirmed:true,manualScore:0})).score,0);
  assert.equal(paperResult(paper(1,'errors',{confirmed:true})).score,null);
  assert.equal(paperResult(paper(1,'errors',{manualScore:6})).score,6);
  const insufficient=paper(0,'errors',{confirmed:true});
  insufficient.sections[0].questions[0].points=3;
  assert.equal(paperResult(insufficient).score,null);
  assert.throws(()=>paperResult(paper(0,'errors',{missed:['0:100']})));
});
test('large-only errors preserve title and references without inventing a small unit',()=>{
  const row=paper(1,'errors',{missed:['0:0','1:0']});
  const [question,section]=selectedErrors(row);
  assert.equal(question.unit,'運動方程式');
  assert.equal(section.unit,'');
  assert.equal(section.number,'2');
  assert.equal(referenceSuggestions({books:[]},question.references)[0].section,undefined);
  const [match]=referenceSuggestions({books:[{id:'available',outline}]},question.references);
  assert.deepEqual(match.section.pages,{from:12,to:19});
});
test('v1 backup migration preserves records and v2 distinguishes unknown marks in conversion',()=>{
  const {practiceTemplates, ...current}=defaultState();
  const old={...current,version:1};
  old.sessions.push({id:'old',date:'2026-12-01',subject:'物理',minutes:12});
  assert.deepEqual(validateState(old),{...old,version:2,practiceTemplates:[]});
  assert.equal(old.version,1);
  const state=defaultState();
  state.practices.push({subject:'物理',mode:'common',date:'2026-12-02',score:null,max:20});
  const university={weights:[{subject:'物理',rawMax:20,points:40}],secondary:[]};
  assert.equal(conversion(state,university).common.complete,false);
});
