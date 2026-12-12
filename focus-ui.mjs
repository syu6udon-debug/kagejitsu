import { today, escape as e } from './core.mjs';
import { dayLimit, examDate } from './study-plan.mjs';
import { nextFocus, focusAuto, focusStarted, focusReviews, focusReviewDone, planSubject, measuredMinutes, remainingForToday } from './focus.mjs';
import { btn, form, input, select, dec } from './ui.mjs';

const kindLabels={review:'復習',reinforce:'弱点補強',short:'短時間学習'};
const range=({from,to})=>from===to ? String(from) : from+'–'+to;
function bookTarget(state, plan) {
  const book=state.books.find(b=>b.id===plan.auto?.bookId);
  if (!book) return '';
  const choices=book.outline?.chapters.flatMap(chapter=>chapter.sections.map(section=>({chapter,section}))) ?? [];
  const exact=choices.filter(({section})=>section.unit===plan.auto.unit || section.title===plan.auto.unit);
  const found=choices.find(({section})=>section.id===plan.auto.sectionId) ?? (!plan.auto.sectionId && exact.length===1 ? exact[0] : null);
  const pages=found?.section.pages ?? found?.chapter.pages;
  const problems=found?.section.problems;
  return [book.title,found?.chapter.title,found?.section.title??'節未確認',pages ? 'p. '+range(pages) : book.pages || 'ページ未確認',
    problems?.length ? '問題 '+problems.map(p=>typeof p==='string'?p:range(p)).join('、') : '問題番号未確認'].filter(Boolean).join(' · ');
}
function targetLine(state,plan) {
  if (plan.auto?.kind==='review') {
    const list=focusReviews(state,plan);
    return list.length ? list[0].title+' · '+list[0].number+(list.length>1?' ほか'+(list.length-1)+'問':'') : '';
  }
  return bookTarget(state,plan);
}

export function nextAction(state) {
  const date=today();
  const row=nextFocus(state,date);
  const plans=state.plans.filter(p=>p.date===date);
  const limit=dayLimit(state.settings,date);
  const exam=examDate(state);
  const total=state.sessions.filter(r=>r.date===date).reduce((sum,r)=>sum+r.minutes,0);
  const complete=plans.filter(p=>p.done).length;
  let body='';
  if (row) {
    const kind=row.auto?.run ? (row.auto.run.attempt==='redo'?'解き直し':'初見') : kindLabels[row.auto?.kind] ?? '予定';
    const target=targetLine(state,row);
    body=`<p class="focus-meta">${e(planSubject(row,state))} · ${kind} · 約${row.minutes}分</p>
      <h2>${e(row.title)}</h2>
      ${btn(focusStarted(state,row)?'学習を再開':'学習開始','focus-start',row.id,'primary')}
      ${target?`<p class="focus-target">${e(target)}</p>`:''}
      ${row.reason?`<details><summary>提案理由</summary><p class="muted">${e(row.reason)}</p></details>`:''}`;
  } else {
    const done=plans.length>0 && complete===plans.length;
    const message=done?'本日の計画完了':limit===0?'今日は学習枠がありません':exam && date>=exam && !plans.length?'本日の自動学習予定はありません':
      !plans.length?'今日の学習予定はありません':'残りの時間に合う課題がありません';
    const action=done || (exam && date>=exam && !plans.length && limit>0) ? '' :
      plans.some(p=>!p.done) ? btn('残りを調整','focus-revise','','ghost') :
      btn(focusAuto(state.settings)?'学習時間を確認':'学習時間と自動計画を設定','study-settings','','ghost');
    body=`<h2>${message}</h2>${action}`;
  }
  return `<section id="next-action" class="panel focus-card" aria-label="次の学習"><p class="eyebrow">NEXT ACTION</p>${body}</section>
    <section class="panel section"><h2>今日の進捗</h2><p>${complete} / ${plans.length} 件完了 · 学習実績 ${dec(total)} 分 / ${limit} 分</p></section>`;
}

