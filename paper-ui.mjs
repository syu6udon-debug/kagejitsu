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
  const origin=name+'-origin';
  return `<label class="score-field">${e(label)}<span class="score-control">
    <input name="${e(name)}" type="number" value="${e(value)}" min="0" max="${max}" step="0.01" inputmode="decimal"
      placeholder="未入力" data-paper-score aria-describedby="${hint} ${origin}" ${attrs}>
    <small id="${hint}" class="score-limit">/ ${dec(max)}点</small>
  </span><small id="${origin}" class="score-origin" hidden></small></label>`;
}
const marks = (label, name, value, checked, detail='') =>
  `<label class="check"><input type="checkbox" name="${name}" value="${e(value)}"${checked?' checked':''}><span>${e(label)}${detail}</span></label>`;

export function paperForm(template, paper, row, plan, entry, practiceDate) {
  return form('paper', grid(
    input('演習日','date',row?.date??practiceDate??today(),'date','required'),
    select('試行','attempt',Object.entries(ATTEMPT),row?.attempt??plan?.auto?.run?.attempt??'first')) +
    (paper.choiceGroups ?? []).map((group,i) => `<fieldset class="paper-fields"><legend>選択問題 ${i+1}（${group.count}問を選択）</legend>
      <div class="actions">${group.sections.map(number=>marks('大問 '+number,'choice',number,paper.selected.includes(number))).join('')}</div></fieldset>`).join('') +
    `<details class="paper-meta"><summary>正式名称・教材情報</summary>
      <div class="fields"><p>${e(row?.title??officialTitle(template,paper.round))}</p>
      <p><small>${e([template.subject,template.publisher,template.year && '教材の登録年度 '+template.year,template.type,
        ...(entry?.notes??[])].filter(Boolean).join(' · '))}</small></p>
      ${row?'<p><small>記録時の試験回の構成・配点で表示します。</small></p>':plan?'<p><small>この試験回の最新の登録内容で記録します。</small></p>':''}
      ${aidField(row)}</div>
    </details>
    <div id="paper-details" tabindex="-1"></div>
    <section id="paper-review" class="fields paper-review" aria-labelledby="paper-review-title">
      <h3 id="paper-review-title" tabindex="-1">保存前の得点</h3>
      <ul id="paper-review-sections" class="paper-review-sections" hidden></ul>
      <div id="paper-review-total" aria-live="polite"></div>
      <output id="paper-score" class="muted paper-output" aria-live="polite"></output>
      ${scoreInput('自己採点の総合得点','manual',paper.manualScore,1000000)}
      <div id="paper-review-use" hidden>${btn('採点表と照合した参考点を総合得点に使う','paper-use-reference')}</div>
    </section>`, {id:row?.id});
}

