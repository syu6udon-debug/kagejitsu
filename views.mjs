import { bookSections, problemReview, sectionHistory, sectionKey } from './section-progress.mjs';
import { examLabels, practiceLabel, planLabel } from './exam-labels.mjs';
import { bookTarget } from './study-material.mjs';
import { learningEvidence } from './adaptive.mjs';
import { nextAction } from './focus-ui.mjs';
import { knowledgePanel } from './knowledge-ui.mjs';
import { paperResult, paperUnitStats, selectedErrors, paperError, referenceSuggestions } from './paper.mjs';
import {
  escape as e, today, daysUntil, EXAM_FIRST, EXAM_LAST, ordered, dueReviews, activeReviews,
  pct, targetFor, latest, unitStats, conversion, hasComparableScore,
} from './core.mjs';
import { CURRICULUM, startedIds, expiredPlan } from './study-plan.mjs';
import { icon, btn, link, pageHead, sectionHead, empty, panel, pill, select, input, MODE, ATTEMPT, dec, compactDate, summaryDate } from './ui.mjs';

export const pages = [
  ['home','HOME','ホーム'], ['practice','PRACTICE','演習'], ['library','LIBRARY','教材'],
  ['analytics','ANALYTICS','分析'], ['review','REVIEW','復習・計画'],
];
const nav = (page, mobile) => pages.map(([key,en,jp]) => `<a class="nav-link" href="#${key}" ${key === page ? 'aria-current="page"' : ''}>${icon(key)}<span>${jp}</span>${mobile ? '' : `<small>${en}</small>`}</a>`).join('');
export function chrome(page, state, storageOK) {
  document.querySelector('#sidebar').innerHTML = `<div class="brand"><img src="./assets/icon-192.png" alt=""><div><strong>陰実</strong><small>KAGEJITSU</small></div></div>
    <nav class="nav-list" aria-label="メインナビゲーション">${nav(page, false)}</nav>
    <div class="sidebar-bottom">${btn('設定', 'settings', '', 'ghost', 'settings')}<p class="storage">${storageOK ? '端末内に保存' : '端末内保存を確認してください'}</p></div>`;
  document.querySelector('#bottom').innerHTML = nav(page, true);
  const [,,jp] = pages.find(row => row[0] === page);
  const date = new Intl.DateTimeFormat('ja-JP', { timeZone:'Asia/Tokyo', month:'long', day:'numeric', weekday:'short' }).format();
  document.querySelector('#topbar').innerHTML = `<div class="top-path">${icon(page)}<span>${jp}</span></div>
    <div class="actions"><small>${date}</small>${btn('', 'settings', '', 'icon-only ghost', 'settings')}</div>`;
}
function practiceRow(row, labels, actions = false) {
  let detail = '';
  if (actions) {
    const errors = row.paper ? selectedErrors(row.paper) : [];
    const missed = row.paper ? errors.slice(0,5).map(item=>item.number).join('、') :
      row.wrong || row.details.filter(d=>d.score<d.max).map(d=>d.number).join('、');
    if (missed) detail = '誤答・部分点 ' + missed +
      (errors.length > 5 ? ` ほか ${errors.length-5} 問` : '');
    else if (row.paper) {
      const result=paperResult(row.paper);
      detail = row.paper.confirmed && !result.conflictingConfirmation
        ? (result.useInferred ? '全問正解（丸つけ確認済み）' : '登録項目に誤答の選択なし') : '誤答未確認';
    }
  }
  return `<div class="row${actions?' with-actions':''}"><div><h3>${e(practiceLabel(row,labels))}</h3><small>${summaryDate(row.date)} · ${row.paper?'':e(row.subject)+' · '+e(row.type)+' · '}${ATTEMPT[row.attempt]}</small>
    ${actions ? `<p><small>${MODE[row.mode]}${row.aid==='help'?' · 解説などを参照':row.aid==='solo'?' · 自力':''}${row.unit ? ' · ' + e(row.unit) : ''}${detail ? ' · ' + e(detail) : ''}</small></p>` : ''}</div>
    <div><div class="value">${row.score===null ? '未入力' : dec(row.score)} <small>/ ${dec(row.max)}</small></div>${row.paper?.unverified ? pill('配点未確認') : row.estimated ? pill('推定') : ''}</div>
    ${actions ? `<div class="actions">${btn('編集','practice',row.id)}${btn('削除','delete-practice',row.id,'danger ghost')}</div>` : ''}</div>`;
}
function metric(glyph, label, value, suffix, detail) {
  return `<article class="card"><p class="card-label"><span class="icon-tile">${icon(glyph)}</span>${label}</p>
    <p class="metric">${value}${suffix ? `<span>${suffix}</span>` : ''}</p><small>${detail}</small></article>`;
}
function planRow(state, row, labels, full = false) {
  const target=row.auto?.kind==='short'?bookTarget(state,row.auto):'';

  return `<div class="row with-actions"><div><h3>${e(planLabel(row,labels))}</h3><small>${summaryDate(row.date)} · ${row.minutes} 分${row.auto?' · 自動':''}${row.locked?' · 固定':''}</small>
    ${target ? `<p><small>${e(target)}</small></p>` : ''}
    ${row.reason ? `<details><summary>計画の理由</summary><small>${e(row.reason)}</small></details>` : ''}</div><div class="actions">
    ${row.auto?.run && !row.done ? btn('この回を記録','plan-practice',row.id) : ''}
    ${row.deferredOn===today() && !row.done ? btn('後回しを解除して開始','focus-start',row.id) : ''}
    ${row.auto?.reviewIds ? btn('復習対象','plan-reviews',row.id) : ''}
    ${row.auto?.bookId && state.books.some(b=>b.id===row.auto.bookId && b.outline) ? btn('参考書の目次','outline',row.auto.bookId) : ''}
    ${btn('時間を記録','plan-time',row.id,'ghost')}
    ${row.done && row.completedNote ? pill('完了') : btn(row.done ? '未完了に戻す' : '完了','toggle-plan',row.id,'ghost',row.done ? '' : 'check')}
    ${full ? btn('編集','plan',row.id) + btn('削除','delete-plan',row.id,'danger ghost') : ''}</div></div>`;
}
export function home(state) {
  const labels=examLabels(state);
  const date = today();
  const first = state.universities[0];
  const mode = state.settings.mode;
  const exam = mode === 'common' ? '大学入学共通テスト' : (e(first?.name) || '二次試験');
  const examDate = mode === 'common' ? (date === EXAM_LAST ? EXAM_LAST : EXAM_FIRST) : first?.date;
  const distance = examDate ? daysUntil(examDate, date) : null;
  const latestRows = ordered(state.practices);
  const row = latestRows.find(r => r.mode === mode);
  const next = dueReviews(state, date);
  const plans = state.plans.filter(r => r.date === date);
  const weak = unitStats(state,state.practices.filter(r=>!r.estimated)).filter(r => r.score < r.max).slice(0, 3);
  const target = row && hasComparableScore(row) && targetFor(state, row.subject, row.mode);
  const gap = target == null || !hasComparableScore(row) ? null : Math.round((target - pct(row.score, row.max)) * 10) / 10;
  const secondary = first?.date ? daysUntil(first.date, date) : null;
  const overview = `<section class="hero"><div><h1>陰の実力を解き放て！</h1>
    </div>
    <div class="hero-count"><p>${exam}</p><div>${distance == null || distance < 0 ? '' : `<strong>${distance}</strong><span>日</span>`}</div>
    <small>${distance == null ? '試験日未設定' : distance < 0 ? '終了' : mode === 'common' ? '2027.01.16 – 17' : summaryDate(examDate)}</small></div></section>
    `;
  return `${nextAction(state,labels)}
    <div class="actions section">${link('学習計画','review')}
      ${plans.some(p=>!p.done)?btn('今日の残りを調整','focus-revise','','ghost'):''}</div>
    <div class="section">${overview}</div>
    <div class="cards">
    ${metric('analytics','最新の演習',row?.score===null ? '未入力' : row ? dec(row.score) : '—',row ? '/ ' + dec(row.max) + (row.paper?.unverified ? '（配点未確認）' : row.estimated ? '（推定）' : '') : '',row ? e(row.subject) : '記録なし')}
    ${metric('review','今日までの復習',next.length,'問',`今後 ${activeReviews(state,date).length - next.length} 問`)}
    ${metric('target','目標得点との差',gap == null ? '—' : gap <= 0 ? '達成' : dec(gap),gap > 0 ? 'ポイント' : '',gap == null ? '目標と成績を登録すると表示' : e(row.subject) + ' · 目標 ' + dec(target) + '%')}
    </div>
    <div class="split section">
      <div>
      <section class="panel stacked">${sectionHead('最近の演習',link('演習履歴','practice'))}
        ${latestRows.length ? latestRows.slice(0,4).map(r => practiceRow(r,labels)).join('') : empty('演習を記録すると、ここに表示されます。')}</section>
      <section class="panel stacked">${sectionHead('復習予定',link('復習へ','review'))}
        ${next.length ? next.slice(0,3).map(r=>reviewRow(state,r,false)).join('') : empty('今日までに復習する問題はありません。','review')}</section></div>
      <div><details class="panel"><summary>試験日程</summary>
        <div class="row"><div><h3>大学入学共通テスト</h3><small>2027/01/16・17</small></div>${pill(date > EXAM_LAST ? '終了' : date >= EXAM_FIRST ? '試験当日' : 'あと ' + daysUntil(EXAM_FIRST,date) + ' 日')}</div>
        <div class="row"><div><h3>${e(first?.name || '二次試験')}</h3><small>${e(first?.department)} · ${summaryDate(first?.date)}</small></div>${pill(secondary == null ? '日程未設定' : secondary < 0 ? '終了' : 'あと ' + secondary + ' 日')}</div>
      </details>
      <section class="panel stacked">${sectionHead('単元の振り返り',link('分析へ','analytics'))}
        ${weak.length ? weak.map(w => `<div class="row"><div><h3>${e(w.unit)}</h3><small>${e(w.subject)} · ${ATTEMPT[w.attempt] ?? '教材'} · ${w.count} 件${w.count<5?'（少数）':''}</small></div>${pill(pct(w.score,w.max)+'%')}</div>`).join('') : empty('単元別の誤答や得点は分析から確認できます。','target')}
      </section></div>
    </div>
    <div class="actions section">${btn('演習を記録','practice','','ghost')}
      ${state.practiceTemplates.length ? btn('テンプレートから記録','paper-pick','','ghost') : ''}
      ${btn('学習タイマー','timer','','ghost')}</div>`;
}
const subjects = state => [...new Set([...state.settings.subjects.map(s => s.name), ...state.practices.map(r => r.subject), ...state.books.map(b => b.subject)])];
function filters(state, selected, allTypes) {
  return select('科目','subject',[['','すべて'],...subjects(state)], selected.subject) +
    select('試験モード','mode',[['','すべて'],...Object.entries(MODE).slice(0,2)],selected.mode) +
    select('区分','type',[['','すべて'],...allTypes],selected.type) +
    select('試行','attempt',[['','すべて'],...Object.entries(ATTEMPT)],selected.attempt) +
    select('課程','curriculum',[['','すべて'],...Object.entries(CURRICULUM)],selected.curriculum);
}
const filtered = (state, flags) => ordered(state.practices).filter(row => Object.entries(flags).every(([key,value]) => !value || (key==='curriculum' ? (row.paper?.curriculum??'unknown')===value : row[key]===value)));
export function practice(state, flags, allTypes) {
  const labels=examLabels(state);
  const rows = filtered(state, flags);
  return pageHead('演習') +
    `<div class="actions">${btn('テンプレートから記録','paper-pick','','primary')}${btn('手動で記録','practice','','','plus')}</div>
    <details class="compact-details"><summary>自動採点・タイマー</summary><div class="actions">${btn('自動採点','auto')}${btn('試験タイマー','timer','exam','','clock')}</div></details>
    <details class="compact-details"><summary>テンプレートの管理</summary>${btn('演習テンプレートJSONを読み込む','template-import')}</details>
    <section class="panel section">${sectionHead('演習履歴')}
    <div class="filters" data-filter="practice">${filters(state,flags,allTypes)}</div>
    ${rows.length ? rows.map(r => practiceRow(r,labels,true)).join('') : empty('該当する演習記録はありません。')}</section>`;
}
export function filteredBooks(state, flags) {
  return state.books.filter(b => (!flags.subject || b.subject===flags.subject) &&
    [b.title,b.unit,b.edition,b.subject,...(b.outline?.chapters.flatMap(c=>[c.title,...c.sections.flatMap(s=>[s.title,s.unit])]) ?? [])]
      .join(' ').toLowerCase().includes((flags.query ?? '').toLowerCase()));
}
export function library(state, flags) {
  const rows = filteredBooks(state,flags);
  return pageHead('教材') +
    `<div class="actions">${btn('教材を登録','book','','primary','plus')}${btn('参考書の目次JSONを読み込む','outline-import')}</div>
    <section class="panel section"><div class="filters" data-filter="library">
    ${input('教材名・単元で検索','query',flags.query,'search')}${select('科目','subject',[['','すべて'],...subjects(state)],flags.subject)}</div>
    <div id="books">${books(state,rows)}</div></section>`;
}
export function books(state, rows) {
  const history=sectionHistory(state);
  return rows.length ? rows.map(b => {
    const statuses=new Map(b.numbers.map(number=>[number,problemReview(state,b,number)?.history.at(-1)?.result]).filter(([,result])=>result));
    const sections=bookSections(b);
    const covered=sections.filter(({section})=>history.has(sectionKey(b.id,section.id))).length;
    const linkTitle = state.books.find(row => row.id === b.linked)?.title;
    const solved = [...statuses.values()].filter(s => s === '○').length;
    return `<div class="row with-actions"><div><h3>${e(b.title)}</h3><small>${e([b.subject,b.unit,b.edition,b.pages,linkTitle && '関連: '+linkTitle].filter(Boolean).join(' · '))}</small>
      <p><small>${sections.length?`記録した節 ${covered} / ${sections.length} · `:''}問題一覧の自力正解 ${solved} / ${b.numbers.length} 問${statuses.size ? ' · 要補強 ' + [...statuses.values()].filter(s => s === '×' || s === '△').length + ' 問' : ''}</small></p></div>
      <div class="actions">${b.outline ? btn('目次','outline',b.id) : ''}${btn('問題・進捗','book-progress',b.id)}${btn('編集','book',b.id)}${btn('削除','delete-book',b.id,'danger ghost')}</div></div>`;
  }).join('') : empty('該当する教材はありません。','library');
}
function reviewRow(state, r, full = true) {
  const paper = state.practices.find(item=>item.id===r.practiceId)?.paper;
  const error = paper && paperError(paper,r.paperKey);
  const books = error ? referenceSuggestions(state,error.references).filter(item=>item.book) : [];
  const related = books.map(({book,section})=>book.title+'「'+section.title+'」').join('、');
  return `<div class="row"><div><h3>${e(r.title)} · ${e(r.number)}</h3><small>${e(r.subject)}${r.unit ? ' · ' + e(r.unit) : ''} · ${r.due ? summaryDate(r.due) : '日程なし'}
    ${r.history.length ? ' · ' + e(r.history.at(-1).result) : ''}</small>${related ? `<p><small>参考書 ${e(related)}</small></p>` : ''}</div><div class="actions">
    ${full ? btn('×','mark-x',r.id) + btn('△','mark-part',r.id) + btn('○','mark-ok',r.id) : ''}
    ${btn('詳細','review-edit',r.id,'ghost')}</div></div>`;
}
export function review(state) {
  const labels=examLabels(state);
  const date = today();
  const due = dueReviews(state,date);
  const upcoming = activeReviews(state,date).filter(r=>r.due>date);
  const unmastered = state.reviews.filter(r=>['×','△'].includes(r.history.at(-1)?.result));
  const plans = [...state.plans].sort((a,b)=>a.date.localeCompare(b.date));
  const started=startedIds(state);
  const expired=plans.filter(p=>expiredPlan(p,date,started));
  const open=plans.filter(p=>!p.done && !expiredPlan(p,date,started));
  const todayPlans=open.filter(p=>p.date<=date);
  const future=open.filter(p=>p.date>date);
  const completed=plans.filter(p=>p.done);
  const list=(title,rows,render,blank)=>`<details class="panel section"><summary>${title}（${rows.length}）</summary>
    ${rows.length ? rows.map(render).join('') : empty(blank)}</details>`;
  return pageHead('復習・計画') +
    `<div class="actions">${btn('自動計画を作成・見直す','study-preview','','primary')}${btn('学習時間・段階を設定','study-settings')}${btn('学習戦略','study-strategy')}${btn('学習計画を追加','plan','','','plus')}${btn('復習問題を追加','review-edit','','','plus')}</div>
    <div class="split section">
      ${panel('今日の学習計画',todayPlans.length ? todayPlans.map(p=>planRow(state,p,labels,true)).join('') : empty('今日の計画はありません。','calendar'))}
      ${panel('今日までの復習',due.length ? due.map(r=>reviewRow(state,r)).join('') : empty('期限を迎えた復習はありません。','review'))}
    </div>
    ${list('今後の学習計画',future,p=>planRow(state,p,labels,true),'今後の予定はありません。')}
    ${list('今後の復習',upcoming,r=>reviewRow(state,r,false),'今後の予定はありません。')}
    ${list('未克服の問題',unmastered,r=>reviewRow(state,r,false),'×・△の問題はありません。')}
    ${expired.length ? list('過去の未実施予定',expired,p=>`<div class="row"><div><strong>${e(planLabel(p,labels))}</strong><p><small>${summaryDate(p.date)} · 未実施</small></p></div>
      ${btn('削除','delete-plan',p.id,'danger ghost')}</div>`,'') : ''}
    ${list('達成済み',completed,p=>planRow(state,p,labels,true),'達成済みの課題はありません。')}
    ${knowledgePanel(state)}`;
}
function chart(values, label) {
  if (!values.length) return empty('表示できる記録はありません。','analytics');
  const height = 132;
  const points = values.map((v,i) => [values.length === 1 ? 255 : 30 + i*455/(values.length-1), 15 + (100 - v.value)*.9]);
  return `<svg class="chart" viewBox="0 0 510 ${height}" role="img" aria-label="${e(label + '。' + values.map(v=>v.date + ' ' + v.value).join('、'))}">
    ${[100,50,0].map(n=>`<line class="gridline" x1="28" x2="490" y1="${15+(100-n)*.9}" y2="${15+(100-n)*.9}"/><text x="1" y="${19+(100-n)*.9}">${n}</text>`).join('')}
    <polyline class="series" points="${points.map(p=>p.join(',')).join(' ')}"/>
    ${points.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="4"><title>${e(values[i].date)} · ${values[i].value}</title></circle>`).join('')}
    ${values.length > 1 ? `<text x="30" y="125">${compactDate(values[0].date)}</text>` : ''}<text x="${values.length === 1 ? 255 : 485}" y="125" text-anchor="end">${compactDate(values.at(-1).date)}</text></svg>`;
}
function aggregate(rows, values, key, labels = {}) {
  return values.map(value => {
    const set = rows.filter(r=>r[key]===value);
    const avg = set.length ? dec(set.reduce((sum,r)=>sum+pct(r.score,r.max),0)/set.length) + '%' : '—';
    return `<div class="row"><div><h3>${e(labels[value] ?? value)}</h3><small>${set.length} 件</small></div><p class="value">${avg}</p></div>`;
  }).join('');
}
function universityCard(state, u) {
  const result = conversion(state,u);
  const section = (label,s) => `<div class="row"><div><h3>${label}</h3><small>${s.entries.map(r=>e(r.subject)+': '+(r.available ? dec(r.value)+' / '+dec(r.points)+(r.estimated ? '（推定）' : '') : '得点未入力・満点不一致')).join(' · ')}</small></div>
    ${pill(!s.entries.length ? '配点未設定' : s.complete ? dec(s.subtotal)+' / '+dec(s.max) : '未集計')}</div>`;
  return `<div class="panel stacked"><div class="spread"><div><h3>${e(u.name)} ${e(u.department)}</h3><small>${e(u.method || '入試方式未設定')} · ${summaryDate(u.date)}</small></div>
    <div class="actions">${btn('編集','university',u.id)}${btn('削除','delete-university',u.id,'danger ghost')}</div></div>
    ${section('共通テスト換算',result.common)}${section('二次試験換算',result.secondary)}
    <p><small>参考合計 ${result.total === null ? '未集計' : dec(result.total) + ' / ' + dec(result.common.max + result.secondary.max) + ' 点'}
     · 目標 ${u.target === null ? '未設定' : dec(u.target)+' 点'}${result.gap === null ? '' : result.gap > 0 ? ' · あと '+dec(result.gap)+' 点' : ' · 目標達成'}</small></p></div>`;
}
function paperAnalysis(records,labels) {
  const paperRows = records.filter(r=>r.paper);
  if (!paperRows.length) return '';
  const scoreRows = [];
  for (const row of paperRows) {
    const {indices,sectionScores}=paperResult(row.paper);
    for (const i of indices) {
      const section = row.paper.sections[i];
      if (sectionScores[i]!==null) scoreRows.push(`<div class="row"><div><h3>${e(practiceLabel(row,labels))} · 大問 ${e(section.number)}</h3>
        <small>${summaryDate(row.date)} · ${e(section.field??'分野未入力')} · ${ATTEMPT[row.attempt]}</small></div>
        ${pill(`${dec(sectionScores[i])} / ${dec(section.points)} 点（${row.paper.unverified ? '配点未確認' : pct(sectionScores[i],section.points)+'%'}）`)}</div>`);
    }
  }
  const units = paperUnitStats(paperRows).sort((a,b) =>
    a.subject.localeCompare(b.subject,'ja') || a.unit.localeCompare(b.unit,'ja') || a.attempt.localeCompare(b.attempt));
  return `<div class="split section">${panel('大問別得点',scoreRows.join('')||empty('大問別の得点は未入力です。'))}
    ${panel('紙の演習の単元別集計','<p><small>誤答件数は出題数にも左右されます。演習数と誤答率は全問の丸つけを確認した記録から、失点は採点を確定できた小問から集計します。</small></p>'+
      (units.map(r=>`<div class="row"><div><h3>${e(r.unit)}</h3><small>${e(r.subject)} · ${ATTEMPT[r.attempt]} · ${CURRICULUM[r.curriculum]}</small>
        <p><small>演習数 ${r.count ? r.count+'問' : '未確認'} · 誤答率 ${r.rate===null ? '未算出' : pct(r.confirmedErrors,r.count)+'%（'+r.confirmedErrors+'/'+r.count+'問）'}
        ${r.count && r.count<5 ? ' · 少数の記録' : ''}</small></p>
        <p><small>失点 ${r.lossCount ? dec(r.loss)+'点（算出できた '+r.lossCount+'問）' : '未確定'}${r.errors>r.confirmedErrors ? ' · 全問未確認の誤答 '+(r.errors-r.confirmedErrors)+'件' : ''}</small></p>
      </div>${pill('誤答 '+r.errors+'件')}</div>`).join('')||
      empty('単元が分かる採点記録はありません。')))}</div>`;
}
function adaptivePanel(state,flags) {
  const mode=flags.mode || state.settings.mode;
  const {units,rows}=learningEvidence(state,today(),mode);
  const visible=units.filter(u=>(!flags.subject || flags.subject===u.subject) &&
    (!flags.curriculum || flags.curriculum===u.curriculum)).sort((a,b)=>b.priority-a.priority);
  const duplicates=rows.filter(r=>r.duplicateFirst).length;
  const highlights=visible.filter(u=>u.status!=='データ不足').slice(0,3);
  return `<section class="panel section">
    <h2>弱点と改善状況</h2>
    ${highlights.length ? `<div class="rollup">${highlights.map(u=>pill(u.subject+' '+u.unit+' · '+u.status)).join('')}</div>` :
      '<p><small>弱点や改善傾向の判定には、初見の記録を増やしてください。</small></p>'}
    <details class="compact-details" id="adaptive-evidence">
    <summary>学習計画の根拠 · 単元別の状態</summary>
    <p><small>${MODE[mode]} · 直近45日間の初見と最新の復習結果。区分・試行の絞り込みに関係なく全区分を照合します。旧課程は参考表示です。</small></p>
    <p><small>同じ回の初見の再登録は解き直し扱い（このモードの全期間で ${duplicates} 件）。推定点・配点未確認・解説参照は初見の評価から外します。下の履歴集計は記録時の区分です。</small></p>
    ${visible.map(u=>`<div class="row"><div>
      <strong>${e(u.subject)} · ${e(u.unit)}</strong> ${pill(u.status)}
      <p><small>${CURRICULUM[u.curriculum]} · 初見 ${u.runs} 回（問題数を確認できた回 ${u.checkedRuns}） · ${e([...u.types].join('、'))}</small></p>
      <p><small>確認 ${u.count} 問 · 誤答率 ${u.count?pct(u.confirmedErrors,u.count)+'%（'+u.confirmedErrors+'問）':'未算出'} · 確認した失点 ${u.lossCount?dec(u.loss)+'点':'未確定'}${u.totals?' · 単元合計のみ '+u.totals+'件（失点 '+dec(u.totalLoss)+'点）':''}${u.errors>u.confirmedErrors?' · 別に丸つけ未完の誤答 '+(u.errors-u.confirmedErrors)+'問':''}</small></p>
      <p><small>別の初見回での自力全問正解 ${u.clean.length} 回 · 解き直し ${u.redo} 回 · ヒントなどを参照 ${u.help} 回</small></p>
      <p><small>最近の復習 ${u.reviews.slice(0,3).map(h=>summaryDate(h.date)+' '+h.result).join('、')||'未記録'} · 教材で記録 ${u.books} 問${u.reinforced?' · 補強 '+summaryDate(u.reinforced):''}</small></p>
    </div></div>`).join('')||empty('評価できる単元の記録がありません。')}
    <p><small>確認できた初見が2回未満または5問未満ならデータ不足とします。定着確認には最後の誤答後、別々の試験回で自力正解の明示が2回必要です。解答時の状況が未記録の正解は、定着の根拠に含めません。</small></p>
  </details></section>`;
}
export function analytics(state, flags, allTypes) {
  const records = filtered(state,flags);
  const rows = records.filter(hasComparableScore);
  const latestBy = [...new Map(rows.map(r=>[r.mode+':'+r.subject,r])).keys()].map(key=>rows.find(r=>r.mode+':'+r.subject===key));
  const groups = new Set(rows.map(r=>r.mode+':'+r.subject+':'+r.type+':'+r.attempt+':'+(r.paper?.curriculum??'unknown')));
  const timeline = groups.size === 1 ? rows.slice(0,12).reverse().map(r=>({date:r.date,value:pct(r.score,r.max)})) : [];
  const units = unitStats(state,records.filter(r=>!r.estimated)).filter(w=>!flags.subject || w.subject===flags.subject);
  const causes = Object.entries(rows.reduce((total,r)=>{ if (r.cause) total[r.cause]=(total[r.cause] ?? 0)+1; return total; },Object.create(null))).sort((a,b)=>b[1]-a[1]);
  const sessions = Object.entries(state.sessions.reduce((total,r)=>{ total[r.date]=(total[r.date] ?? 0)+r.minutes; return total; },Object.create(null))).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,14);
  const common = state.settings.subjects.map(s=>({subject:s,record:latest(state,s.name,'common',hasComparableScore)}));
  const complete = common.every(({subject,record})=>record?.max===subject.max);
  const commonTotal = complete ? `${dec(common.reduce((n,x)=>n+x.record.score,0))} / ${dec(common.reduce((n,x)=>n+x.subject.max,0))} 点（科目別の最新値による参考合計）` :
    `未集計（登録済み・満点一致 ${common.filter(({subject,record})=>record?.max===subject.max).length} / ${common.length} 科目）`;
  return pageHead('成績分析') +
    `<div class="actions">${btn('ChatGPT用レポート','report','','ghost')}${btn('目標得点率','targets')}${btn('志望校を追加','university','','','plus')}</div>
    <section class="panel section"><h2>演習データ</h2><div class="filters" data-filter="analytics">${filters(state,flags,allTypes)}</div>
    <p><small>共通テスト参考合計：${commonTotal}</small></p>
    ${latestBy.length ? latestBy.map(r=>{
      const rate=pct(r.score,r.max); const t=targetFor(state,r.subject,r.mode); const delta=t==null?'未設定':t<=rate?'達成':`あと ${dec(t-rate)} ポイント`;
      return `<div class="row"><div><h3>${e(r.subject)} <small>${MODE[r.mode]}</small></h3><small>${e(r.type)} · ${ATTEMPT[r.attempt]} · ${CURRICULUM[r.paper?.curriculum??'unknown']} · 目標 ${t==null?'':dec(t)+'% · '}${delta}${r.estimated?' · 推定':''}</small><div class="progress" aria-hidden="true"><span style="width:${rate}%"></span></div></div><p class="value">${dec(r.score)} / ${dec(r.max)} <small>${rate}%</small></p></div>`;
    }).join('') : empty('該当する演習記録はありません。')}</section>
    <div class="split section">
      ${panel('得点率の推移',groups.size>1 ? empty('科目・モード・区分・試行・課程で絞り込むと、同じ分類の記録を比較できます。','analytics') : chart(timeline,'得点率（%）'))}
      ${panel('単元別得点率（推定を除く）／教材の自力正解率',units.length ? units.map(w=>`<div class="row"><div><h3>${e(w.unit)} · ${e(w.subject)}</h3><small>${ATTEMPT[w.attempt] ?? w.kind} · ${w.count} 件${w.count<5?'（少数）':''}${w.kind==='演習'?' · 失点 '+dec(w.max-w.score)+' 点':' · 自力正解数 '+w.score}</small></div>${pill(pct(w.score,w.max)+'%')}</div>`).join('') : empty('単元のデータがありません。'))}</div>
    ${adaptivePanel(state,flags)}
    ${records.some(row=>row.paper) ? `<details class="section"><summary>大問・小問別の分析</summary>${paperAnalysis(records,examLabels(state))}</details>` : ''}
    <div class="split section">
      ${panel('試行別・試験区分別の平均得点率','<p><small>異なる試験や科目では、難易度・出題範囲が異なります。</small></p>'+aggregate(rows,Object.keys(ATTEMPT),'attempt',ATTEMPT)+aggregate(rows,allTypes,'type'))}
      <div>${panel('主な失点原因',causes.length?causes.map(([label,count])=>`<div class="row"><span>${e(label)}</span>${pill(count+' 件')}</div>`).join(''):empty('失点原因が未入力です。'))}
      <div class="section">${panel('学習時間と復習状況',`<p><small>期限到来 ${dueReviews(state).length} 問 · 今後 ${activeReviews(state).length-dueReviews(state).length} 問 · 復習段階を完了 ${state.reviews.filter(r=>r.step===4).length} 問</small></p>`+
        (sessions.length ? sessions.map(([date,minutes])=>`<div class="row"><span>${summaryDate(date)}</span>${pill(dec(minutes)+' 分')}</div>`).join('') : empty('学習時間の記録はありません。','clock')))}</div></div></div>
    <section class="section">${sectionHead('志望校別の換算得点')}
    <p class="muted">科目別の最新記録から換算します。配点は募集要項で確認して入力してください。</p>
    <div class="section">${state.universities.map(u=>universityCard(state,u)).join('') || empty('志望校が未登録です。','flag')}</div></section>`;
}

export const REPORTS = ['今日の学習報告','直近7日間の学習分析','科目別弱点分析','志望大学別対策','共通テスト総合対策','二次試験対策'];
const prompts = ['明日の優先課題を、理由と所要時間つきで3つ提案してください。','直近の記録から伸びと停滞を読み取り、来週の配分を提案してください。','失点が多い単元の補強順と、復習後の確認方法を提案してください。','換算配点と目標差を踏まえ、優先配分を提案してください。未設定の配点は推定しないでください。','共通テストの科目別の得点率と失点原因をもとに、時間配分と優先課題を提案してください。','二次試験の解答状況と失点原因をもとに、記述演習の優先課題を提案してください。'];
export function reportText(state,{ type=0, detail=false, subject='', university='' }={}) {
  const date = today();
  const from = type===0 ? date : new Date(Date.parse(date)-6*86400000).toISOString().slice(0,10);
  const u = state.universities.find(row=>row.id===university) ?? state.universities[0];
  const records = ordered(state.practices).filter(r=>r.date>=from&&r.date<=date &&
    (type!==2||!subject||r.subject===subject) && (type!==4||r.mode==='common') &&
    (type!==5||r.mode==='secondary') && (type!==3||!u||r.mode==='common'||r.university===u.name));
  const cap = detail ? 20 : 5;
  const due = dueReviews(state,date).filter(r=>(type!==2||!subject||r.subject===subject) &&
    (type!==4||r.mode!=='secondary') && (type!==5||r.mode!=='common'||r.carry));
  const units = unitStats(state,records.filter(r=>!r.estimated)).filter(r=>r.score<r.max && (type!==2||!subject||r.subject===subject));
  const minutes = state.sessions.filter(r=>r.date>=from&&r.date<=date&&(type!==2||!subject||r.subject===subject)).reduce((s,r)=>s+r.minutes,0);
  const converted = u && conversion(state,u);
  const causes = records.reduce((m,r)=>r.cause ? m.set(r.cause,(m.get(r.cause)??0)+1):m,new Map());
  return [
    `# ${REPORTS[type]} ｜ ${from}〜${date} (JST)`,
    `共通テスト：${date>EXAM_LAST?'終了':date>=EXAM_FIRST?'試験当日':'あと '+daysUntil(EXAM_FIRST,date)+' 日'}`,
    u && `志望：${u.name} ${u.department}${u.date ? ' / 二次試験 '+u.date+'（残り '+Math.max(0,daysUntil(u.date,date))+' 日）' : ''}`,
    type===3 && converted && `参考換算合計：${converted.total==null?'未集計':dec(converted.total)+' 点'} ／ 目標差：${converted.gap==null?'未集計':dec(converted.gap)+' 点'}`,
    `学習時間：${dec(minutes)} 分 ／ 期限到来の復習：${due.length} 問`,
    '## 演習記録（新しい順）',
    ...(records.length ? records.slice(0,cap).map(r=>{
      const target=targetFor(state,r.subject,r.mode);
      return `- ${r.date} ${r.subject}・${MODE[r.mode]}・${r.type}・${ATTEMPT[r.attempt]}：${r.score===null ? '得点未入力' : r.score+'/'+r.max}${r.paper?.unverified?'（配点未確認）':r.estimated?'（推定）':''}${target==null||!hasComparableScore(r)?'':'、目標差 '+dec(target-pct(r.score,r.max))+'ポイント'}${r.unit?'、'+r.unit:''}${r.cause?'、'+r.cause:''}${detail&&r.ability?'、'+r.ability:''}`;
    }) : ['- 記録なし']),
    causes.size>0 && '主な失点原因：'+[...causes].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([c,n])=>`${c} ${n} 件`).join('、'),
    units.length>0 && '見直し候補：'+units.slice(0,detail?10:3).map(w=>`${w.subject} ${w.unit} ${pct(w.score,w.max)}%（${w.kind} ${w.count}件）`).join('、'),
    due.length>0 && '復習予定：'+due.slice(0,detail?10:3).map(r=>`${r.title} ${r.number}`).join('、'),
    detail && state.books.length>0 && '教材：'+state.books.filter(b=>type!==2||!subject||b.subject===subject).map(b=>b.title).slice(0,12).join('、'),
    '## 相談したいこと', prompts[type],
  ].filter(Boolean).join('\n');
}
