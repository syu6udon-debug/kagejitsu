import { escape as e, today } from './core.mjs';
import { errorOptions, errorKey, paperMax, canCalculateLoss, referenceSuggestions } from './paper.mjs';
import { btn, form, input, select, check, grid, dec, ATTEMPT, empty } from './ui.mjs';

const sourceStatus = { verified:'確認済み', unverified:'未確認', fictional:'架空' };
const condition = { allCorrect:'完全正答', unordered:'順不同', partial:'部分点', choice:'選択問題', other:'特殊配点', unknown:'条件未確認' };
export const paperTitle = (template, round) => `${template.title} 第${round}回`;
export function paperPicker(state) {
  const options = state.practiceTemplates.flatMap(t => t.runs.map(r => [
    `${t.id}:${r.round}`, `${paperTitle(t,r.round)} · ${t.subject} · ${t.year}`,
  ]));
  const importer = btn('演習テンプレートJSONを読み込む', 'template-import');
  return options.length
    ? form('paper-open', select('教材・試験回','run',options), {submit:'入力へ',actions:importer})
    : empty('演習テンプレートを読み込むと、教材・試験回を選べます。') + `<div class="actions section">${importer}</div>`;
}
export function paperForm(template, paper, row) {
  const max = paperMax(paper);
  const { sections } = paper;
  const scoreInput = (label, name, value, max, required = false) =>
    input(label,name,value,'number',`min="0" max="${max}" step="0.01" inputmode="decimal" ${required?'required':''}`);
  const part = (entry, body) => `<fieldset class="fields paper-fields" data-entry="${entry}" ${paper.entry===entry?'':'disabled hidden'}>${body}</fieldset>`;
  return form('paper', `<p class="muted">${e(template.subject)} · ${dec(max)}点満点</p>` +
    (template.source ? `<p><small>出典 ${e(template.source.description)}（${sourceStatus[template.source.status]}）</small></p>` : '') +
    grid(input('演習日','date',row?.date??today(),'date','required'),select('試行','attempt',Object.entries(ATTEMPT),row?.attempt??'first')) +
    select('記録方法','entry', [['total','A｜総合得点'],['sections','B｜大問別得点'],['errors','C｜誤答番号']],paper.entry) +
    part('total',scoreInput('自己採点の総合得点','total',paper.manualScore,max,true)) +
    part('sections','<p><small>空欄の大問がある場合、総合得点は未入力で保存します。</small></p>' +
      grid(...sections.map((s,i)=>scoreInput(`大問 ${s.number} · ${s.field}（${s.points}点）`,'section'+i,paper.scores[i],s.points)))) +
    part('errors','<p><small>誤答・部分点があった番号を選択してください。</small></p>' +
      sections.map((s,i)=>`<div><h3>大問 ${e(s.number)} · ${e(s.field)}</h3>${errorOptions(s).map((q,j)=>{
        const key=errorKey(i,j);
        const label=q.number ? [`小問 ${q.number}`,q.answerNumbers?.length && '解答番号 '+q.answerNumbers.join('・'),q.unit,condition[q.grading?.kind],q.grading?.note].filter(Boolean).join(' · ') : '大問全体（誤答あり）';
        return check(label,'missed-'+key,paper.missed.includes(key));
      }).join('')}</div>`).join('') +
      (canCalculateLoss(paper) ? check('丸つけ完了・選んでいない小問はすべて正解','confirmed',paper.confirmed) :
        '<p><small>配点の内訳または採点条件が未確定です。得点を記録する場合は自己採点の値を入力してください。</small></p>') +
      scoreInput('自己採点の総合得点（任意・優先）','manual',paper.manualScore,max)) +
    '<output id="paper-score" class="muted" aria-live="polite"></output>', {id:row?.id});
}
export function readPaperForm(data, snapshot) {
  const entry = data.get('entry');
  const value = name => data.get(name) ? Number(data.get(name)) : null;
  return {
    ...snapshot,
    entry,
    scores:snapshot.sections.map((_,i)=>entry==='sections' ? value('section'+i) : null),
    missed:entry==='errors' ? [...data.keys()].filter(key=>key.startsWith('missed-')).map(key=>key.slice(7)) : [],
    confirmed:entry==='errors' && data.has('confirmed'),
    manualScore:entry==='sections' ? null : value(entry==='total'?'total':'manual'),
  };
}
const rangeText = ({from,to}) => from===to ? String(from) : `${from}–${to}`;
function sectionDetails(section) {
  return [
    section.unit,
    section.pages && 'p. ' + rangeText(section.pages),
    section.problems && '問題 ' + section.problems.map(p=>typeof p==='string'?p:rangeText(p)).join('、'),
  ].filter(Boolean).join(' · ');
}
export function outlineBody(book) {
  return book.outline.chapters.map(chapter=>`<section class="section"><h3>${e(chapter.title)}${chapter.pages ? ' · p. '+rangeText(chapter.pages):''}</h3>
    ${chapter.sections.map(s=>`<div class="row"><div><strong>${e(s.title)}</strong><p><small>${e(sectionDetails(s))}</small></p></div></div>`).join('')}</section>`).join('');
}
export function referenceBody(state, refs) {
  if (!refs?.length) return '';
  return `<div class="section"><h3>復習する参考書</h3>${referenceSuggestions(state,refs).map(item=>item.book
    ? `<div class="row"><div><strong>${e(item.book.title)} · ${e(item.chapter.title)} · ${e(item.section.title)}</strong>
      <p><small>${e(sectionDetails(item.section))}</small></p></div>${btn('目次','outline',item.book.id)}</div>`
    : `<p class="muted">未登録の参考書・節（${e(item.key)}）</p>`).join('')}</div>`;
}
