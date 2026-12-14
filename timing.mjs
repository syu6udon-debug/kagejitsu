import { classifiedAttempts } from './adaptive.mjs';
import { daysUntil, ordered } from './core.mjs';

export const ACTIVITIES=[
  ['solve','初見のフル演習（解答のみ）'],['redo','解き直し（解答のみ）'],
  ['mark','自己採点'],['explain','解説確認'],['reinforce','参考書による補強'],['review','誤答の復習（1問）'],
];

// A session is a sample only when its purpose is known. Combine interruptions
// before taking the median. Untagged full papers are whole-task samples only.
export function durationModel(state,date) {
  const samples=new Map();
  const key=(subject,activity)=>JSON.stringify([subject,activity]);
  function add(subject,activity,when,minutes) {
    if (!subject || !minutes || when>date || daysUntil(date,when)>90) return;
    const name=key(subject,activity);
    if (!samples.has(name)) samples.set(name,[]);
    samples.get(name).push({date:when,minutes});
  }
  const groups=new Map();
  for (const s of state.sessions) {
    if (s.date>date) continue;
    if (s.planId) {
      if (!groups.has(s.planId)) groups.set(s.planId,[]);
      groups.get(s.planId).push(s);
    } else if (s.activity) add(s.subject,s.activity,s.date,s.minutes);
  }
  const attempts=classifiedAttempts(state.practices.filter(r=>r.mode===state.settings.mode && r.date<=date));
  const records=new Map(attempts.filter(r=>r.planId).map(r=>[r.planId,r]));
  for (const r of attempts) {
    if (r.planId || !r.minutes || r.paper?.unverified || r.paper?.curriculum==='old') continue;
    const subject=state.settings.subjects.find(s=>s.name===r.subject);
    if (r.max===subject?.max && ['共通テスト過去問','共通テスト追試験','予想問題集','模擬試験','大学別過去問'].includes(r.type)) {
      add(r.subject,r.attempt==='redo'?'redo':'solve',r.date,r.minutes);
    }
  }
  const reviews=new Map(state.reviews.map(r=>[r.id,r]));
  for (const p of state.plans) {
    const sessions=groups.get(p.id);
    if (!p.done || !sessions || (p.completedOn??p.date)>date) continue;
    const {subject,kind,run,reviewIds=[]}=p.auto??{};
    const marked=sessions.filter(s=>s.activity);
    const total=list=>list.reduce((v,s)=>v+s.minutes,0);
    const last=list=>list.map(s=>s.date).sort().at(-1);
    if (marked.length) {
      for (const [activity] of ACTIVITIES) {
        const part=marked.filter(s=>s.activity===activity);
        if (part.length && part.every(s=>s.subject===part[0].subject)) add(part[0].subject,activity,last(part),total(part));
      }
      continue;
    }
    if (kind==='practice' && run) {
      const record=records.get(p.id);
      const template=state.practiceTemplates.find(t=>t.id===run.templateId);
      if (record?.paper?.unverified || record?.paper?.curriculum==='old' || (!record && template && template.mode!==state.settings.mode)) continue;
      add(subject,(record?.attempt??run.attempt)+'Total',last(sessions),total(sessions));
      if (record?.minutes) add(subject,record.attempt==='redo'?'redo':'solve',record.date,record.minutes);
    } else if (kind==='reinforce') add(subject,'reinforce',last(sessions),total(sessions));
    else if (kind==='review' && reviewIds.length) {
      const rows=reviewIds.map(id=>reviews.get(id));
      if (rows.every(r=>r && r.subject===rows[0].subject && r.history.some(h=>h.planId===p.id)))
        add(rows[0].subject,'review',last(sessions),total(sessions)/rows.length);
    }
  }
  const medians=new Map();
  for (const [name,rows] of samples) {
    if (rows.length<3) continue;
    const values=ordered(rows).slice(0,9).map(r=>r.minutes).sort((a,b)=>a-b);
    const k=Math.floor(values.length/2);
    medians.set(name,(values[k]+values[values.length-1-k])/2);
  }
  function estimate(subject,activity,base) {
    const median=medians.get(key(subject,activity));
    return median===undefined ? base : Math.ceil(Math.max(.75*base,Math.min(1.5*base,median)));
  }
  function paper(item,attempt) {
    const {subject,minutes}=item;
    const extra=Math.max(5,Math.ceil(minutes*.2));
    const solve=attempt==='first'?'solve':'redo';
    const exam=estimate(subject,solve,minutes);
    const mark=estimate(subject,'mark',Math.ceil(extra/2));
    const explain=estimate(subject,'explain',Math.floor(extra/2));
    const totalKey=attempt+'Total';
    const parts=[solve,'mark','explain'].some(name=>medians.has(key(subject,name)));
    const limit=attempt==='first' ? minutes : 0;
    const heading=limit ? `本番形式 ${limit} 分（科目設定）／` : '';
    if (!parts && medians.has(key(subject,totalKey))) {
      const predicted=estimate(subject,totalKey,minutes+extra);
      const total=Math.max((limit||minutes)+5,predicted);
      return {total,reason:heading+'演習・自己採点・解説確認の合計 '+predicted+' 分（実績から。内訳未確認）'};
    }
    const total=Math.max(limit,exam)+mark+explain;
    const solving=parts && medians.has(key(subject,solve)) ? '解答時間の予測 ' : '演習 ';
    return {total,reason:heading+solving+exam+' 分＋自己採点・解説確認 '+(mark+explain)+' 分'+(parts?'（実績を反映）':'')};
  }
  return {estimate,paper};
}
