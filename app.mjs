import { emptyStrategy, PREDICTION_BOOK, schoolMaterial, validateStrategy } from './strategy.mjs';
import { strategyView, priorityForm, schoolForm } from './strategy-ui.mjs';
import { outlineBody, sectionRecordBody } from './section-ui.mjs';
import { locateSection, includesProblem, problemReview, sectionRecord, undoSectionRecord, SECTION_RESULTS } from './section-progress.mjs';
import { examKey, examLabels, planLabel, practiceLabel } from './exam-labels.mjs';
import {
  TYPES, today, id, defaultState, validateState, validateKey, markReview, expandNumbers,
  grade, csv, timerElapsed, timerSeconds, escape as e,
} from './core.mjs';
import { pages, chrome, home, practice, library, books, filteredBooks, analytics, review, reportText } from './views.mjs';
import {
  practiceForm, bookForm, bookProgress, reviewForm, planForm, universityForm, settingsForm, targetsForm,
  autoPicker, autoForm, autoResult, reportForm, timerForm, sessionForm, backupStatus,
} from './forms.mjs';
import { btn, dec, form, input } from './ui.mjs';
import demo from './demo.mjs';
import { importBatch, mergeTemplate, paperSnapshot, validatePaper, paperResult, paperScoreSummary, paperUnitPreview, selectedErrors, paperError, UNIT_SCORING_VERSION } from './paper.mjs';
import { paperTitle, paperPicker, paperOptions, paperForm, paperDetails, readPaperForm, renderPaperReview, showPaperScore, referenceBody } from './paper-ui.mjs';

import { WEEKDAYS, studyStages, studyPlan, runKey, dayLimit } from './study-plan.mjs';
import { scheduleForm, studyPreview } from './study-plan-ui.mjs';

import { morningPlan, recordForecast, plannedExamMinutes, reviseToday, focusReviews, focusReviewDone, planSubject, measuredMinutes, postFocusTime } from './focus.mjs';
import { focusWork, focusSummary, focusTimeField } from './focus-ui.mjs';
import { createKnowledgeCard, markKnowledgeCard, lookupKnowledge } from './knowledge.mjs';
import { knowledgeForm, knowledgeSearchResults } from './knowledge-ui.mjs';

const STORAGE_KEY = 'kagejitsu:state:v1';
const BACKUP_OPERATION_KEY = 'kagejitsu:backup-operation';
const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const toastElement = document.querySelector('#toast');
const flags = { practice:{}, library:{}, analytics:{}, report:{} };
let state = defaultState();
let stored = null;
let readError = false;
let resultDraft, paperDraft, toastTimeout, registration, reloadOnUpdate;
let outlineFilter='';