export function paperDetails(template, paper, result, draft) {
  const { indices } = result;
  const guide=paper.unitScoring
    ? '「単位全体で0点」の項目は、0点ならチェックします。部分点や条件付き採点は得点を入力してください。'
    : '誤答・未解答・部分点にチェックしてください。';
  const sectionChecks=indices.filter(i=>result.allocations[i]?.needsConfirmation).map(i=>
    marks('大問 '+paper.sections[i].number+'は'+(result.allocations[i].remainingMax===null ?
      '採点単位の単純合計と確認した' : '登録済みと配点未登録の範囲を単純合計すると確認した'),
      'section-sum',i,draft.sectionSums.has(String(i))));
  const totalCheck=result.needsTotalConfirmation ?
    check('大問の単純合計が総合点と確認した','total-sum',draft.totalSum) : '';
  return `<div class="fields paper-breakdown">
    <h3>大問別得点・誤答</h3><p><small>${guide}</small></p>
    ${indices.map(i => {
      const section=paper.sections[i];
      const questions=errorOptions(section);
      const notes=questions.filter(question=>question.unit || question.grading);
      const allocation=result.allocations[i];
      const corrections=[];
      return `<fieldset class="paper-fields paper-section"><legend>大問 ${e(section.number)}</legend>
        ${scoreInput(`大問 ${section.number} の得点`,'section'+i,draft.scores[i],section.points,'data-section-score="'+i+'"')}
        <div class="paper-questions">${questions.map((q,j)=>{
          const key=errorKey(i,j);
          const caption=q.number ? ['小問 '+q.number,q.answerNumbers?.length && '解答番号 '+q.answerNumbers.join('・')].filter(Boolean).join(' · ') : '大問全体（誤答あり）';
          const unit=allocation?.units[j];
          if (unit) {
            const unitInput=unit.mode==='manual' || unit.mode==='binary' ?
              scoreInput('小問 '+q.number+' の得点','unit-'+key,draft.unitMarks[key],q.points,'data-unit-score="'+key+'"') : '';
            if (unit.mode==='binary') {
              corrections.push(unitInput);
              return marks(caption+' · 単位全体で0点','missed',key,draft.missed.has(key),
                `<br><small data-unit-result="${j}"></small>`);
            }
            const status=unit.mode==='overlap' ? '解答欄の重複あり' : q.points===undefined ? '配点未登録' : '配点未確認';
            return `<div>${marks(caption,'missed',key,draft.missed.has(key))}
              ${unitInput ? unitInput+`<small data-unit-result="${j}"></small>` :
                '<small>'+status+(q.points===undefined ? '' : ' · 登録配点 '+dec(q.points)+'点')+'</small>'}</div>`;
          }
          return marks(caption,'missed',key,draft.missed.has(key));
        }).join('')}</div>
        ${corrections.length ? `<details>
          <summary>固定配点・一括採点の点を修正</summary><div class="fields">${corrections.join('')}</div>
        </details>` : ''}
        ${allocation && allocation.remainingMax!==null ?
          scoreInput('配点未登録の範囲の合計得点','remainder-'+i,draft.remainders[i],allocation.remainingMax,'data-remainder-score="'+i+'"') : ''}
        ${section.field || notes.length ? `<details><summary>単元・配点条件</summary>
          ${section.field?`<p><small>${e(section.field)}</small></p>`:''}
          ${notes.map(q=>`<p><small>${e([q.number && '小問 '+q.number,q.unit,condition[q.grading?.kind],q.grading?.note].filter(Boolean).join(' · '))}</small></p>`).join('')}
        </details>`:''}</fieldset>`;
    }).join('')}
    ${sectionChecks.length || totalCheck ? `<details id="paper-sum-options"><summary>合算条件を入力（任意）</summary>
      <p><small>採点表に記載された合算方法を確認できた項目だけ選んでください。</small></p>
      ${sectionChecks.join('')}${totalCheck}</details>` : ''}
    ${check(paper.unitScoring?'全問の丸つけ完了（紙の採点と誤答チェックを確認した）':
      '全問の丸つけ完了（チェックしていない登録項目は正解）','confirmed',draft.confirmed)}
    ${template.source ? `<details><summary>出典</summary><p><small>${e(template.source.description)}（${sourceStatus[template.source.status]}）</small></p></details>` : ''}
  </div>`;
}

