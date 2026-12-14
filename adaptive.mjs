// All evidence is derived from snapshots. Never look up a newer exam definition here.
import { daysUntil, ordered, hasComparableScore, pct, today } from './core.mjs';
import { paperUnitStats, selectedErrors } from './paper.mjs';

const identity = r => r.paper ? JSON.stringify(['paper',r.paper.templateId,r.paper.round]) :
  r.answerKeyId ? JSON.stringify(['key',r.answerKeyId]) : null;
const assisted = r => r.aid==='help' || ['ヒントがあれば解答可能','解答・解説を見れば理解できる','解説を見ても理解できない'].includes(r.ability);
const independent = r => !assisted(r) && (r.aid==='solo' || r.ability==='自力で完答');

// Apply before filtering by date, curriculum or attempt. Keep the original history intact.
export function classifiedAttempts(records) {
  const seen=new Set();
  return ordered(records).reverse().map(r=>{
    const key=identity(r);
    if (!key) return r;
    const repeat=seen.has(key);
    seen.add(key);
    return repeat && r.attempt==='first' ? {...r,attempt:'redo',duplicateFirst:true} : r;
  }).reverse();
}

function manualUnits(row) {
  const units=new Map();
  for (const detail of row.details?.length ? row.details : [row]) {
    const unit=detail.unit || row.unit;
    if (!unit || !Number.isFinite(detail.score)) continue;
    const item=units.get(unit) ?? {unit,count:0,confirmedErrors:0,lossCount:0,loss:0,totals:0,totalLoss:0};
    if (row.details?.length) {
      item.count++;
      item.lossCount++;
      if (detail.score<detail.max) item.confirmedErrors++;
      item.loss+=detail.max-detail.score;
    } else {
      item.totals++;
      item.totalLoss+=detail.max-detail.score;
    }
    units.set(unit,item);
  }
  return [...units.values()].map(item=>({...item,errors:item.confirmedErrors}));
}

export const reviewInMode=(r,mode)=>r.mode===mode || r.mode==='shared' || (mode==='secondary' && r.carry);
// Only the newest status of each identifiable question affects the plan.
// The review screen retains every record and its original due date.
export function currentReviews(state,date,mode,practices) {
  practices??=new Map(state.practices.map(r=>[r.id,r]));
  const current=new Map();
  for (const row of state.reviews) {
    if (!reviewInMode(row,mode)) continue;
    const r=practices.get(row.practiceId);
    if (r && r.date>date) continue;
    const mark=row.history.findLast(h=>!h.date || h.date<=date);
    if (!mark && row.history.length) continue;
    const key=r && identity(r) ? JSON.stringify([identity(r),row.number||row.paperKey]) :
      row.bookId ? JSON.stringify(['book',row.bookId,row.sectionId??'',row.number]) : row.id;
    const previous=current.get(key);
    if (previous && (previous.mark?.date??'')>(mark?.date??'')) continue;
    current.set(key,{row,mark,r});
  }
  return [...current.values()];
}

