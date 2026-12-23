import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, validateState } from '../core.mjs';
import { createKnowledgeCard, dueKnowledgeCards, localKnowledgeSearch, markKnowledgeCard } from '../knowledge.mjs';

test('Japanese kana aliases find a formula without network access',()=>{
  const results=localKnowledgeSearch('はんぱつけいすう');
  assert.equal(results[0]?.front,'反発係数');
  assert.equal(results[0]?.kind,'dictionary');
});

test('new cards start with a two-day review interval',()=>{
  const card=createKnowledgeCard({front:'確認用',back:'答え'});
  assert.equal(card.interval,2);
  assert.equal(card.due,new Date(Date.parse(card.created+'T00:00:00Z')+2*86400000).toISOString().slice(0,10));
});

test('review ratings reschedule cards and retain history',()=>{
  const card={id:'card-1',subject:'物理',front:'問い',back:'答え',tags:'',source:'',created:'2026-12-01',step:0,interval:2,due:'2026-12-03',history:[]};
  const again=markKnowledgeCard(card,'again','2026-12-03');
  assert.equal(again.due,'2026-12-04');
  assert.equal(again.step,0);
  const good=markKnowledgeCard(card,'good','2026-12-03');
  assert.equal(good.due,'2026-12-07');
  assert.equal(good.step,1);
  assert.equal(good.history.length,1);
});

test('due cards are listed independently from question reviews',()=>{
  const state=defaultState();
  state.knowledgeCards=[{id:'card-1',subject:'物理',front:'問い',back:'答え',tags:'',source:'',created:'2026-12-01',step:0,interval:2,due:'2026-12-20',history:[]}];
  assert.equal(dueKnowledgeCards(state,'2026-12-20').length,1);
  assert.doesNotThrow(()=>validateState(state));
});


test('restitution coefficient lookup exposes a definition and a separate formula',()=>{
  const card=localKnowledgeSearch('はんぱつけいすう')[0];
  assert.match(card.definition,/相対速度/);
  assert.match(card.formula,/e =/);
  assert.match(card.formula,/v₂′/);
});
