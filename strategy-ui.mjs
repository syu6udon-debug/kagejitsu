import { TYPES, today, escape as e } from './core.mjs';
import { subjectInput } from './forms.mjs';
import { btn, empty, form, grid, input, select } from './ui.mjs';
import { emptyStrategy, PRIORITY_LABELS, PREDICTION_BOOK, schoolMaterial } from './strategy.mjs';

const describeRange = row => `${row.start??'開始指定なし'} 〜 ${row.end??'終了指定なし'}`;

export function strategyView(state) {
  const {priorities,school}=state.settings.strategy??emptyStrategy();
  const date=today();
  return `<div class="actions">${btn('科目の優先指定を追加','priority-edit')}${btn('学校演習を追加','school-edit')}</div>
    <section class="section"><h3>科目の優先指定</h3>
    ${priorities.length ? [...priorities].sort((a,b)=>a.subject.localeCompare(b.subject,'ja') || (a.start??'').localeCompare(b.start??''))
      .map(row=>{
        const status=row.end && row.end<date?'期間終了':row.start && row.start>date?'開始前':'適用中';
        return `<div class="row"><div><strong>${e(row.subject)} · ${PRIORITY_LABELS[row.level]}</strong>
        <p><small>${e(describeRange(row))} · ${status}</small></p></div>${btn('編集','priority-edit',row.id)}</div>`;
      }).join('') : empty('優先指定がない科目は通常です。')}</section>
    <section class="section"><h3>学校の演習日程</h3>
    <p><small>予想問題演習の前3日間は同科目の過去問と弱点補強を優先します。指定教材は演習日まで自動選定から外れます。</small></p>
    ${school.length ? [...school].sort((a,b)=>a.date.localeCompare(b.date)).map(row=>{
      const material=schoolMaterial(state,row);
      const target=!row.templateId?'':material ? material.title+(row.round===undefined?'（教材全体）':' 第'+row.round+'回') : '指定した教材・回が未登録';
      return `<div class="row"><div><strong>${e(row.date)} · ${e(row.subject)} · ${e(row.category)}</strong>
        ${target ? `<p><small>${e(target)}${material && row.date>=date?' · 自動選定から除外':''}</small></p>` : ''}</div><div class="actions">
        ${btn('編集','school-edit',row.id)}${row.date<=date ? btn('結果を記録','school-record',row.id):''}</div></div>`;
    }).join('') : empty('学校の演習予定はありません。')}</section>
    <section class="section"><h3>学習戦略JSON</h3>
    <div class="actions">${btn('戦略を書き出す','strategy-export')}${btn('戦略を読み込む','strategy-import')}</div></section>
    <div class="actions section">${btn('計画案を確認する','study-preview','','primary')}</div>`;
}

export function priorityForm(state,row={}) {
  return form('priority-edit',subjectInput(state,row.subject)+select('優先度','level',Object.entries(PRIORITY_LABELS),row.level??'normal')+
    grid(input('開始日（任意）','start',row.start,'date'),input('終了日（任意）','end',row.end,'date'))+
    '<p><small>開始日と終了日を含みます。抑制中も誤答復習は続きます。</small></p>',
    {id:row.id,actions:row.id ? btn('削除','priority-delete',row.id,'danger ghost'):''});
}

export function schoolForm(state,row={}) {
  const current=row.templateId ? row.templateId+':'+(row.round??'all') : '';
  const subject=row.subject??'';
  const options=[['','指定なし']];
  for (const template of state.practiceTemplates) if (template.type===PREDICTION_BOOK) {
    const label=template.subject+' · '+template.title+`（${template.year}）`;
    options.push([template.id+':all',label+' · 教材全体']);
    options.push(...template.runs.map(run=>[template.id+':'+run.round,label+' · 第'+run.round+'回']));
  }
  if (current && !options.some(([key])=>key===current)) options.push([current,'登録待ちの教材・回（'+current+'）']);
  return form('school-edit',
    grid(subjectInput(state,subject),input('実施日','date',row.date??today(),'date','required'))+
    select('教材区分','category',TYPES,row.category??PREDICTION_BOOK)+
    select('自動選定から外す予想問題集（任意）','material',options,current,row.category && row.category!==PREDICTION_BOOK?'disabled':'')+
    '<p><small>予想問題集を使う場合だけ指定します。教材全体か特定の回を選べます。同じ科目の教材を選んでください。</small></p>',
    {id:row.id,actions:row.id ? btn('削除','school-delete',row.id,'danger ghost'):''});
}