export function learningEvidence(state,date=today(),mode=state.settings.mode) {
  const rows=classifiedAttempts(state.practices.filter(r=>r.date<=date && r.mode===mode));
  const practices=new Map(state.practices.map(r=>[r.id,r]));
  const recent=rows.filter(r=>daysUntil(date,r.date)<=45 && !r.paper?.unverified && !r.estimated);
  const first=recent.filter(r=>r.attempt==='first' && r.paper?.curriculum!=='old' && !assisted(r) && hasComparableScore(r));
  const units=new Map();
  const get=(subject,unit,curriculum='unknown')=>{
    const key=JSON.stringify([subject,unit,curriculum]);
    if (!units.has(key)) units.set(key,{subject,unit,curriculum,runs:0,checkedRuns:0,count:0,errors:0,
      confirmedErrors:0,loss:0,lossCount:0,totals:0,totalLoss:0,redo:0,help:0,types:new Set(),refs:[],
      latestMiss:'',latestSuccess:'',clean:[],reviews:[],books:0,reinforced:'',failed:''});
    return units.get(key);
  };
  for (const r of recent) {
    const summary=r.paper ? paperUnitStats([r]) : manualUnits(r);
    for (const item of summary) {
      const u=get(r.subject,item.unit,item.curriculum);
      if (assisted(r)) { u.help++; continue; }
      if (r.attempt==='redo') {
        u.redo++;
        if ((item.errors || item.loss>0) && r.date>u.failed) u.failed=r.date;
        if (item.count && !item.errors && independent(r)) u.latestSuccess ||= r.date;
        continue;
      }
      u.runs++;
      u.types.add(r.type);
      if (item.count) u.checkedRuns++;
      for (const name of ['count','errors','confirmedErrors','lossCount','loss','totals','totalLoss']) u[name]+=item[name]??0;
      if (item.errors || item.loss>0 || item.totalLoss>0) u.latestMiss ||= r.date;
      if (item.count && !item.errors && independent(r) && identity(r)) {
        u.clean.push(r.date);
      }
    }
    if (r.paper && !assisted(r)) for (const error of selectedErrors(r.paper)) {
      if (error.unit) get(r.subject,error.unit,r.paper.curriculum).refs.push(...error.references);
    }
  }

  const pending=[];
  const matching=(subject,unit)=>[...units.values()].filter(u=>u.subject===subject && u.unit===unit && u.curriculum!=='old');
  for (const {row,mark,r} of currentReviews(state,date,mode,practices)) {
    if (r?.paper?.unverified) continue;
    if (row.due && mark && mark.result!=='○' && r?.paper?.curriculum!=='old') pending.push(row);
    if (!row.unit || !mark) continue;
    const found=row.bookId ? matching(row.subject,row.unit) : [];
    const targets=found.length ? found : [get(row.subject,row.unit,r?.paper?.curriculum)];
    for (const u of targets) {
      if (row.bookId) u.books++;
      // Initial × created when saving a mistake is not a second review result.
      if (r && row.history.length===1 && !mark.planId && mark.result!=='○') continue;
      u.reviews.push(mark);
      if (mark.result!=='○' && mark.date>u.failed) u.failed=mark.date;
    }
  }
  for (const p of state.plans) {
    if (!p.done || p.auto?.kind!=='reinforce' || !p.auto.unit) continue;
    const when=p.completedOn??p.date;
    if (when>date || daysUntil(date,when)>45) continue;
    for (const u of matching(p.auto.subject,p.auto.unit)) {
      if (when>u.reinforced) u.reinforced=when;
      if (['手応え △','手応え ×'].includes(p.completedNote) && when>u.failed) u.failed=when;
    }
  }
  for (const u of units.values()) {
    u.loss=Math.round(u.loss*100)/100;
    u.rate=u.count ? u.confirmedErrors/u.count : null;
    u.reviews.sort((a,b)=>b.date.localeCompare(a.date));
    const lastError=u.failed>u.latestMiss ? u.failed : u.latestMiss;
    const enough=u.count>=5 && u.checkedRuns>=2;
    const successes=u.clean.filter(d=>d>lastError).length;
    const reviewed=u.reviews.some(h=>h.result==='○' && h.date>=lastError);
    const improving=(successes || reviewed || u.latestSuccess>lastError) && !u.reviews.some(h=>h.result!=='○' && h.date>=lastError);
    const trained=u.reinforced && u.reinforced>=lastError;
    if (!enough) u.status='データ不足';
    else if (successes>=2) u.status='定着確認済み';
    else if (lastError && improving) u.status='改善傾向';
    else if (trained || (u.books && u.failed && u.failed>=u.latestMiss)) u.status='補強中';
    else if (u.rate>=.2 && u.confirmedErrors>=2) u.status='重点補強';
    else u.status='要確認';
    u.priority=u.status==='重点補強' ? 5+Math.min(4,u.loss/5) :
      u.status==='補強中' ? 3 : u.status==='改善傾向' ? 1 :
      u.status==='要確認' && lastError ? 2 : 0;
  }
  return {rows,first,units:[...units.values()],pending};
}

export function subjectEvidence(state,date) {
  const {rows,first,units,pending}=learningEvidence(state,date);
  const course=new Map(rows.map(r=>[r.id,r.paper?.curriculum]));
  const {mode,subjects,targets}=state.settings;
  const weights=new Map((state.universities[0]?.[mode==='common'?'weights':'secondary']??[])
    .map(w=>[w.subject,w.points]));
  const max=Math.max(1,...weights.values());
  const names=new Set([...subjects.map(s=>s.name),...rows.map(r=>r.subject),
    ...state.practiceTemplates.filter(t=>t.mode===mode).map(t=>t.subject),...pending.map(r=>r.subject)]);
  return [...names].map((subject,index)=>{
    const scores=first.filter(r=>r.subject===subject).slice(0,3);
    const n=scores.length;
    const average=n ? scores.reduce((v,r)=>v+pct(r.score,r.max),0)/n : null;
    const target=targets[mode+':'+subject];
    const gap=target!=null && n ? Math.max(0,target-average) : 0;
    const last=rows.find(r=>r.subject===subject)?.date;
    const stale=last ? Math.min(21,daysUntil(date,last)) : 21;
    const evidence=units.filter(u=>u.subject===subject && u.curriculum!=='old');
    const settled=new Set(evidence.filter(u=>u.status==='定着確認済み').map(u=>JSON.stringify([u.unit,u.curriculum])));
    const open=pending.filter(r=>r.subject===subject && !settled.has(JSON.stringify([r.unit,course.get(r.practiceId)??'unknown'])));
    const weak=evidence.filter(u=>u.priority>=2).sort((a,b)=>b.priority-a.priority || b.rate-a.rate)[0];
    const unit=weak?.unit || open.find(r=>r.unit)?.unit;
    const corroboration=weak ? [weak] : evidence.filter(u=>u.unit===unit);
    const weight=weights.get(subject)??0;
    return {index,subject,first:n,gap,average,maintain:n===3 && average>=(target??80),weight,relativeWeight:weight/max,
      last,stale,pending:open,weak,unit,refs:corroboration.flatMap(u=>u.refs),
      weakness:Math.max(Math.min(7,open.length*2),...evidence.map(u=>u.priority)),
      minutes:subjects.find(s=>s.name===subject)?.minutes??null};
  });
}

export function priority(item,focus,planned=0) {
  return Math.min(16,item.gap*.4)*[0,.25,.5,1][item.first]+item.relativeWeight*6+item.stale*.6+
    item.weakness*(focus==='repair'?1.25:1)+(item.first<3?(focus==='survey'?12:5):0)-14*planned;
}