const scoreKinds = {manual:'手入力',calculated:'確定できる計算値',ready:'確認待ちの計算値',reference:'参考点',range:'参考範囲'};
function reviewValue(row) {
  if (row.kind==='unavailable') return '未確定 / '+dec(row.max)+'点';
  return (row.kind==='range' ? dec(row.low)+'〜'+dec(row.high) : dec(row.score))+' / '+dec(row.max)+'点';
}
function knownScore(row) {
  return row.kind==='range' && row.knownMax>0 ? `<small>配点判明分の参考点 ${dec(row.known)} / ${dec(row.knownMax)}点</small>` : '';
}
export function renderPaperReview(target, review, expanded, unverified) {
  const totalBox=target.querySelector('#paper-review-total');
  const sectionBox=target.querySelector('#paper-review-sections');
  const copy=target.querySelector('#paper-review-use');
  const total=review?.total;
  const showPreview=expanded || total?.kind==='manual' || total?.kind==='calculated';
  let header='<p>総合得点は未入力です。</p>';
  if (!review) header='<p>選択問題を指定すると満点と得点を表示します。</p>';
  else if (showPreview && total.kind==='unavailable') {
    header=`<p class="paper-review-mark"><strong>${reviewValue(total)}</strong></p>
      <p>${unverified?'配点の出典が未確認です。':'総合得点は自己採点値を入力してください。'}</p>`;
  } else if (showPreview) {
    const lower=total.low??total.score;
    const upper=total.high??total.score;
    const interval=(a,b)=>dec(a)+(a===b?'':'〜'+dec(b));
    header=`<p class="paper-review-mark"><strong>${reviewValue(total)}</strong> <span class="pill">${scoreKinds[total.kind]}</span></p>
      <p>得点率 ${interval(lower/total.max*100,upper/total.max*100)}% · 合計失点 ${interval(total.max-upper,total.max-lower)}点</p>${knownScore(total)}
      ${total.assumesAddition?'<small>大問を単純合計した場合の参考です。</small>':''}
      ${total.kind==='reference'||total.kind==='range'?'<small>参考点では、得点が未入力の小問を誤答チェック済みなら0点、未チェックなら満点と仮定します。</small>':''}
      ${review.comparison?`<small>手入力を採用 · ${scoreKinds[review.comparison.kind]} ${reviewValue(review.comparison)}</small>`:''}`;
  }
  const rows=expanded && review ? review.sections.map(row=>`
    <li><div><strong>大問 ${e(row.number)}</strong> <span>${reviewValue(row)}</span>
      <small class="${row.conflict?'bad':''}">${row.conflict?'手入力と内訳が不一致':scoreKinds[row.kind]??'自己採点値を入力'}</small>${knownScore(row)}</div>
      ${btn('修正','paper-edit-section',row.i,'ghost')}</li>`).join('') : '';
  if (totalBox.innerHTML!==header) totalBox.innerHTML=header;
  if (sectionBox.innerHTML!==rows) sectionBox.innerHTML=rows;
  sectionBox.hidden=!rows;
  copy.hidden=!expanded || total?.kind!=='reference' || Boolean(target.querySelector('input:invalid[type="number"]'));
}
export function readPaperForm(form, snapshot) {
  const data = new FormData(form);
  const value = name => {
    // Automatic values are displayed in the inputs, but only typed marks are stored here.
    if (form.elements[name]?.hasAttribute('data-auto-score')) return null;
    const raw = data.get(name);
    return raw === null || raw === '' ? null : Number(raw);
  };
  const marksFrom = attr => Object.fromEntries(Array.from(form.querySelectorAll('[data-'+attr+']'),field=>[field.getAttribute('data-'+attr),value(field.name)])
    .filter(([,score])=>score!==null));
  return {
    ...snapshot,
    selected:data.getAll('choice'),
    scores:snapshot.sections.map((_,i)=>value('section'+i)),
    missed:data.getAll('missed'),
    confirmed:data.has('confirmed'),
    manualScore:value('manual'),
    ...(snapshot.unitScoring && {unitScoring:{
      ...(snapshot.unitScoring.version!==undefined && {version:snapshot.unitScoring.version}),
      marks:marksFrom('unit-score'),
      remainders:marksFrom('remainder-score'),
      sections:data.getAll('section-sum'),
      ...(data.has('total-sum') && {total:true}),
    }}),
  };
}

export function showPaperScore(field, automatic, caption, autoLabel='自動入力') {
  const previouslyAutomatic=field.hasAttribute('data-auto-score');
  if (previouslyAutomatic || (field.value==='' && !field.validity.badInput && document.activeElement!==field)) {
    const value=automatic===null ? '' : String(automatic);
    if (field.value!==value) field.value=value;
    field.toggleAttribute('data-auto-score',automatic!==null);
  }
  const origin=field.closest('label').querySelector('.score-origin');
  const conflict=field.value!=='' && automatic!==null && Number(field.value)!==automatic;
  const text=field.hasAttribute('data-auto-score') ? autoLabel :
    field.value!=='' ? (conflict ? '手入力を採用 · 計算値 '+dec(automatic)+'点と不一致' : '手入力') : caption;
  origin.classList.toggle('bad',conflict);
  if (origin.textContent!==text) origin.textContent=text;
  origin.hidden=!text;
}
export function referenceBody(state, refs) {
  if (!refs?.length) return '';
  return `<div class="section"><h3>復習する参考書</h3>${referenceSuggestions(state,refs).map(item=>item.book
    ? `<div class="row"><div><strong>${e(item.book.title)} · ${e(item.chapter.title)} · ${e(item.section.title)}</strong>
      <p><small>${e(sectionDetails(item.section))}</small></p></div>${btn('目次','outline',item.book.id)}</div>`
    : `<p class="muted">未登録の参考書・節（${e(item.key)}）</p>`).join('')}</div>`;
}
