import { sectionDetails } from './section-ui.mjs';
import { escape as e, today } from './core.mjs';
import { errorOptions, errorKey, referenceSuggestions } from './paper.mjs';
import { examLabels, findExamOptions, officialTitle } from './exam-labels.mjs';
import { aidField, btn, form, input, select, check, grid, dec, ATTEMPT, empty } from './ui.mjs';

const sourceStatus = { verified:'確認済み', unverified:'未確認', fictional:'架空' };
const condition = { allCorrect:'完全正答', unordered:'順不同', partial:'部分点', choice:'選択問題', other:'特殊配点', unknown:'条件未確認' };
export const paperTitle = officialTitle;
export function paperOptions(state,query='',status='') {
  return findExamOptions(examLabels(state),query,status)
    .map(entry=>[entry.key,entry.label+(entry.reserved?' · 確保':'')]);
}
export function paperPicker(state,selected,query='',status='') {
  const options=paperOptions(state,query,status);
  const importer=btn('演習テンプレートJSONを読み込む','template-import');
  return state.practiceTemplates.length
    ? form('paper-open',grid(input('教材・試験回を検索','paper-query',query,'search','autocomplete="off"'),
      select('演習状況','paper-status',[['','すべて'],['new','未演習'],['recorded','演習済']],status)) +
      select('教材・試験回','run',options.length?options:[['','一致する試験回がありません']],selected??options[0]?.[0]??'','required'),
      {submit:'入力へ',actions:btn('直前用の確保を切替','reserve-run')+importer})
    : empty('演習テンプレートを読み込むと、教材・試験回を選べます。') + `<div class="actions section">${importer}</div>`;
}

function scoreInput(label, name, value, max, attrs='') {
  const hint=name==='manual' ? 'paper-max' : name+'-max';
  return `<label class="score-field">${e(label)}<span class="score-control">
    <input name="${e(name)}" type="number" value="${e(value)}" min="0" max="${max}" step="0.01" inputmode="decimal" aria-describedby="${hint}" ${attrs}>
    <small id="${hint}" class="score-limit">/ ${dec(max)}点</small>
  </span></label>`;
}
const marks = (label, name, value, checked) =>
  `<label class="check"><input type="checkbox" name="${name}" value="${e(value)}"${checked?' checked':''}><span>${e(label)}</span></label>`;

export function paperForm(template, paper, row, plan, entry, practiceDate) {
  return form('paper', grid(
    input('演習日','date',row?.date??practiceDate??today(),'date','required'),
    select('試行','attempt',Object.entries(ATTEMPT),row?.attempt??plan?.auto?.run?.attempt??'first')) +
    (paper.choiceGroups ?? []).map((group,i) => `<fieldset class="paper-fields"><legend>選択問題 ${i+1}（${group.count}問を選択）</legend>
      <div class="actions">${group.sections.map(number=>marks('大問 '+number,'choice',number,paper.selected.includes(number))).join('')}</div></fieldset>`).join('') +
    scoreInput('自己採点の総合得点','manual',paper.manualScore,1000000,'placeholder="未入力"') +
    '<output id="paper-score" class="muted paper-output" aria-live="polite"></output>' +
    '<div id="paper-details" tabindex="-1"></div>' +
    `<details class="paper-meta"><summary>正式名称・教材情報</summary>
      <div class="fields"><p>${e(row?.title??officialTitle(template,paper.round))}</p>
      <p><small>${e([template.subject,template.publisher,template.year && '教材の登録年度 '+template.year,template.type,
        ...(entry?.notes??[])].filter(Boolean).join(' · '))}</small></p>
      ${row?'<p><small>記録時の試験回の構成・配点で表示します。</small></p>':plan?'<p><small>この試験回の最新の登録内容で記録します。</small></p>':''}
      ${aidField(row)}</div>
    </details>`, {id:row?.id});
}

export function paperDetails(template, paper, result, draft) {
  const { indices, eligible } = result;
  return `<div class="fields paper-breakdown">
    <h3>大問別得点・誤答</h3><p><small>誤答、未解答、部分点の項目にチェックしてください。</small></p>
    ${indices.map(i => {
      const section=paper.sections[i];
      const questions=errorOptions(section);
      const notes=questions.filter(question=>question.unit || question.grading);
      return `<fieldset class="paper-fields paper-section"><legend>大問 ${e(section.number)}</legend>
        ${scoreInput(`大問 ${section.number} の得点`,'section'+i,draft.scores[i],section.points,'data-section-score="'+i+'"')}
        <div class="paper-questions">${questions.map((q,j)=>{
          const key=errorKey(i,j);
          const caption=q.number ? ['小問 '+q.number,q.answerNumbers?.length && '解答番号 '+q.answerNumbers.join('・')].filter(Boolean).join(' · ') : '大問全体（誤答あり）';
          return marks(caption,'missed',key,draft.missed.has(key));
        }).join('')}</div>
        ${section.field || notes.length ? `<details><summary>単元・配点条件</summary>
          ${section.field?`<p><small>${e(section.field)}</small></p>`:''}
          ${notes.map(q=>`<p><small>${e([q.number && '小問 '+q.number,q.unit,condition[q.grading?.kind],q.grading?.note].filter(Boolean).join(' · '))}</small></p>`).join('')}
        </details>`:''}</fieldset>`;
    }).join('')}
    ${check('全問の丸つけ完了（チェックしていない登録項目は正解）','confirmed',draft.confirmed)}
    ${eligible ? '' : '<p><small>誤答だけでは失点を確定できません。自己採点の得点を入力できます。</small></p>'}
    ${template.source ? `<details><summary>出典</summary><p><small>${e(template.source.description)}（${sourceStatus[template.source.status]}）</small></p></details>` : ''}
  </div>`;
}
export function readPaperForm(data, snapshot) {
  const value = name => {
    const raw = data.get(name);
    return raw === null || raw === '' ? null : Number(raw);
  };
  return {
    ...snapshot,
    selected:data.getAll('choice'),
    scores:snapshot.sections.map((_,i)=>value('section'+i)),
    missed:data.getAll('missed'),
    confirmed:data.has('confirmed'),
    manualScore:value('manual'),
  };
}
export function referenceBody(state, refs) {
  if (!refs?.length) return '';
  return `<div class="section"><h3>復習する参考書</h3>${referenceSuggestions(state,refs).map(item=>item.book
    ? `<div class="row"><div><strong>${e(item.book.title)} · ${e(item.chapter.title)} · ${e(item.section.title)}</strong>
      <p><small>${e(sectionDetails(item.section))}</small></p></div>${btn('目次','outline',item.book.id)}</div>`
    : `<p class="muted">未登録の参考書・節（${e(item.key)}）</p>`).join('')}</div>`;
}