export function focusTimeField(state, plan) {
  const minutes=state.timer?.planId===plan.id && state.timer.started===null ? measuredMinutes(state.timer) : '';
  return input('今回の学習時間（分）','focusMinutes',minutes,'number','min="0" max="1440" step="0.01" inputmode="decimal"')+
    '<p><small>空欄なら今回の計測時間を使います。既に別に記録した時間を足す必要はありません。</small></p>';
}

export function focusWork(state, plan) {
  const timer=state.timer?.planId===plan.id ? state.timer : null;
  const reviews=focusReviews(state,plan);
  const pending=reviews.filter(row=>!focusReviewDone(row,plan));
  const review=plan.auto?.kind==='review';
  const target=bookTarget(state,plan);
  const exam=plan.auto?.run && state.practiceTemplates.some(t=>t.id===plan.auto.run.templateId&&t.runs.some(r=>r.round===plan.auto.run.round));
  return `<div class="fields"><p>${e(plan.title)}</p>${target?`<p>${e(target)}</p>`:''}
    ${!target && plan.auto?.kind==='reinforce'?'<p class="muted">確認できる参考書・ページがない場合は、手元の教材で補強できます。</p>':''}
    ${review ? (reviews.length ? reviews.map(row=>`<div class="row"><div>${e(row.title)} · ${e(row.number)}<p><small>${e(row.unit)}</small></p></div>
      <div class="actions">${pending.includes(row)?['×','△','○'].map((label,i)=>btn(label,['focus-x','focus-part','focus-ok'][i],row.id)).join('') :
        '<small>記録済み</small>'}</div></div>`).join('') : '<p class="muted">現在登録されている復習対象はありません。</p>') : ''}
    ${timer?'<p id="focus-clock" class="metric" aria-label="経過時間"></p>':''}
    <div class="actions">${!state.timer || timer?btn(timer?.started!=null?'計測を一時停止':timer?'計測を再開':'時間を計測','focus-clock',plan.id):'<small>別の学習を計測中です。</small>'}</div>
    ${review && pending.length ? '<p><small>○・△・×を記録すると、この課題を完了できます。</small></p>' : ''}
    ${!review && plan.auto?.kind!=='reinforce' ? `<div class="actions">${btn(exam?'自己採点・結果を記録':'演習を記録','focus-record',plan.id,'primary')}</div>` : ''}
    ${!exam && (!review || !pending.length) ? form('focus-finish',
      (plan.auto?.kind==='reinforce' ? select('学習の手応え','result',[['','未入力'],'○','△','×']) : '')+focusTimeField(state,plan),
      {id:plan.id,submit:'この課題を完了'}) : ''}
    <div class="actions">${btn('休憩する','focus-pause',plan.id,'ghost')}${btn('後回しにする','focus-defer',plan.id,'ghost')}</div></div>`;
}

export function focusSummary(state, plan, minutes) {
  const day=today();
  const plans=state.plans.filter(p=>p.date===day);
  const finished=plans.filter(p=>p.done).length;
  const total=state.sessions.filter(s=>s.date===day).reduce((sum,s)=>sum+s.minutes,0);
  const next=nextFocus(state,day);
  return `<div class="fields"><p><strong>${e(plan.title)}</strong></p>
    <p>${e(plan.completedNote??'完了')} · 今回 ${minutes>0?dec(minutes)+'分':'時間未入力'}</p>
    <p>今日 ${finished} / ${plans.length} 件完了 · 学習実績 ${dec(total)} 分</p>
    ${next?`<p>次の課題　<strong>${e(next.title)}</strong></p>`:finished===plans.length && finished?'<p><strong>本日の計画完了</strong></p>':
      `<p>次に開始できる課題はありません${remainingForToday(state,day)===0?'（学習枠を消化済み）':''}。</p>`}
    <div class="actions">${next?btn('次の学習へ','focus-start',next.id,'primary')+btn('次を後回し','focus-defer',next.id,'ghost'):finished===plans.length?'':btn('残りを調整','focus-revise','','ghost')}
    ${btn('休憩・終了','close', '', 'ghost')}</div></div>`;
}