function readState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    state = raw === null ? defaultState() : validateState(JSON.parse(raw));
    stored = raw;
    readError = false;
  } catch {
    readError = true;
  }
}
readState();
function toast(message) {
  const target = dialog.open ? dialog.querySelector('.dialog-status') : toastElement;
  toastElement.textContent = '';
  target.textContent = message;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { target.textContent = ''; }, 5500);
}
function page() {
  const key=location.hash.slice(1);
  return pages.some(p=>p[0]===key) ? key : 'home';
}
const renderers = { home, practice, library, analytics, review };
function refreshFocus() {
  if (!readError) {
    try {
      const date=today();
      const update=morningPlan(state,date);
      if (update) {
        change(next=>{
          next.focusDay=date;
          next.plans=applyDrafts(update);
        });
        return;
      }
    } catch(error) {
      render();
      toast(error.message);
      return;
    }
  }
  render();
}
function render() {
  const route=page();
  if (state.settings.theme==='system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme=state.settings.theme;
  chrome(route,state,!readError);
  if (registration?.waiting && navigator.serviceWorker.controller) {
    document.querySelector('#topbar .actions').insertAdjacentHTML('afterbegin',btn('更新を適用','update-app'));
  }
  main.innerHTML = (readError ? '<p class="error" role="alert">保存データを読み込めません。設定から、確認済みのJSONバックアップを復元できます。</p>' : '') +
    renderers[route](state,flags[route],TYPES);
}
function modal(title, body) {
  delete dialog.dataset.focusPlan;
  delete dialog.dataset.outlineBook;
  dialog.innerHTML = `<header class="dialog-head spread"><h2 id="dialog-title">${e(title)}</h2>${btn('','close','','icon-only ghost','close')}</header>
    <p class="dialog-status" role="status"></p><div class="dialog-body">${body}</div>`;
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector('.dialog-head button').focus({preventScroll:true});
  dialog.scrollTop=0;
  fitDialogToViewport();
  tick();
}
function fitDialogToViewport() {
  const viewport=window.visualViewport;
  const keyboard=Boolean(dialog.open && viewport && viewport.scale===1 &&
    document.documentElement.clientHeight-viewport.height>120);
  dialog.toggleAttribute('data-keyboard',keyboard);
  if (keyboard) {
    dialog.style.setProperty('--dialog-visible-height',viewport.height+'px');
    dialog.style.setProperty('--dialog-visible-top',viewport.offsetTop+'px');
  }
}
window.visualViewport?.addEventListener('resize',fitDialogToViewport);
window.visualViewport?.addEventListener('scroll',fitDialogToViewport);
function persist(next, { restore=false } = {}) {
  if (readError && !restore) throw Error('保存データを読み込めないため、先にバックアップを復元してください。');
  try {
    if (!restore && localStorage.getItem(STORAGE_KEY) !== stored) throw Error('別の画面でデータが更新されました。この画面を閉じて、もう一度開いてください。');
    const payload=JSON.stringify(next);
    localStorage.setItem(STORAGE_KEY,payload);
    stored=payload;
  } catch (error) {
    if (error.name === 'QuotaExceededError') throw Error('端末の保存容量を超えました。既存の記録は保持されています。設定からJSONを保存できます。');
    if (error.name === 'SecurityError') throw Error('端末に保存できませんでした。ブラウザの保存設定を確認してください。');
    throw error;
  }
  state=next;
  readError=false;
  render();
}
function change(update) {
  const next=structuredClone(state);
  update(next);
  persist(validateState(next));
}
function applyDrafts({kept,replaced,drafts}) {
  if (!replaced.length && !drafts.length) return kept;
  const draftKey=({date,title,reason,minutes,auto})=>JSON.stringify([date,title,reason,minutes,auto]);
  const old=new Map(replaced.map(row=>[draftKey(row),row]));
  const generated=drafts.map(row=>old.get(draftKey(row))??{...row,id:id(),done:false});
  if (generated.length===replaced.length && generated.every((row,i)=>row===replaced[i])) return state.plans;
  return [...kept,...generated];
}

function backupOperation() {
  try {
    const value=Number(localStorage.getItem(BACKUP_OPERATION_KEY));
    return Number.isSafeInteger(value) && value>0 && value<=Date.now() ? value : null;
  } catch { return null; }
}

function finish(message='保存しました。') {
  dialog.close();
  toast(message);
}
const find = (group,key) => state[group].find(r=>r.id===key);
const keyById = key => key===demo.id ? demo : find('keys',key);
function upsert(rows,row) {
  const index=rows.findIndex(r=>r.id===row.id);
  if (index===-1) rows.push(row);
  else rows[index]=row;
}
function newReview(values={}) {
  return { id:id(), title:'', subject:'', number:'', unit:'', bookId:'', practiceId:'', mode:'shared',
    carry:false, step:0, due:'', history:[], ...values };
}
function blankPractice(values={}) {
  return {
    id:id(),created:Date.now(),mode:'common',estimated:false,shortage:false,year:'',unit:'',cause:'',note:'',
    wrong:'',university:'',department:'',method:'',ability:'',stage:'',essay:'',minutes:0,details:[],...values,
  };
}
const splitLines = raw => raw.split(/\r?\n/).filter(s=>s.trim()).map(s=>s.split(/[|｜]/).map(v=>v.trim()));
const requiredNumber = v => v == null || v === '' ? NaN : Number(v);
const reviewMarks = {'mark-x':'×','mark-part':'△','mark-ok':'○'};
function savePractice(next,row,data) {
  if (data?.has('aid')) {
    if (data.get('aid')) row.aid=data.get('aid');
    else delete row.aid;
  }
  upsert(next.practices,row);
  if (row.paper) {
    const missed = new Map(selectedErrors(row.paper).map(item=>[item.key,item]));
    next.reviews = next.reviews.filter(item=>{
      if (item.practiceId!==row.id || item.paperKey===undefined) return true;
      if (missed.delete(item.paperKey)) return true;
      if (item.history.length<=1 && item.step===0 && item.due===markReview({...item,history:[]},'×',item.history[0]?.date??row.date).due && !item.carry) return false;
      item.practiceId='';
      return true;
    });
    for (const [key,item] of missed) {
      const review = newReview({title:row.title,subject:row.subject,mode:row.mode,practiceId:row.id,paperKey:key,
        number:item.number,unit:item.unit});
      next.reviews.push(markReview(review,'×',row.date));
    }
    return;
  }
  const missed = new Set([...expandNumbers(row.wrong),...row.details.filter(d=>d.score<d.max).map(d=>d.number)]);
  for (const item of next.reviews.filter(r=>r.practiceId===row.id)) {
    item.title=row.title; item.subject=row.subject; item.mode=row.mode;
    if (!missed.has(item.number)) item.practiceId='';
    else missed.delete(item.number);
  }
  for (const number of missed) {
    const detail=row.details.find(d=>d.number===number);
    const item=newReview({title:row.title,subject:row.subject,number,unit:detail?.unit||row.unit,mode:row.mode,practiceId:row.id});
    next.reviews.push(markReview(item,detail && detail.score>0 ? '△' : '×',row.date));
  }
}
function download(name, content, type) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const a=document.createElement('a');
  a.href=url; a.download=name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function confirmDelete(group,key) {
  if (!window.confirm(group==='books'?'教材と節・問題の進捗や復習履歴を削除しますか？':'この記録を削除しますか？')) return false;
  change(next=>{
    next[group] = next[group].filter(r=>r.id!==key);
    if (group==='books') {
      if (next.sectionProgress) next.sectionProgress=next.sectionProgress.filter(r=>r.bookId!==key);
      next.reviews=next.reviews.filter(r=>r.bookId!==key);
      next.books.forEach(r=>{ if (r.linked===key) r.linked=''; });
    }
    if (group==='plans' && next.timer?.planId===key) delete next.timer.planId;
    if (group==='practices') next.reviews.forEach(r=>{ if (r.practiceId===key) r.practiceId=''; });
  });
  toast('削除しました。');
  return true;
}
function batchModal(kind) {
  const template = kind==='practice-templates';
  const file = template ? 'practice-templates.json' : 'reference-books.json';
  modal(template?'演習テンプレートを読み込む':'参考書の目次を読み込む',form('batch-import',
    `<p>複数件を含むJSONを端末内に読み込みます。 <a href="./templates/${file}" download>形式見本（架空）</a></p>
    <label>JSONファイル<input name="file" type="file" accept=".json,application/json" required></label>`,
    {id:kind,submit:'読み込む'}));
}
function openPaper(template, paper, row, plan, practiceDate) {
  paperDraft = {
    template, paper, plan,
    expanded: paper.confirmed || paper.missed.length > 0 || paper.scores.some(score => score !== null) ||
      Object.keys(paper.unitScoring?.marks??{}).length>0 || Object.keys(paper.unitScoring?.remainders??{}).length>0,
    scores: paper.scores.slice(), missed: new Set(paper.missed), confirmed: paper.confirmed,
    unitMarks:{...paper.unitScoring?.marks}, remainders:{...paper.unitScoring?.remainders},
    sectionSums:new Set(paper.unitScoring?.sections), totalSum:paper.unitScoring?.total===true,
  };
  const labels=examLabels(state);
  const entry=labels.get(examKey(paper.templateId,paper.round));
  modal(row?practiceLabel(row,labels):entry?.label??paperTitle(template,paper.round),paperForm(template,paper,row,plan,entry,practiceDate));
  renderPaperDetails(dialog.querySelector('[data-form="paper"]'));
}
function openTemplate(key, plan, practiceDate) {
  const [templateId,round] = key.split(':');
  const template = find('practiceTemplates',templateId);
  const run = template?.runs.find(r=>r.round===Number(round));
  if (!run) throw Error('教材・試験回が見つかりません。テンプレートを確認してください。');
  openPaper({...template,source:run.source??template.source},{...paperSnapshot(template,run),unitScoring:{version:UNIT_SCORING_VERSION},selected:[],scores:run.sections.map(()=>null),
    missed:[],confirmed:false,manualScore:null},undefined,plan,practiceDate);
}
function renderPaperDetails(target) {
  const draft = paperDraft;
  for (const field of target.querySelectorAll('[data-section-score]')) {
    draft.scores[Number(field.dataset.sectionScore)] = field.hasAttribute('data-auto-score') ? '' : field.value;
  }
  for (const mark of target.querySelectorAll('[name="missed"]')) {
    if (mark.checked) draft.missed.add(mark.value);
    else draft.missed.delete(mark.value);
  }
  for (const field of target.querySelectorAll('[data-unit-score]')) draft.unitMarks[field.dataset.unitScore]=field.value;
  for (const field of target.querySelectorAll('[data-remainder-score]')) draft.remainders[field.dataset.remainderScore]=field.value;
  for (const field of target.querySelectorAll('[name="section-sum"]')) {
    if (field.checked) draft.sectionSums.add(field.value);
    else draft.sectionSums.delete(field.value);
  }
  const totalSum=target.querySelector('[name="total-sum"]');
  if (totalSum) draft.totalSum=totalSum.checked;
  const paper = readPaperForm(target, draft.paper);
  const details = target.querySelector('#paper-details');
  if (draft.expanded) {
    const result = paperResult(paper);
    details.innerHTML = result ? paperDetails(draft.template,paper,result,draft) :
      '<p class="muted">選択問題を指定の数だけ選ぶと、記録する大問の詳細が表示されます。</p>';
  } else {
    details.innerHTML = btn('丸つけ後の詳細を表示','paper-reveal');
  }
  updatePaper(target);
}
function updatePaper(target) {
  const paper = readPaperForm(target, paperDraft.paper);
  const result = paperResult(paper);
  const review = paperScoreSummary(paper,result);
  const output = target.querySelector('#paper-score');
  const total=target.elements.manual;
  total.max = result?.max ?? 1000000;
  const automatic=result?.autoTotal ?? null;
  showPaperScore(total,automatic,'');
  const limit=target.querySelector('#paper-max');
  const caption=result ? '/ '+dec(result.max)+'点' : '選択後に確定';
  if (limit.textContent!==caption) limit.textContent=caption;
  let warning=true;
  let message='各組で指定された数の大問を選んでください。';
  if (result) {
    let unitConflict=false;
    const missed=new Set(paper.missed);
    for (const field of target.querySelectorAll('[data-section-score]')) {
      const i=Number(field.dataset.sectionScore);
      const preview=result.previewScores[i];
      const maximum=paper.sections[i].points;
      const allocation=result.allocations[i];
      const calculated=paper.scores[i]===null ? result.sectionScores[i] :
        paper.confirmed && (!allocation || allocation.accepted) ? preview : null;
      const row=review.sections.find(item=>item.i===i);
      const hint=row.kind==='reference' ? '参考点 '+dec(row.score)+'点' :
        row.kind==='range' && row.knownMax>0 ? '参考範囲 '+dec(row.low)+'〜'+dec(row.high)+'点' :
        preview!==null && (!paper.confirmed || allocation?.needsConfirmation && !allocation.accepted) ?
        '仮得点 '+dec(preview)+'点 · 失点 '+dec(maximum-preview)+'点' :
        preview===null ? (allocation?.canSum ? '未入力の採点単位があります' : '配点から算出できません') : '';
      showPaperScore(field,calculated,hint,calculated===null ? undefined : '自動入力 · 失点 '+dec(maximum-calculated)+'点');
      const section=field.closest('fieldset');
      const sectionStatus=section.querySelector('[data-section-result]');
      const sectionCaption=row.conflict ? '不一致' : row.score!==undefined ? dec(row.score)+' / '+dec(maximum)+'点' :
        paper.confirmed?'要確認':'未確定';
      sectionStatus.textContent=sectionCaption;
      sectionStatus.classList.toggle('bad',row.conflict || (paper.confirmed && row.score===undefined));
      for (const label of section.querySelectorAll('[data-unit-result]')) {
        const j=Number(label.dataset.unitResult);
        const unit=allocation.units[j];
        const max=paper.sections[i].questions[j].points;
        const caption=unit.conflictingMark ?
          '手入力 '+dec(unit.score)+'点 · 計算 '+dec(unit.checkedScore)+'点と不一致' :
          (unit.mark!==null?'手入力 ':!paper.confirmed || unit.score===null?'仮 ':'')+
          dec(paperUnitPreview(unit,missed))+' / '+dec(max)+'点';
        unitConflict ||= unit.conflictingMark;
        label.classList.toggle('bad',unit.conflictingMark);
        if (label.textContent!==caption) label.textContent=caption;
        label.nextElementSibling.hidden=unit.mode!=='manual' || unit.mark!==null;
      }
    }
    for (const field of target.querySelectorAll('[data-unit-score],[data-remainder-score]')) showPaperScore(field,null,'');
    if (target.querySelector('input:invalid[type="number"]')) {
      message='配点の範囲内で入力してください（小数は2桁まで）。';
    } else if (result.conflictingConfirmation) {
      message='得点と誤答の記録に差があります。誤答の選択を確認してください。';
    } else if (result.totalConflict) {
      message='大問の合計は '+dec(result.autoTotal)+'点です。自己採点の総合点を保存します。';
    } else if (result.sectionConflicts.length || unitConflict) {
      message='チェックからの計算値と手入力の得点が異なります。手入力を保存します。';
    } else if (paper.confirmed && result.score===null) {
      message=paper.unverified || paper.totalAdditive===false ? '自己採点の総合点を入力できます。' :
        result.subtotal!==null && result.needsTotalConfirmation ? '総合点への合算を確認するか、自己採点の総合点を入力してください。' :
        '空欄の採点単位や大問、または自己採点の総合点を入力できます。';
    } else {
      warning=Boolean(paper.unverified);
      message='';
    }
    if (paper.unverified) message=[message,'配点未確認'].filter(Boolean).join(' · ');
  }
  output.classList.toggle('bad',warning);
  if (output.value !== message) output.value = message;
  renderPaperReview(target,review,paperDraft.expanded,paper.unverified);
}
function revealPaperScore(field) {
  const details=field.closest('.paper-section-edit');
  if (details) details.open=true;
}
function focusPaperScore(name) {
  const field=dialog.querySelector('[data-form="paper"]').elements.namedItem(name);
  if (!field) return;
  revealPaperScore(field);
  field.focus();
}
function importModal(type) {
  const backup=type==='import';
  modal(backup?'バックアップを復元':'正答データを読み込む',form(type,
    (backup ? '<p>復元すると、この端末の全記録・設定を置き換えます。</p>' :
      '<p>確認済みの正答と配点を記入したJSONを選択してください。 <a href="./templates/answer-key.json" download>形式見本（架空）</a></p>')+
    '<label>JSONファイル<input name="file" type="file" accept=".json,application/json" required></label>',{submit:backup?'内容を確認して復元':'読み込む'}));
}
function focusPlan(key, source=state) {
  const plan=source.plans.find(p=>p.id===key);
  if (!plan || plan.done) throw Error('この学習予定は既に完了したか、見つかりません。');
  return plan;
}
function openFocus(key,options) {
  const plan=focusPlan(key);
  modal('学習中',focusWork(state,plan,options));
  dialog.dataset.focusPlan=key;
}
function pauseFocus(key) {
  if (state.timer?.planId===key && state.timer.started!==null) {
    change(next=>{ next.timer={...state.timer,elapsed:timerElapsed(state.timer),started:null}; });
  }
}
function completeFocus(next,key,minutes,note,subject,sessionId=id()) {
  const plan=focusPlan(key,next);
  postFocusTime(next,plan,minutes,sessionId,today(),subject);
  plan.done=true;
  plan.completedNote=note;
  plan.completedOn=today();
}
function showProgress(key,minutes) {
  modal('学習結果',focusSummary(state,find('plans',key),minutes));
}
function showOutline(bookId) {
  const book=find('books',bookId);
  if (!book?.outline) throw Error('参考書の目次が見つかりません。');
  modal(book.title,outlineBody(state,book,outlineFilter));
  dialog.dataset.outlineBook=book.id;
}
function openSection(bookId,sectionId,options) {
  const target=locateSection(state,bookId,sectionId);
  if (!target) throw Error('参考書の節が見つかりません。');
  modal(target.section.title,sectionRecordBody(state,target,options));
}
function showSectionProblems(bookId,sectionId,offset) {
  const planId=dialog.dataset.focusPlan;
  const fields=['focusMinutes','sectionNote'].map(name=>[name,dialog.querySelector(`[name="${name}"]`)?.value??'']);
  const options={offset,showProblems:true};
  if (planId) openFocus(planId,options);
  else openSection(bookId,sectionId,options);
  for (const [name,value] of fields) {
    const field=dialog.querySelector(`[name="${name}"]`);
    if (field && value) { field.value=value; field.closest('details').open=true; }
  }
}

function deleteStrategyEntry(group,key) {
  if (!window.confirm('この学習戦略の設定を削除しますか？')) return;
  change(next=>{
    const strategy=next.settings.strategy??emptyStrategy();
    strategy[group]=strategy[group].filter(row=>row.id!==key);
    next.settings.strategy=strategy;
  });
  actions['study-strategy']();
}

function saveStrategyEntry(group,row) {
  change(next=>{
    const strategy=next.settings.strategy??emptyStrategy();
    upsert(strategy[group],row);
    next.settings.strategy=strategy;
  });
  actions['study-strategy']();
  toast('学習戦略を保存しました。');
}

const actions = {
  close:()=>dialog.close(),
  'focus-start':key=>{
    const plan=focusPlan(key);
    if (plan.startedAt===undefined || plan.deferredOn) change(next=>{
      const chosen=focusPlan(key,next);
      chosen.startedAt ??= Date.now();
      delete chosen.deferredOn;
    });
    openFocus(key);
  },
  'focus-exam-clock':key=>actions['focus-clock'](key,{countdown:true}),
  'focus-clock':(key,{countdown}={})=>{
    const plan=focusPlan(key);
    if (state.timer && state.timer.planId!==key) throw Error('別の学習を計測中です。');
    const now=Date.now();
    const examMinutes=countdown ? plannedExamMinutes(state,plan) : 0;
    if (state.timer?.limit && timerElapsed(state.timer,now)>=state.timer.limit) return;
    change(next=>{
      const existing=state.timer;
      next.timer=existing ? {...existing,elapsed:timerElapsed(existing,now),started:existing.started===null?now:null} :
        {planId:key,subject:planSubject(plan,state),date:today(now),limit:examMinutes*60000,elapsed:0,started:now};
    });
    openFocus(key);
  },
  'focus-pause':key=>{ pauseFocus(key); dialog.close(); },
  'focus-defer':key=>{
    change(next=>{
      const plan=focusPlan(key,next);
      if (next.timer?.planId===key) postFocusTime(next,plan,measuredMinutes(next.timer),id());
      plan.deferredOn=today();
    });
    dialog.close();
    toast('課題を後回しにしました。計画から再開できます。');
  },
  'focus-record':key=>{
    const plan=focusPlan(key);
    const run=plan.auto?.run;
    pauseFocus(key);
    if (run && state.practiceTemplates.some(t=>t.id===run.templateId && t.runs.some(r=>r.round===run.round))) {
      openTemplate(runKey(run.templateId,run.round),plan);
    } else {
      const book=find('books',plan.auto?.bookId);
      modal('演習結果を記録',practiceForm(state,{subject:plan.auto?.subject,
        ...(book && {title:book.title,type:'その他',unit:plan.auto.unit??''})}));
    }
    const target=dialog.querySelector('form');
    target.querySelector('#paper-review, :scope > .actions').insertAdjacentHTML('beforebegin',focusTimeField(state,plan)+
      '<div class="actions">'+btn('学習に戻る','focus-start',key,'ghost')+'</div>');
    target.insertAdjacentHTML('beforeend',`<input type="hidden" name="focusPlan" value="${e(key)}">`);
  },
  'focus-revise':()=>{
    modal('今日の残りを調整',form('focus-preview',
      input('今日の学習上限（分）','limit',dayLimit(state.settings,today()),'number','required min="0" max="720"')+
      '<p><small>休憩・食事・睡眠を除いた時間を指定してください。変更を確認してから反映できます。</small></p>', {submit:'変更案を見る'}));
  },
  settings:()=>modal('設定',settingsForm(state,backupOperation())),
  practice:k=>{
    const row=find('practices',k);
    if (row?.paper) openPaper(row,row.paper,row);
    else modal(k?'演習記録を編集':'演習を記録',practiceForm(state,row));
  },
  'paper-pick':()=>modal('テンプレートから記録',paperPicker(state)),
  'paper-reveal':()=>{
    paperDraft.expanded = true;
    const target = dialog.querySelector('[data-form="paper"]');
    renderPaperDetails(target);
    target.querySelector('#paper-details').focus();
  },
  'paper-edit-section':key=>focusPaperScore('section'+key),
  'paper-edit-unit':key=>focusPaperScore('unit-'+key),
  'paper-use-reference':()=>{
    const target=dialog.querySelector('[data-form="paper"]');
    if (target.querySelector('input:invalid[type="number"]')) return;
    const paper=readPaperForm(target,paperDraft.paper);
    const review=paperScoreSummary(paper,paperResult(paper));
    if (review?.total.kind!=='reference') return;
    const field=target.elements.manual;
    field.removeAttribute('data-auto-score');
    field.value=review.total.score;
    updatePaper(target);
    target.querySelector('#paper-review-total').focus({preventScroll:true});
  },
  'template-import':()=>batchModal('practice-templates'),
  'outline-import':()=>batchModal('reference-books'),
  outline:k=>{ outlineFilter=''; showOutline(k); },
  'outline-back':k=>showOutline(k),
  'section-open':(k,data)=>openSection(k,data.section),
  'section-problems':(k,data)=>showSectionProblems(k,data.section,Number(data.offset)),
  'section-mark':(k,data)=>{
    const planId=dialog.dataset.focusPlan;
    const plan=planId && focusPlan(planId);
    if (plan && (plan.auto?.bookId!==k || plan.auto?.sectionId!==data.section)) throw Error('計画の対象を確認してください。');
    const field=dialog.querySelector('.section-record [name="focusMinutes"]');
    if (!field.reportValidity()) return;
    const raw=field.value;
    const minutes=raw!=='' ? Number(raw) : plan && state.timer?.planId===planId ? measuredMinutes(state.timer) : 0;
    const note=dialog.querySelector('.section-record [name="sectionNote"]').value.trim();
    const recordId=id();
    change(next=>{
      const target=locateSection(next,k,data.section);
      if (!target) throw Error('参考書の節が見つかりません。');
      sectionRecord(next,target,{id:recordId,date:today(),result:data.result,note,planId});
      if (plan) completeFocus(next,planId,minutes,'節の記録 '+SECTION_RESULTS[data.result],target.book.subject,recordId);
      else if (minutes>0) next.sessions.push({id:recordId,date:today(),minutes,subject:target.book.subject});
    });
    if (plan) showProgress(planId,minutes);
    else { openSection(k,data.section); toast('節の学習を記録しました。'); }
  },
  'section-undo':(k,data)=>{
    const entry=state.sectionProgress?.find(r=>r.id===data.entry && r.bookId===k && r.sectionId===data.section);
    if (!entry) return;
    change(next=>undoSectionRecord(next,entry));
    if (entry.planId && state.plans.some(p=>p.id===entry.planId && !p.done)) openFocus(entry.planId);
    else openSection(k,data.section);
    toast('直前の記録を取り消しました。');
  },
  book:k=>modal(k?'教材を編集':'教材を登録',bookForm(state,find('books',k))),
  'book-progress': k=>modal(find('books',k).title,bookProgress(state,find('books',k))),
  'book-weak':k=>modal(find('books',k).title,bookProgress(state,find('books',k),true)),
  'review-edit':k=>{
    const review=find('reviews',k);
    const paper=find('practices',review?.practiceId)?.paper;
    const references=paper && paperError(paper,review.paperKey)?.references;
    modal(k?'復習の詳細':'復習問題を追加',referenceBody(state,references)+reviewForm(state,review));
  },
  plan:k=>modal(k?'学習計画を編集':'学習計画を追加',planForm(find('plans',k))),
  university:k=>modal(k?'志望校を編集':'志望校を追加',universityForm(find('universities',k))),
  targets:()=>modal('科目別の目標得点率',targetsForm(state)),
  'toggle-plan':k=>change(next=>{
    if (next.timer?.planId===k) throw Error('計測中の予定は、学習画面から結果を記録してください。');
    const p=next.plans.find(r=>r.id===k);
    if (p.done && p.completedNote) throw Error('記録済みの結果は演習・復習から確認できます。再演習は別の予定として記録してください。');
    p.done=!p.done;
  }),
  'reserve-run':()=>{
    const key=dialog.querySelector('[name="run"]')?.value;
    if (!key) return;
    const reserved = new Set(state.settings.reservedRuns ?? []);
    const removed = reserved.delete(key);
    if (!removed) reserved.add(key);
    change(next=>{ next.settings.reservedRuns=[...reserved]; });
    const formElement=dialog.querySelector('[data-form="paper-open"]');
    modal('テンプレートから記録',paperPicker(state,key,formElement.elements['paper-query'].value,formElement.elements['paper-status'].value));
    toast(removed?'直前用の確保を解除しました。':'本番直前用に確保しました。');
  },
  'study-strategy':()=>modal('学習戦略',strategyView(state)),
  'priority-edit':key=>modal('科目の優先指定',priorityForm(state,state.settings.strategy?.priorities.find(row=>row.id===key))),
  'school-edit':key=>modal('学校の演習予定',schoolForm(state,state.settings.strategy?.school.find(row=>row.id===key))),
  'priority-delete':key=>deleteStrategyEntry('priorities',key),
  'school-delete':key=>deleteStrategyEntry('school',key),
  'strategy-export':()=>download(`kagejitsu-strategy-${today()}.json`,JSON.stringify(state.settings.strategy??emptyStrategy(),null,2),'application/json'),
  'strategy-import':()=>modal('学習戦略を読み込む',form('strategy-import',
    '<p>現在の科目優先指定と学校演習の日程を置き換えます。演習や復習の記録は保持されます。</p>'+
    '<label>戦略JSONファイル<input name="file" type="file" accept=".json,application/json" required></label>',{submit:'確認して読み込む'})),
  'school-record':key=>{
    const event=state.settings.strategy?.school.find(row=>row.id===key);
    if (!event || event.date>today()) return;
    const template=schoolMaterial(state,event);
    if (template && event.round!==undefined) return openTemplate(runKey(template.id,event.round),undefined,event.date);
    const mode=template?.mode??(event.category==='大学別過去問'?'secondary':
      ['共通テスト過去問','共通テスト追試験',PREDICTION_BOOK].includes(event.category)?'common':state.settings.mode);
    modal('学校演習の結果を記録',practiceForm(state,{date:event.date,subject:event.subject,type:event.category,
      title:template?.title??'学校演習（'+event.category+'）',mode}));
  },
  'study-settings':()=>modal('学習時間と段階の設定',scheduleForm(state)),
  'study-preview':()=>modal('今日から7日後までの学習計画',studyPreview(state)),
  'plan-practice':key=>{
    const plan=find('plans',key);
    if (plan.startedAt!==undefined || state.timer?.planId===key) return actions['focus-record'](key);
    const {templateId,round}=plan.auto.run;
    openTemplate(runKey(templateId,round),plan);
  },
  'plan-reviews':key=>{
    const related=find('plans',key).auto.reviewIds.map(id=>find('reviews',id)).filter(Boolean);
    modal('計画の復習対象',related.length ? related.map(row=>`<div class="row"><span>${e(row.title)} · ${e(row.number)}</span>${btn('詳細','review-edit',row.id)}</div>`).join('') :
      '<p class="muted">登録済みの復習対象はありません。</p>');
  },
  'plan-time':key=>{
    const plan=find('plans',key);
    modal('計画の学習時間を記録',sessionForm(state,{date:plan.date,subject:plan.auto?.subject,planId:key}));
  },
  'book-mark':(k,data)=>{
    const book=find('books',k);
    const target=data.section ? locateSection(state,k,data.section) : undefined;
    if (data.section ? !target || !includesProblem(target.section.problems,data.number) : !book?.numbers.includes(data.number))
      throw Error('登録済みの問題番号を確認してください。');
    const old=problemReview(state,book,data.number,data.section);
    const title=target ? `${book.title} · ${target.chapter.title} · ${target.section.title}`.slice(0,200) : book.title;
    const item=old ? (target && !old.sectionId ? {...old,sectionId:data.section,title,unit:target.section.unit??book.unit} : old) :
      newReview({bookId:k,title,subject:book.subject,unit:target?.section.unit??book.unit,
        number:data.number,...(target && {sectionId:data.section})});
    const updated=markReview(item,data.result);
    if (dialog.dataset.focusPlan) updated.history.at(-1).planId=dialog.dataset.focusPlan;
    change(next=>upsert(next.reviews,updated));
    if (target) showSectionProblems(k,data.section,Number(data.offset));
    else modal(book.title,bookProgress(state,book,data.weak==='true'));
    [...dialog.querySelectorAll('[data-action="book-mark"]')].find(b=>b.dataset.number===data.number&&b.dataset.result===data.result)?.focus();
    toast('問題の進捗を記録しました。');
  },
  auto:()=>modal('自動採点',autoPicker(state,demo)),
  'auto-key':k=>modal('解答を入力',autoForm(keyById(k))),
  report:()=>modal('ChatGPT用レポート',reportForm(state,flags.report)),
  'copy-report':async()=>{
    const text=dialog.querySelector('#report-result');
    try {
      await navigator.clipboard.writeText(text.value);
      toast('レポートをコピーしました。');
    } catch {
      text.focus(); text.select();
      if (document.execCommand('copy')) toast('レポートをコピーしました。');
      else toast('テキストを選択しました。端末のコピー操作を使ってください。');
    }
  },
  export:()=>{
    download(`kagejitsu-${today()}.json`,JSON.stringify(state),'application/json');
    try {
      localStorage.setItem(BACKUP_OPERATION_KEY,String(Date.now()));
      const status=dialog.querySelector('#backup-operation-status');
      if (status) status.textContent=backupStatus(backupOperation());
    } catch {
      toast('JSONの出力操作日時をこの端末に記録できませんでした。保存先を確認してください。');
    }
  },
  csv:()=>download(`kagejitsu-${today()}.csv`,csv(state.practices),'text/csv;charset=utf-8'),
  import:()=>importModal('import'),
  'key-import':()=>importModal('key-import'),
  timer:k=>{
    if (state.timer?.planId) openFocus(state.timer.planId);
    else modal('学習タイマー',timerForm(state,k==='exam'));
  },
  'timer-toggle':()=>{
    const t=state.timer;
    const now=Date.now();
    if (t.limit && timerElapsed(t,now)>=t.limit) return;
    change(next=>{ next.timer={...t,elapsed:timerElapsed(t,now),started:t.started===null?now:null}; });
    actions.timer();
  },
  'timer-finish':()=>{
    const timer=state.timer;
    if (timer.started!==null) {
      const elapsed=timerElapsed(timer);
      change(next=>{ next.timer={...timer,elapsed,started:null}; });
    }
    modal('学習時間を確認',sessionForm(state,{subject:timer.subject,date:timer.date,minutes:Math.max(.01,Math.min(1440,Math.round(state.timer.elapsed/600)/100)),finish:true}));
  },
  'timer-discard':()=>{
    if (window.confirm('計測中のタイマーを破棄しますか？')) {
      change(next=>{ next.timer=null; });
      actions.timer();
    }
  },
  session:k=>modal('学習時間を記録',sessionForm(state,find('sessions',k))),
  'knowledge-edit':(k,data={})=>modal(k?'暗記カードを編集':'暗記カードを追加',knowledgeForm(state,k?find('knowledgeCards',k):{front:data.front??'',back:data.back??data.definition??'',definition:data.definition??data.back??'',formula:data.formula??'',subject:data.subject??'その他',source:data.source??''})),
  'knowledge-from-search':(k,data)=>actions['knowledge-edit']('',data),
  'update-app':()=>{
    if (dialog.open) throw Error('入力を保存して閉じてから更新してください。');
    reloadOnUpdate=true;
    registration?.waiting?.postMessage('ACTIVATE_UPDATE');
  },
};
for (const [action,rating] of Object.entries({'knowledge-again':'again','knowledge-hard':'hard','knowledge-good':'good','knowledge-easy':'easy'})) actions[action]=k=>{const card=(state.knowledgeCards??[]).find(row=>row.id===k);if(!card)throw Error('暗記カードが見つかりません。');change(next=>{next.knowledgeCards??=[];upsert(next.knowledgeCards,markKnowledgeCard(card,rating));});toast('暗記カードの復習結果を記録しました。');};
for (const [action,mark] of Object.entries(reviewMarks)) actions[action]=k=>{
  change(next=>upsert(next.reviews,markReview(find('reviews',k),mark)));
  toast('復習結果を記録しました。');
};
for (const [action,group] of Object.entries({
  practice:'practices',book:'books',review:'reviews',knowledge:'knowledgeCards',plan:'plans',university:'universities',key:'keys',session:'sessions',
})) actions['delete-'+action]=k=>{
  if (confirmDelete(group,k) && dialog.open) {
    if (group==='keys') actions.auto();
    else if (group==='sessions') actions.timer();
    else dialog.close();
  }
};

for (const [action,result] of Object.entries({'focus-x':'×','focus-part':'△','focus-ok':'○'})) {
  actions[action]=key=>{
    const plan=focusPlan(dialog.dataset.focusPlan);
    if (!plan.auto?.reviewIds?.includes(key)) return;
    change(next=>{
      const row=next.reviews.find(r=>r.id===key);
      if (!row || focusReviewDone(row,plan)) return;
      const marked=markReview(row,result);
      marked.history.at(-1).planId=plan.id;
      upsert(next.reviews,marked);
    });
    openFocus(plan.id);
    toast('復習結果を記録しました。');
  };
}
const focusMinutes = (data,key) => {
  const raw=data.get('focusMinutes');
  return raw!==null && raw!=='' ? Number(raw) :
    key && state.timer?.planId===key ? measuredMinutes(state.timer) : 0;
};

const strings = (data,keys) => Object.fromEntries(keys.split(' ').map(key=>[key,data.get(key)?.trim()??'']));
const number = (data,key) => requiredNumber(data.get(key));
const parseWeights = raw => splitLines(raw).map(([subject,rawMax,points,...extra])=>{
  if (extra.length) throw Error('配点は「科目｜元の満点｜換算満点」で入力してください。');
  return {subject,rawMax:requiredNumber(rawMax),points:requiredNumber(points)};
});
const submissions = {
  'focus-preview':data=>{
    const date=today();
    const limit=number(data,'limit');
    const settings={...state.settings,focusLimit:{date,minutes:limit}};
    const {replaced,drafts}=reviseToday({...state,settings},date);
    const labels=examLabels(state);
    modal('残りの計画を確認',form('focus-revise',
      `<input type="hidden" name="date" value="${date}"><input type="hidden" name="limit" value="${limit}">
      <p>今日の上限 ${limit} 分。未着手の自動予定 ${replaced.length} 件を見直します。完了・着手・手動・固定の予定と実績は保持します。</p>`+
      (drafts.length ? drafts.map(p=>`<div class="row"><strong>${e(planLabel(p,labels))}</strong><small>${p.minutes}分</small></div>`).join('') :
        '<p>調整案に追加する課題はありません。</p>'), {submit:'変更を反映'}));
  },
  'focus-revise':data=>{
    const date=today();
    if (data.get('date')!==date) throw Error('日付が変わりました。調整案をもう一度開いてください。');
    change(next=>{
      next.settings.focusLimit={date,minutes:number(data,'limit')};
      next.plans=applyDrafts(reviseToday(next,date));
      next.focusDay=date;
    });
    finish('今日の残りの計画を更新しました。');
    refreshFocus();
  },
  'focus-finish':(data,key)=>{
    const plan=focusPlan(key);
    if (focusReviews(state,plan).some(r=>!focusReviewDone(r,plan))) throw Error('復習結果を記録してください。');
    const result=data.get('result');
    const note=['○','△','×'].includes(result)?'手応え '+result:
      plan.auto?.kind==='review'?`復習 ${focusReviews(state,plan).length} 問を記録`:'学習を完了';
    const minutes=focusMinutes(data,key);
    change(next=>completeFocus(next,key,minutes,note));
    showProgress(key,minutes);
  },
  'batch-import':async(data,kind,formElement)=>{
    const values=importBatch(await readJSON(data,formElement),kind);
    const templates=kind==='practice-templates';
    const existing=templates ? state.practiceTemplates : state.books.filter(b=>b.outline).map(b=>b.outline);
    const previous = new Map(existing.map(item=>[item.id,item]));
    const replacements=values.filter(item=>previous.has(item.id)).length;
    const merged=templates ? values.map(item=>mergeTemplate(previous.get(item.id),item)) : values;
    if (replacements && !window.confirm(`同じIDの ${replacements} 件の定義を更新しますか？ 過去の演習・復習記録と、ファイルに含まれない試験回は保持されます。`)) return;
    change(next=>{
      if (templates) for (const item of merged) upsert(next.practiceTemplates,item);
      else for (const outline of values) {
        const old=next.books.find(book=>book.outline?.id===outline.id);
        upsert(next.books,{
          id:id(),unit:'',pages:'',linked:'',numbers:[],...old,
          title:outline.title,subject:outline.subject,edition:outline.edition??'',outline,
        });
      }
    });
    if (templates) {
      actions['paper-pick']();
      toast(`${values.length} 件の教材を読み込みました。`);
    } else finish(`${values.length} 件の目次を読み込みました。`);
  },
  'priority-edit':(data,key)=>{
    const row={id:key||id(),...strings(data,'subject level start end')};
    if (!row.start) delete row.start;
    if (!row.end) delete row.end;
    saveStrategyEntry('priorities',row);
  },
  'school-edit':(data,key)=>{
    const row={id:key||id(),...strings(data,'subject category date')};
    const [templateId,round]=(data.get('material')??'').split(':');
    if (templateId) {
      row.templateId=templateId;
      if (round!=='all') row.round=Number(round);
      if (row.category!==PREDICTION_BOOK) throw Error('予想問題集の予定でのみ、事前の自動選定を制限できます。');
      const template=find('practiceTemplates',templateId);
      if (template && !schoolMaterial(state,row)) throw Error('同じ科目の予想問題集・試験回を選んでください。');
    }
    saveStrategyEntry('school',row);
  },
  'strategy-import':async(data,_,formElement)=>{
    const strategy=validateStrategy(await readJSON(data,formElement));
    if (!window.confirm(`優先指定 ${strategy.priorities.length} 件と学校演習 ${strategy.school.length} 件で現在の戦略を置き換えますか？`)) return;
    change(next=>{ next.settings.strategy=strategy; });
    actions['study-strategy']();
    toast('学習戦略を読み込みました。');
  },
  'study-settings':data=>{
    change(next=>{
      next.settings.focusAuto=data.has('focusAuto');
      next.settings.weeklyMinutes=WEEKDAYS.map((_,i)=>number(data,'weekday'+i));
      next.settings.stages=studyStages(state).map((_,i)=>({start:data.get('start'+i),focus:data.get('focus'+i)}));
    });
    finish('学習時間と段階を保存しました。');
    refreshFocus();
  },
  'study-apply':()=>{
    const date=today();
    const {kept,replaced,days}=studyPlan(state,date);
    const drafts=days.flatMap(day=>day.rows);
    change(next=>{
      next.plans=applyDrafts({kept,replaced,drafts});
      next.focusDay=date;
      recordForecast(next,date);
    });
    finish(`自動予定 ${drafts.length} 件を反映しました。`);
  },
  'paper-open':data=>openTemplate(data.get('run')),
  paper:(data,k,target)=>{
    const {template,paper:snapshot,plan}=paperDraft;
    const paper=validatePaper(readPaperForm(target,snapshot));
    const {score,max}=paperResult(paper);
    if (score===null && !paper.confirmed && !paper.missed.length && paper.scores.every(value=>value===null) &&
        !Object.keys(paper.unitScoring?.marks??{}).length && !Object.keys(paper.unitScoring?.remainders??{}).length) {
      throw Error('得点・誤答を入力するか、全問の丸つけ完了を確認してください。');
    }
    const key=data.get('focusPlan');
    const minutes=focusMinutes(data,key);
    const row=blankPractice({
      ...(plan && {planId:plan.id}),
      mode:template.mode, type:template.type, title:paperTitle(template,paper.round), subject:template.subject, year:String(template.year),
      ...find('practices',k), ...strings(data,'date attempt'), score,max,paper,
    });
    change(next=>{
      savePractice(next,row,data);
      if (key) completeFocus(next,key,minutes,score===null?'得点未入力':`${score} / ${max} 点`,row.subject);
      else if (plan) next.plans.find(item=>item.id===plan.id).done=true;
    });
    if (key) return showProgress(key,minutes);
    finish(score===null?'得点未入力で保存しました。':'保存しました。');
  },
  practice:(data,k)=>{
    const values=strings(data,'date mode type subject title year attempt unit cause note wrong university department method ability stage essay');
    const details=splitLines(data.get('details')).map(([number,score,max,unit='',...extra])=>{
      if (extra.length) throw Error('問題別得点は「番号｜得点｜満点｜単元」で入力してください。');
      return {number,score:requiredNumber(score),max:requiredNumber(max),unit};
    });
    if (number(data,'score')>number(data,'max')) throw Error('得点を満点以下にしてください。');
    if (values.mode==='common') Object.assign(values,{university:'',department:'',method:'',ability:'',stage:'',essay:''});
    const key=data.get('focusPlan');
    const minutes=focusMinutes(data,key);
    const row=blankPractice({...find('practices',k),...values,...(key && {planId:key}),score:number(data,'score'),max:number(data,'max'),
      estimated:values.mode==='secondary'&&data.has('estimated'),shortage:data.has('shortage'),minutes:Number(data.get('minutes')),details});
    change(next=>{
      savePractice(next,row,data);
      if (key) completeFocus(next,key,minutes,`${row.score} / ${row.max} 点`,row.subject);
    });
    if (key) showProgress(key,minutes);
    else finish();
  },
  book:(data,k)=>{
    const old=find('books',k);
    const row={id:k||id(),...old,...strings(data,'title subject edition unit pages linked'),
      preferred:data.has('preferred'),numbers:[...new Set([...(old?.numbers??[]),...expandNumbers(data.get('numbers'))])]};
    change(next=>{
      upsert(next.books,row);
      for (const item of next.reviews.filter(r=>r.bookId===row.id)) {
        const target=item.sectionId && locateSection(next,row.id,item.sectionId);
        if (!item.sectionId) item.title=row.title;
        else if (target) item.title=`${row.title} · ${target.chapter.title} · ${target.section.title}`.slice(0,200);
        item.subject=row.subject;
        if (item.unit===old?.unit) item.unit=row.unit;
      }
    });
    finish();
  },
  'knowledge-edit':(data,k)=>{const old=(state.knowledgeCards??[]).find(row=>row.id===k);const row={...createKnowledgeCard(),...old,id:k||id(),subject:data.get('subject'),front:data.get('front').trim(),definition:data.get('definition').trim(),formula:data.get('formula').trim(),back:[data.get('definition').trim(),data.get('formula').trim()].filter(Boolean).join('\n\n'),tags:data.get('tags').trim(),source:data.get('source').trim()};if(!row.front||(!row.definition&&!row.formula))throw Error('用語と、意味・定義または公式のどちらかを入力してください。');if(row.source&&!/^https:\/\//i.test(row.source))throw Error('出典URLは https:// から入力してください。');change(next=>{next.knowledgeCards??=[];upsert(next.knowledgeCards,row);});finish('暗記カードを保存しました。');},
  'knowledge-search':async data=>{const q=data.get('query').trim();if(!q)throw Error('検索語を入力してください。');const result=await lookupKnowledge(q);modal('アプリ内検索結果',knowledgeSearchResults(result,q));},
  'review-edit':(data,k)=>{
    const old=find('reviews',k);
    const row=newReview({...old,...strings(data,'title subject number unit mode due'),carry:data.has('carry')});
    if (old?.bookId && row.number!==old.number) throw Error('教材の問題番号は変更できません。');
    if (row.due && row.step===4) row.step=3;
    change(next=>upsert(next.reviews,row)); finish();
  },
  plan:(data,k)=>{
    const old=find('plans',k);
    const row={...old,id:k||id(),...strings(data,'date title reason'),minutes:number(data,'minutes'),
      done:old?.done??false,locked:data.has('locked')};
    change(next=>upsert(next.plans,row)); finish();
  },
  university:(data,k)=>{
    const row={id:k||id(),...strings(data,'name department method date'),target:data.get('target')===''?null:number(data,'target'),
      weights:parseWeights(data.get('weights')),secondary:parseWeights(data.get('secondary'))};
    change(next=>upsert(next.universities,row)); finish();
  },
  targets:data=>{
    const targets={};
    for (const mode of ['common','secondary']) for (const [subject,value,...extra] of splitLines(data.get(mode))) {
      if (!subject || extra.length || Object.hasOwn(targets,mode+':'+subject)) throw Error('科目名と数値を1行ずつ指定してください。');
      targets[mode+':'+subject]=requiredNumber(value);
    }
    change(next=>{ next.settings.targets=targets; }); finish();
  },
  settings:data=>{
    change(next=>Object.assign(next.settings,strings(data,'theme mode'),{budget:number(data,'budget')}));
    finish('設定を保存しました。');
  },
  subjects:data=>{
    const subjects=splitLines(data.get('subjects')).map(([name,max,minutes,...extra])=>{
      if (extra.length) throw Error('科目・満点・タイマー分数を指定してください。');
      return {name,max:requiredNumber(max),minutes:requiredNumber(minutes)};
    });
    change(next=>{ next.settings.subjects=subjects; }); finish();
  },
  import:async(data,key,formElement)=>{
    const incoming=validateState(await readJSON(data,formElement));
    if (!window.confirm(`演習 ${incoming.practices.length} 件・教材 ${incoming.books.length} 件を含むバックアップで、この端末のデータを上書きしますか？`)) return;
    persist(incoming,{restore:true});
    finish('バックアップを復元しました。');
    refreshFocus();
  },
  'key-import':async(data,keyId,formElement)=>{
    const key=validateKey(await readJSON(data,formElement));
    if (key.id===demo.id) throw Error('このIDは内蔵の架空データ用です。');
    if (find('keys',key.id)&&!window.confirm('同じIDの正答データを上書きしますか？')) return;
    change(next=>upsert(next.keys,key));
    actions.auto(); toast('正答データを登録しました。');
  },
  'auto-open':data=>actions['auto-key'](data.get('key')),
  'auto-grade':(data,k)=>{
    const key=keyById(k);
    const groups=[...new Set(key.questions.map(q=>q.group).filter(Boolean))];
    const answers=Object.fromEntries(key.questions.map((q,i)=>[q.number,data.get('q'+i)]));
    const selected=Object.fromEntries(groups.map((g,i)=>[g,data.get('g'+i)]));
    resultDraft={key,result:grade(key,answers,selected)};
    modal('採点結果',autoResult(key,resultDraft.result));
  },
  'auto-save':(data,k)=>{
    const {key,result}=resultDraft;
    if (k!==key.id) throw Error('再度採点してください。');
    if (key.demo) { actions.auto(); return; }
    const row=blankPractice({answerKeyId:key.id,title:key.title,subject:key.subject,year:String(key.year),type:key.type,
      mode:data.get('mode'),date:data.get('date'),attempt:data.get('attempt'),...result});
    change(next=>savePractice(next,row)); resultDraft=null; finish();
  },
  'timer-start':data=>{
    if (state.timer) throw Error('計測中のタイマーを終了してください。');
    const now=Date.now();
    change(next=>{ next.timer={subject:data.get('subject').trim(),date:today(now),limit:data.get('kind')==='countdown'?number(data,'minutes')*60000:0,elapsed:0,started:now}; });
    actions.timer();
  },
  session:(data,k)=>{
    const row={id:k||id(),...strings(data,'subject date'),minutes:number(data,'minutes')};
    if (data.get('activity')) row.activity=data.get('activity');
    const planId=data.get('planId');
    if (planId && find('plans',planId)?.date!==row.date && find('sessions',k)?.planId!==planId) throw Error('学習日と同じ日の計画を選んでください。');
    if (planId && state.timer?.planId===planId && !k) throw Error('この予定を計測中です。学習画面から時間を保存してください。');
    if (planId) row.planId=planId;
    change(next=>{
      upsert(next.sessions,row);
      if (data.has('finish')) next.timer=null;
    });
    actions.timer(); toast('学習時間を保存しました。');
  },
};
async function readJSON(data, formElement) {
  const file=data.get('file');
  if (!file?.size || file.size>15*1024*1024) throw Error('15 MiB以内のJSONファイルを選択してください。');
  const text = await file.text();
  if (!dialog.open || !dialog.contains(formElement)) throw Error('ファイルの読み込みを取り消しました。');
  try { return JSON.parse(text); }
  catch { throw Error('JSONを読み取れませんでした。ファイル形式を確認してください。'); }
}
function tick() {
  const focus=dialog.querySelector('#focus-clock');
  const out=focus ?? dialog.querySelector('#timer-value');
  if (!out || !state.timer) return;
  const seconds=timerSeconds(state.timer);
  const parts=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60];
  const formatted=parts.map(x=>String(x).padStart(2,'0')).join(':');
  if (out.textContent!==formatted) out.textContent=formatted;
  if (focus) {
    const button=dialog.querySelector('[data-action="focus-clock"]');
    if (state.timer.limit && seconds===0) {
      if (button) button.disabled=true;
      dialog.querySelector('#focus-time-up').hidden=false;
    }
    return;
  }
  dialog.querySelector('#timer-finished').hidden=!(state.timer.limit&&seconds===0);
  dialog.querySelector('[data-action="timer-toggle"]').disabled=Boolean(state.timer.limit&&seconds===0);
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action]');
  if (!button) return;
  try { await actions[button.dataset.action]?.(button.dataset.id,button.dataset); }
  catch(error) {
    const feedback=dialog.open&&dialog.querySelector('.error');
    if (feedback) { feedback.textContent=error.message; feedback.hidden=false; }
    else window.alert(error.message);
  }
});
document.addEventListener('submit',async event=>{
  const target=event.target;
  if (!target.dataset.form) return;
  event.preventDefault();
  const button=event.submitter;
  if (button) button.disabled=true;
  try { await submissions[target.dataset.form](new FormData(target),target.dataset.id,target); }
  catch(error) {
    const feedback=target.querySelector('.error');
    feedback.textContent=error.message; feedback.hidden=false;
  } finally { if (button) button.disabled=false; }
});
function updatePaperOptions(target) {
  const select=target.elements.run;
  const current=select.value;
  const options=paperOptions(state,target.elements['paper-query'].value,target.elements['paper-status'].value);
  select.replaceChildren(...(options.length?options.map(([key,title])=>new Option(title,key)) : [new Option('一致する試験回がありません','')]));
  if (options.some(([key])=>key===current)) select.value=current;
}
function updateLibrary() {
  document.querySelector('#books').innerHTML=books(state,filteredBooks(state,flags.library));
}
document.addEventListener('input',event=>{
  const field=event.target;
  if (field.form?.dataset.form==='paper' && field.matches('[data-paper-score],[name="missed"],[name="confirmed"],[name="section-sum"],[name="total-sum"]')) {
    if (!paperDraft.paper.unitScoring) paperDraft.paper={...paperDraft.paper,autoFill:true};
    field.removeAttribute('data-auto-score');
    updatePaper(field.form);
  }
  if (field.form?.dataset.form==='paper-open' && field.name==='paper-query') updatePaperOptions(field.form);
  if (field.name==='query'&&field.closest('[data-filter="library"]')) {
    flags.library.query=field.value; updateLibrary();
  }
});
document.addEventListener('invalid',event=>{
  const field=event.target;
  if (field.form?.dataset.form==='paper') revealPaperScore(field);
},true);
document.addEventListener('focusout',event=>{
  const field=event.target;
  if (field.form?.dataset.form==='paper' && field.matches('[data-paper-score]') && field.value==='') updatePaper(field.form);
});
document.addEventListener('change',event=>{
  const field=event.target;
  const filter=field.closest('[data-filter]')?.dataset.filter;
  if (filter==='report') {
    const get=name=>dialog.querySelector(`[name="${name}"]`).value;
    flags.report={type:Number(get('reportType')),detail:get('reportSize')==='long',subject:get('reportSubject'),university:get('reportUniversity')};
    dialog.querySelector('#report-result').value=reportText(state,flags.report);
  } else if (filter) {
    flags[filter][field.name]=field.value;
    if (filter==='library') updateLibrary();
    else {
      render();
      main.querySelector(`[data-filter] [name="${field.name}"]`)?.focus();
    }
  }
  if (field.name==='section-filter' && dialog.dataset.outlineBook) {
    outlineFilter=field.value;
    showOutline(dialog.dataset.outlineBook);
    dialog.querySelector('[name="section-filter"]').focus();
    return;
  }
  const target=field.form;
  if (target?.dataset.form==='school-edit' && field.name==='category') {
    const material=target.elements.material;
    material.disabled=field.value!==PREDICTION_BOOK;
    if (material.disabled) material.value='';
  }
  if (target?.dataset.form==='paper-open' && field.name==='paper-status') updatePaperOptions(target);
  if (target?.dataset.form==='paper' && field.name==='choice') {
    if (!paperDraft.paper.unitScoring) paperDraft.paper={...paperDraft.paper,autoFill:true};
    paperDraft.confirmed = false;
    paperDraft.totalSum = false;
    const totalSum=target.querySelector('[name="total-sum"]');
    if (totalSum) totalSum.checked=false;
    renderPaperDetails(target);
  }
  if (target?.dataset.form==='practice') {
    if (field.name==='mode') {
      target.querySelector('#estimated').hidden=field.value!=='secondary';
      target.querySelector('#secondary-fields').hidden=field.value!=='secondary';
      if (!target.dataset.id) {
        target.elements.type.value=TYPES[field.value==='common'?0:4];
        target.elements.max.value=field.value==='common'?(state.settings.subjects.find(s=>s.name===target.elements.subject.value)?.max??''):'';
      }
    } else if (field.name==='subject' && !target.dataset.id && target.elements.mode.value==='common') {
      target.elements.max.value=state.settings.subjects.find(s=>s.name===field.value.trim())?.max??'';
    }
  }
  if (target?.dataset.form==='timer-start'&&field.name==='subject') {
    const preset=state.settings.subjects.find(s=>s.name===field.value.trim());
    if (preset) target.elements.minutes.value=preset.minutes;
  }
});
window.addEventListener('hashchange',()=>{
  if (location.hash==='#main') return;
  render(); main.focus({preventScroll:true}); window.scrollTo(0,0);
});
window.addEventListener('storage',event=>{
  if (event.key===STORAGE_KEY || event.key===null) {
    if (dialog.open) { toast('別の画面で更新されました。保存前にフォームを開き直してください。'); }
    else { readState(); render(); }
  }
});
dialog.addEventListener('close',()=>{
  if (localStorageAvailable() && localStorage.getItem(STORAGE_KEY)!==stored&&!readError) { readState(); render(); }
});
function localStorageAvailable() {
  try { localStorage.getItem(STORAGE_KEY); return true; }
  catch { return false; }
}
let lastDate=today();
function checkStudyDate() {
  const date=today();
  if (lastDate!==date) { lastDate=date; refreshFocus(); }
}
setInterval(()=>{
  tick();
  checkStudyDate();
},250);
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden) { checkStudyDate(); tick(); registration?.update().catch(()=>{}); }
});
refreshFocus();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange',()=>{ if (reloadOnUpdate) location.reload(); });
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
    registration=reg;
    if (reg.waiting) render();
    reg.addEventListener('updatefound',()=>{
      reg.installing?.addEventListener('statechange',()=>{ if (reg.waiting) render(); });
    });
  }).catch(()=>toast('オフライン起動の準備ができませんでした。HTTPSで開き直してください。'));
}
