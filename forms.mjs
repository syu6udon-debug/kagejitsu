import { problemReview } from './section-progress.mjs';
import { ACTIVITIES } from './timing.mjs';
import { escape as e, today, daysUntil, TYPES, CAUSES, ABILITY, STAGES } from './core.mjs';
import { aidField, input, text, select, check, grid, form, btn, MODE, ATTEMPT, dec, summaryDate, empty } from './ui.mjs';
import { REPORTS, reportText } from './views.mjs';

const required = 'required maxlength="200"';
const scoreAttrs = 'required min="0" max="1000000" step="any" inputmode="decimal"';
const maxAttrs = 'required min="0.01" max="1000000" step="any" inputmode="decimal"';
export const subjectInput = (state, value = '', label = '科目') =>
  input(label,'subject',value,'text',`${required} list="subjects"`) +
  `<datalist id="subjects">${state.settings.subjects.map(s=>`<option value="${e(s.name)}"></option>`).join('')}</datalist>`;
const modeField = (value, shared = false) => select('試験モード','mode',Object.entries(MODE).slice(0,shared?3:2),value);
const optional = options => [['','未設定'],...options];
export function practiceForm(state,r={}) {
  const mode = r.mode ?? state.settings.mode;
  const subject = r.subject ?? state.settings.subjects[0].name;
  return form('practice',
    grid(input('演習日','date',r.date??today(),'date','required'), modeField(mode),
      select('教材・試験区分','type',TYPES,r.type??(mode==='common'?TYPES[0]:TYPES[4])), subjectInput(state,subject)) +
    input('教材・試験名','title',r.title,'text',required+' placeholder="例：2026年度 本試験" list="book-titles"') +
    `<datalist id="book-titles">${state.books.map(b=>`<option value="${e(b.title)}"></option>`).join('')}</datalist>` +
    grid(input('得点','score',r.score,'number',scoreAttrs),input('満点','max',r.max??(mode==='common'?state.settings.subjects.find(s=>s.name===subject)?.max:''),'number',maxAttrs)) +
    `<div id="estimated" ${mode==='secondary'?'':'hidden'}>${check('採点基準が未確認のため推定点','estimated',r.estimated??true)}</div>` +
    `<details><summary>年度・単元・誤答など（任意）</summary><div class="fields">${grid(
      input('年度','year',r.year,'number','min="1900" max="2200"'), select('試行','attempt',Object.entries(ATTEMPT),r.attempt??'first'),
      input('出題単元','unit',r.unit,'text','maxlength="200"'), input('解答時間（分）','minutes',r.minutes||'','number','min="0" max="1440" step="any"'),
      select('主な失点原因','cause',optional(CAUSES),r.cause??''), check('時間不足','shortage',r.shortage))}
      ${aidField(r)}
      ${input('誤答番号（空白・読点・連番）','wrong',r.wrong,'text','maxlength="2000" placeholder="例：2 4-6 3(2)"')}
      ${text('大問・小問の得点（番号｜得点｜満点｜単元、1行1問）','details',r.details?.map(d=>[d.number,d.score,d.max,d.unit].join('｜')).join('\n'),'placeholder="例：2(1)｜5｜10｜力学"')}
      ${text('メモ','note',r.note)}</div></details>
    <details id="secondary-fields" ${mode==='secondary'?'':'hidden'}><summary>二次試験の詳細（任意）</summary><div class="fields">
    ${grid(input('大学','university',r.university??state.universities[0]?.name,'text','maxlength="200"'),
      input('学部・学科','department',r.department??state.universities[0]?.department,'text','maxlength="200"'),
      input('入試方式','method',r.method??state.universities[0]?.method,'text','maxlength="200"'),
      select('自力で解けた範囲','ability',optional(ABILITY),r.ability??''),
      select('到達段階','stage',optional(STAGES),r.stage??''))}
      ${text('英作文の記録（語数・誤り・構成・添削など）','essay',r.essay)}
      <p><small>問題ごとの復習は「復習・計画」で管理できます。</small></p></div></details>`,{id:r.id});
}
export function bookForm(state,r={}) {
  return form('book',input('教材名','title',r.title,'text',required)+grid(subjectInput(state,r.subject),
    input('版','edition',r.edition,'text','maxlength="200"'),input('単元','unit',r.unit,'text','maxlength="200"'),
    input('ページ','pages',r.pages,'text','maxlength="200"'))+
    input('問題番号を一括追加','numbers','','text','maxlength="2000" placeholder="例：1-20, 例題A"')+
    check('同じ単元の補強でこの教材を優先する','preferred',r.preferred)+
    select('関連教材','linked',[['','関連なし'],...state.books.filter(b=>b.id!==r.id).map(b=>[b.id,b.title])],r.linked??''),{id:r.id});
}
export function bookProgress(state,b,weakOnly=false) {
  const rows = new Map(b.numbers.map(n=>[n,problemReview(state,b,n)]));
  const numbers = weakOnly ? b.numbers.filter(n=>['×','△'].includes(rows.get(n)?.history.at(-1)?.result)) : b.numbers;
  return `<div class="actions">${btn('すべて','book-progress',b.id)}${btn('×・△のみ','book-weak',b.id)}${btn('問題を追加','book',b.id,'','plus')}</div><div class="section">`+
    (numbers.length ? numbers.map(n=>{
      const r=rows.get(n);
      return problemProgressRow(b,n,r,{weakOnly});
    }).join('') : empty(weakOnly?'×・△の問題はありません。':'「問題を追加」から問題番号を登録してください。','library'))+'</div>';
}
export function problemProgressRow(book,number,row,{weakOnly=false,section='',offset=0}={}) {
  return `<div class="row"><div><h3>${e(number)} · ${e(row?.history.at(-1)?.result??'未演習')}</h3>
    <small>${row?.due ? '次回 '+summaryDate(row.due) : ''}</small></div><div class="actions">
    ${['×','△','○'].map(result=>`<button type="button" class="btn" data-action="book-mark" data-id="${e(book.id)}" data-number="${e(number)}"
      data-section="${e(section)}" data-offset="${offset}" data-result="${result}" data-weak="${weakOnly}" aria-label="${e(number)}を${result}で記録">${result}</button>`).join('')}
    ${row ? btn('履歴','review-edit',row.id,'ghost') : ''}</div></div>`;
}
export function reviewForm(state,r={}) {
  return form('review-edit',input('教材・試験名','title',r.title,'text',required)+
    grid(subjectInput(state,r.subject),input('問題番号','number',r.number,'text',required),
      input('単元','unit',r.unit,'text','maxlength="200"'),modeField(r.mode??'shared',true),
      input('次回の復習日','due',r.due??today(),'date'))+
    check('共通テスト終了後も復習する','carry',r.carry)+
    (r.history?.length ? `<details><summary>復習履歴（${r.history.length} 件）</summary>
      ${r.history.slice().reverse().map(h=>`<p><small>${summaryDate(h.date)} · ${e(h.result)}</small></p>`).join('')}</details>` : ''),
  {id:r.id,actions:r.id ? btn('削除','delete-review',r.id,'danger ghost') : ''});
}
export function planForm(r={}) {
  return form('plan', input('取り組むこと','title',r.title,'text',required)+
    grid(input('日付','date',r.date??today(),'date','required'),input('予定時間（分）','minutes',r.minutes??25,'number','required min="0" max="720"'))+
    text('理由・メモ','reason',r.reason)+check('この予定を固定する','locked',Boolean(r.locked || r.auto)),{id:r.id});
}
export function universityForm(r={}) {
  const lines = rows => rows?.map(w=>`${w.subject}｜${w.rawMax}｜${w.points}`).join('\n');
  return form('university', grid(input('大学','name',r.name,'text',required),input('学部・学科','department',r.department,'text','maxlength="200"'),
    input('入試方式','method',r.method,'text','maxlength="200"'),input('試験日','date',r.date,'date'),
    input('換算合計の目標点','target',r.target,'number','min="0" max="1000000" step="any"'))+
    text('共通テスト配点（科目｜元の満点｜換算満点）','weights',lines(r.weights),'placeholder="1行1科目。募集要項を確認して入力"')+
    text('二次試験配点（科目｜元の満点｜換算満点）','secondary',lines(r.secondary))+
    '<p><small>同じ科目名と満点の演習記録が換算対象です。二次試験は大学・学部学科・入試方式も照合します。</small></p>',{id:r.id});
}
export function targetsForm(state) {
  const names = new Set([...state.settings.subjects.map(s=>s.name),...state.practices.map(r=>r.subject)]);
  const display = mode => Object.entries(state.settings.targets).filter(([key])=>key.startsWith(mode+':')).map(([key,value])=>key.slice(mode.length+1)+'｜'+value).join('\n');
  return form('targets',`<p><small>科目名と目標得点率（0〜100）を1行ずつ入力してください。<br>${e([...names].join('、'))}</small></p>`+
    text('共通テスト（科目｜目標得点率）','common',display('common'),'placeholder="例：物理｜85"')+
    text('二次試験（科目｜目標得点率）','secondary',display('secondary')));
}
export function backupStatus(operation) {
  if (!operation) return 'このブラウザでのJSON出力操作は未記録です。必要に応じてバックアップを作成してください。';
  const at=new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Tokyo'}).format(operation);
  const reminder=daysUntil(today(),today(operation))>=7 ? ' 前回の出力操作から7日以上経っています。' : '';
  return '最終出力操作 '+at+'（日本時間）。保存先でJSONファイルを確認してください。'+reminder;
}
export function settingsForm(state,backupOperation) {
  const s=state.settings;
  return form('settings',grid(select('表示テーマ','theme',[['system','端末設定'],['light','ライト'],['dark','ダーク']],s.theme),
    modeField(s.mode),input('1日の学習時間の目安（分）','budget',s.budget,'number','min="0" max="720" required')), {submit:'設定を保存'})+
    '<details><summary>科目と満点・タイマーの編集</summary>'+form('subjects',
      text('科目｜満点｜タイマー（分）、1行1科目','subjects',s.subjects.map(x=>[x.name,x.max,x.minutes].join('｜')).join('\n'))+
      '<small>初期値の英語リスニング30分は音声演習向けです。試験全体の時間は受験案内を確認してください。</small>')+'</details>'+
    `<div class="section actions">${btn('学習時間・段階を設定','study-settings')}</div><div class="section"><h3>データのバックアップ</h3><p><small>記録はこのブラウザに保存されます。ブラウザのデータ消去などで失われる場合があります。機種やブラウザを移る前にJSONを保存してください。</small></p>
      <p><small id="backup-operation-status" role="status">${e(backupStatus(backupOperation))}</small></p>
      <div class="actions section">${btn('JSONを保存','export')}${btn('JSONを復元','import')}${btn('演習CSVを保存','csv')}</div></div>`;
}
export function autoPicker(state,demo) {
  const keys=[demo,...state.keys];
  return `<p class="muted">演習が終わったら解答を入力してください。正答JSONを読み込むか、架空データで採点を試せます。</p>`+
    form('auto-open',select('採点する試験','key',keys.map(k=>[k.id,`${k.year}｜${k.title}${k.demo?'（架空・成績に保存されません）':''}`]),keys[0].id),
      {submit:'演習後の解答を入力',actions:btn('正答JSONを読み込む','key-import')+btn('正答未登録なら手動入力','practice')})+
    (state.keys.length ? '<details><summary>登録済み正答データを管理</summary>'+state.keys.map(k=>
      `<div class="row"><span>${e(k.title)}</span>${btn('削除','delete-key',k.id,'danger ghost')}</div>`).join('')+'</details>':'');
}
export function autoForm(key) {
  const groups = new Map();
  for (const q of key.questions) if (q.group) {
    if (!groups.has(q.group)) groups.set(q.group,new Set());
    groups.get(q.group).add(q.option);
  }
  return form('auto-grade',
    `<p><strong>${e(key.title)}</strong>${key.demo?'（架空・保存対象外）':''}</p><small>複数の値はカンマ区切り。未解答は空欄のまま採点できます。</small>`+
    [...groups].map(([group,options],i)=>select('選択問題：'+group,'g'+i,[['','選んでください'],...[...options]],'','required')).join('')+
    grid(...key.questions.map((q,i)=>input(q.number+`（${q.max}点${q.group?'・'+q.group+' '+q.option:''}）`,'q'+i,'','text','maxlength="200" autocomplete="off"'))),
    {id:key.id,submit:'採点する',actions:btn('試験選択へ','auto')});
}
export function autoResult(key,result) {
  return form('auto-save',`<p class="metric">${dec(result.score)} / ${dec(result.max)} 点</p>`+
    result.details.map(q=>`<div class="row"><p>${e(q.number)} · ${e(q.unit)}</p><p>${q.score===q.max?'○':q.score?'△':'×'} ${dec(q.score)} / ${dec(q.max)}</p></div>`).join('')+
    (key.demo?'<p>架空の採点結果です。この結果は成績や復習に含まれません。</p>':
      grid(input('演習日','date',today(),'date','required'),select('試行','attempt',Object.entries(ATTEMPT),'first'),modeField(key.type==='大学別過去問'?'secondary':'common'))),{
      id:key.id,submit:key.demo?'試験選択へ':'演習に保存',actions:btn('解答を入れ直す','auto-key',key.id)});
}
export function reportForm(state,flags={}) {
  const names = new Set([...state.settings.subjects.map(s=>s.name),...state.practices.map(r=>r.subject)]);
  return `<div class="filters" data-filter="report">${select('レポート','reportType',REPORTS.map((r,i)=>[String(i),r]),String(flags.type??0))}
    ${select('長さ','reportSize',[['short','短縮版'],['long','詳細版']],flags.detail?'long':'short')}
    ${select('科目（科目別用）','reportSubject',[['','すべて'],...names],flags.subject??'')}
    ${select('志望大学','reportUniversity',[['','第1志望'],...state.universities.map(u=>[u.id,u.name+' '+u.department])],flags.university??'')}</div>
    <label>コピー用テキスト<textarea id="report-result" rows="10" readonly>${e(reportText(state,flags))}</textarea></label>
    <div class="actions section">${btn('コピー','copy-report','','primary')}</div>`;
}
export function timerForm(state, exam=false) {
  const timer=state.timer;
  if (timer) return `<p>${e(timer.subject)} · ${timer.limit?'カウントダウン':'ストップウォッチ'} · ${timer.started===null?'一時停止中':'計測中'}</p>
    <p id="timer-value" class="timer-display" aria-label="タイマー表示"></p>
    <div class="actions">${btn(timer.started===null?'再開':'一時停止','timer-toggle')}${btn('終了・記録','timer-finish','','primary')}${btn('破棄','timer-discard','','danger ghost')}</div>
    <p id="timer-finished" class="section" hidden>設定時間に達しました。</p>`;
  return form('timer-start',grid(select('計測方法','kind',[['stopwatch','ストップウォッチ'],['countdown','カウントダウン']],exam?'countdown':'stopwatch'),
    subjectInput(state,state.settings.subjects[0].name),
    input('カウントダウンの分数','minutes',state.settings.subjects[0].minutes,'number','min="1" max="600" required'))+
    '<small>共通テストの初期値を変更できます。リスニングの30分は音声演習用です。画面を閉じている間の通知音は保証できません。</small>',
    {submit:'開始',actions:btn('手動で学習時間を記録','session')})+
    `<details><summary>学習時間の記録を編集</summary>${state.sessions.slice(-20).reverse().map(s=>
      `<div class="row"><div>${e(s.subject)} <small>${summaryDate(s.date)} · ${dec(s.minutes)} 分</small></div><div class="actions">${btn('編集','session',s.id)}${btn('削除','delete-session',s.id,'danger ghost')}</div></div>`).join('') || empty('記録がありません。','clock')}</details>`;
}
export function sessionForm(state,r={}) {
  const date = r.date ?? today();
  const plans = state.plans.filter(plan=>plan.date===date || plan.id===r.planId);
  return form('session',subjectInput(state,r.subject)+grid(input('学習日','date',date,'date','required'),
    input('学習時間（分）','minutes',r.minutes,'number','required min="0.01" max="1440" step="any"'))+
    '<details><summary>時間の用途（任意）</summary>'+select('個別に計測した内容','activity',[['','指定なし'],...ACTIVITIES],r.activity??'')+
      '<small>この内容だけを計測した場合に選びます。合計時間は指定なしで保存してください。</small></details>'+
    (plans.length ? select('同じ日の学習計画（任意）','planId',[['','関連なし'],...plans.map(p=>[p.id,p.title])],r.planId??'') : ''),
    {id:r.id,actions:r.finish ? '<input type="hidden" name="finish" value="1">' : ''});
}
