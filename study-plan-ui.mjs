import { PRIORITY_LABELS, strategyForDate } from './strategy.mjs';
import { examLabels, planLabel } from './exam-labels.mjs';
import { today, escape as e } from './core.mjs';
import { FOCUS, WEEKDAYS, weekday, studyStages, studyPlan } from './study-plan.mjs';
import { btn, check, form, grid, input, select, dec, summaryDate } from './ui.mjs';

export function scheduleForm(state) {
  const minutes = state.settings.weeklyMinutes ?? WEEKDAYS.map(()=>state.settings.budget);
  return form('study-settings',
    check('起動時にその日の計画を自動で作る','focusAuto',state.settings.focusAuto??true) +
    '<p>食事・休憩・睡眠を除いた学習時間を入力してください。休む曜日は0分にできます。</p>' +
    grid(...WEEKDAYS.map((d,i)=>input(d+'曜日（分）','weekday'+i,minutes[i],'number','min="0" max="720" required'))) +
    '<h3>段階の日程と学習方針</h3><p><small>各段階は次の開始日の前日までです。開始日は古い順に設定してください。</small></p>' +
    studyStages(state).map((stage,i)=>grid(
      input(`第${i+1}段階の開始日`,'start'+i,stage.start,'date','required'),
      select(`第${i+1}段階の方針`,'focus'+i,Object.entries(FOCUS),stage.focus))).join(''));
}

export function studyPreview(state) {
  const plan = studyPlan(state,today());
  const labels=examLabels(state);
  const school=state.settings.strategy?.school??[];
  const count = plan.days.reduce((n,day)=>n+day.rows.length,0);
  return form('study-apply',
    `<p>今日から8日分の案です。現在の演習結果と復習期限で再評価しました。${plan.replaced.length ? `未着手で固定していない自動予定 ${plan.replaced.length} 件を見直します。` : ''}</p>
    <p><small>手動・完了済み・固定・着手済み・時間記録済みの予定は保持します。計画の空き時間は休憩や調整に使えます。</small></p>`+
    plan.days.map(day=>{
      const active=[...strategyForDate(state.settings,day.date).active.values()];
      return `<section class="panel">
      <h3>${summaryDate(day.date)}（${WEEKDAYS[weekday(day.date)]}） · ${FOCUS[day.focus]}</h3>
      ${active.length ? `<p><small>科目の指定 · ${e(active.map(row=>row.subject+' '+PRIORITY_LABELS[row.level]).join('、'))}</small></p>` : ''}
      ${school.filter(row=>row.date===day.date).map(row=>`<p><small>学校演習 · ${e(row.subject)} · ${e(row.category)}</small></p>`).join('')}
      <p><small>上限 ${day.limit} 分 · 実績 ${dec(day.actual)} 分 · 既存予定分 ${dec(day.reserved)} 分 · 追加 ${day.rows.reduce((n,r)=>n+r.minutes,0)} 分</small></p>
      ${day.actual+day.reserved>day.limit ? '<p><small>実績と保持する予定が上限を超えているため、追加せずに調整できます。</small></p>' : ''}
      ${day.rows.length ? day.rows.map(row=>`<div class="row"><div><strong>${e(planLabel(row,labels))} · ${row.minutes} 分</strong><p><small>${e(row.reason)}</small></p></div></div>`).join('') :
        `<p class="muted">${day.days!==null && day.days<=0 ? '試験当日以降のため自動予定なし' : day.available<5 ? '追加の学習枠なし' : '追加できる課題なし'}</p>`}
    </section>`;
    }).join('')+
    `<p><small>追加する予定 ${count} 件</small></p>`,
    {submit:'この計画を反映',actions:btn('学習時間・段階を設定','study-settings')+btn('学習戦略','study-strategy')});
}
