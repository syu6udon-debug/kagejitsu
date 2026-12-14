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

const scoreInput = (label, name, value, max, attrs = '') =>
  input(label,name,value,'number',`min="0" max="${max}" step="0.01" inputmode="decimal" ${attrs}`);
const marks = (label, name, value, checked) =>
  `<label class="check"><input type="checkbox" name="${name}" value="${e(value)}"${checked?' checked':''}>${e(label)}</label>`;
export function paperForm(template, paper, row, plan, entry, practiceDate) {
  return form('paper', `<details><summary>正式名称・教材情報</summary>
    <p>${e(row?.title??officialTitle(template,paper.round))}</p>
    <p><small>${e([template.subject,template.publisher,template.year && '教材の登録年度 '+template.year,template.type,
      ...(entry?.notes??[])].filter(Boolean).join(' · '))}</small></p></details>${row?'<p><small>記録時の試験回の構成・配点で表示します。</small></p>':plan?'<p><small>この試験回の最新の登録内容で記録します。</small></p>':''}` +
    grid(input('演習日','date',row?.date??practiceDate??today(),'date','required'),select('試行','attempt',Object.entries(ATTEMPT),row?.attempt??plan?.auto?.run?.attempt??'first')) +
    (paper.choiceGroups ?? []).map((group,i) => `<fieldset class="paper-fields"><legend>選択問題 ${i+1}（${group.count}問を選択）</legend>
      <div class="actions">${group.sections.map(number=>marks('大問 '+number,'choice',number,paper.selected.includes(number))).join('')}</div></fieldset>`).join('') +
    scoreInput('自己採点の総合得点（任意・優先）','manual',paper.manualScore,1000000) +
    '<details><summary>自力・解説参照の記録（任意）</summary>'+aidField(row)+'</details>' +
    '<div id="paper-details" tabindex="-1"></div>', {
      id:row?.id,
      actions:'<output id="paper-score" class="muted" aria-live="polite"></output>',
    });
}

export function paperDetails(template, paper, result, draft) {
  const { indices, eligible } = result;
  const { sections } = paper;
  return (template.source ? `<p><small>出典 ${e(template.source.description)}（${sourceStatus[template.source.status]}）</small></p>` : '') +
    '<fieldset class="fields paper-fields"><legend>大問別得点・誤答</legend><p><small>紙で確定した大問別の点を入力できます。未解答・部分点を含め、正解以外を選んでください。</small></p>' +
    indices.map(i => {
      const s = sections[i];
      return `<section class="paper-section"><h3>大問 ${e(s.number)} · ${e(s.field??'分野未入力')}</h3>
      ${scoreInput(`大問 ${s.number} の得点（${dec(s.points)}点満点）`,'section'+i,draft.scores[i],s.points,'data-section-score="'+i+'"')}
      ${errorOptions(s).map((q,j)=>{
        const key=errorKey(i,j);
        const label=q.number ? [`小問 ${q.number}`,q.answerNumbers?.length && '解答番号 '+q.answerNumbers.join('・'),q.unit,condition[q.grading?.kind],q.grading?.note].filter(Boolean).join(' · ') : '大問全体（誤答あり）';
        return marks(label,'missed',key,draft.missed.has(key));
      }).join('')}</section>`;
    }).join('') +
    check('全問の丸つけ完了（チェックしていない登録項目は正解）','confirmed',draft.confirmed) +
    (eligible ? '' : '<p><small>誤答だけでは失点を確定できません。得点は紙で確定した値を入力してください。</small></p>') +
    '</fieldset>';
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
