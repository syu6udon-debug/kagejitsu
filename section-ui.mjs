import { escape as e } from './core.mjs';
import { btn, empty, input, select, summaryDate, text } from './ui.mjs';
import { problemProgressRow } from './forms.mjs';
import {
  SECTION_RESULTS, bookSections, rangeText, sectionHistory, sectionKey, problemReview, sectionProblemPage,
} from './section-progress.mjs';

export function sectionDetails(section) {
  return [section.unit,section.pages && 'p. '+rangeText(section.pages),
    section.problems?.length && '問題 '+section.problems.map(p=>typeof p==='string'?p:rangeText(p)).join('、')].filter(Boolean).join(' · ');
}

function sectionButton(label,action,bookId,sectionId,data='') {
  return `<button type="button" class="btn" data-action="${action}" data-id="${e(bookId)}" data-section="${e(sectionId)}" ${data}>${e(label)}</button>`;
}

export function outlineBody(state,book,filter='') {
  const history=sectionHistory(state);
  const entries=bookSections(book);
  const last=(section)=>history.get(sectionKey(book.id,section.id))?.at(-1);
  const count=entries.filter(({section})=>last(section)).length;
  const archived=(state.sectionProgress??[]).filter(row=>row.bookId===book.id && !entries.some(({section})=>section.id===row.sectionId));
  let listing='';
  for (const chapter of book.outline.chapters) {
    const visible=chapter.sections.filter(section=>{
      const result=last(section)?.result??'unrecorded';
      return !filter || filter===result || (filter==='remaining' && ['unrecorded','△','×'].includes(result));
    });
    if (!visible.length) continue;
    listing+=`<section class="section"><h3>${e(chapter.title)}${chapter.pages?' · p. '+rangeText(chapter.pages):''}</h3>
    ${visible.map(section=>{
      const mark=last(section);
      const label=mark ? SECTION_RESULTS[mark.result]+' · '+mark.date.slice(5).replace('-','/') : '未記録';
      return `<div class="row outline-row"><div>${sectionButton(section.title,'section-open',book.id,section.id)}
        <p><small>${e(sectionDetails(section))}</small></p></div><small>${e(label)}</small></div>`;
    }).join('')}</section>`;
  }
  return `<p>記録した節 ${count} / ${entries.length}</p>
    ${select('節の表示','section-filter',[['','すべて'],['remaining','未記録・△・×'],['unrecorded','未記録のみ'],['△','△のみ'],['×','×のみ']],filter)}
    ${listing||empty('該当する節はありません。')}
    ${archived.length?`<details class="section"><summary>以前の目次の記録（${archived.length}件）</summary>
      ${archived.slice().reverse().map(row=>`<p><small>${e(row.chapterTitle)} · ${e(row.sectionTitle)} · ${e(row.date)} · ${e(SECTION_RESULTS[row.result])}${row.note?' · '+e(row.note):''}</small></p>`).join('')}</details>`:''}`;
}

function problemList(state,target,offset,expanded) {
  const {book,section}=target;
  if (!section.problems?.length) return '';
  const {numbers,more}=sectionProblemPage(section,offset);
  const button=(label,next)=>sectionButton(label,'section-problems',book.id,section.id,`data-offset="${next}"`);
  return `<details class="section"${expanded?' open':''}><summary>問題ごとの記録</summary>
    ${numbers.map(number=>problemProgressRow(book,number,problemReview(state,book,number,section.id),{section:section.id,offset})).join('')}
    <div class="actions">${offset?button('前の問題',Math.max(0,offset-24)):''}${more?button('次の問題',offset+24):''}</div></details>`;
}

export function sectionRecordBody(state,target,{focus=false,timeField='',offset=0,showProblems=false}={}) {
  const {book,chapter,section}=target;
  const history=sectionHistory(state).get(sectionKey(book.id,section.id))??[];
  const last=history.at(-1);
  return `<section class="fields section-record">
    ${focus?'':`<p><strong>${e(book.title)} · ${e(chapter.title)}</strong><br><small>${e(sectionDetails(section))}</small></p>`}
    <p><small>${last?`${e(SECTION_RESULTS[last.result])} · 最終学習 ${summaryDate(last.date)}`:'未記録'}</small></p>
    <div class="actions" aria-label="節の学習状況">${Object.entries(SECTION_RESULTS).map(([key,label])=>
      sectionButton(label,'section-mark',book.id,section.id,`data-result="${key}"`)).join('')}</div>
    <p><small>○ 理解できた · △ 要確認 · × 要復習</small></p>
    <details><summary>学習時間・メモ（任意）</summary>
      ${focus?timeField:input('今回の学習時間（分）','focusMinutes','','number','min="0" max="1440" step="0.01" inputmode="decimal"')}
      ${text('メモ','sectionNote')}</details>
    ${!focus && last ? `${sectionUndoButton(last)}
      <details><summary>節の学習履歴（${history.length}件）</summary>${history.slice().reverse().map(row=>
        `<p><small>${e(row.date)} · ${e(SECTION_RESULTS[row.result])}${row.note?' · '+e(row.note):''}</small></p>`).join('')}</details>` : ''}
    ${problemList(state,target,offset,showProblems)}
    ${focus?'':btn('目次に戻る','outline-back',book.id,'ghost')}
  </section>`;
}

export const sectionUndoButton=entry=>sectionButton('直前の記録を取り消す','section-undo',entry.bookId,entry.sectionId,`data-entry="${e(entry.id)}"`);
