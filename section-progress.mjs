export const SECTION_RESULTS = {'studied':'学習済','○':'○','△':'△','×':'×'};
export const sectionKey = (bookId,sectionId) => JSON.stringify([bookId,sectionId]);
export const rangeText = ({from,to}) => from===to ? String(from) : from+'–'+to;

export function bookSections(book) {
  return book.outline?.chapters.flatMap(chapter=>chapter.sections.map(section=>({book,chapter,section})))??[];
}

export function locateSection(state,bookId,sectionId) {
  const book=state.books.find(row=>row.id===bookId);
  return book && bookSections(book).find(({section})=>section.id===sectionId);
}

export function sectionHistory(state) {
  const bySection=new Map();
  for (const row of state.sectionProgress??[]) {
    const key=sectionKey(row.bookId,row.sectionId);
    if (!bySection.has(key)) bySection.set(key,[]);
    bySection.get(key).push(row);
  }
  return bySection;
}

export function sectionDateProgress(state, date) {
  const history=sectionHistory(state);
  const weak=[];
  for (const entries of history.values()) {
    const last=entries.findLast(row=>row.date<=date);
    if (last && ['×','△'].includes(last.result)) {
      const target=locateSection(state,last.bookId,last.sectionId);
      if (target) weak.push({...target,last});
    }
  }
  return weak.sort((a,b)=>Number(b.last.result==='×')-Number(a.last.result==='×') ||
    a.last.date.localeCompare(b.last.date));
}

export function includesProblem(entries,number) {
  return Boolean(entries?.some(entry=>typeof entry==='string' ? entry===number :
    /^[1-9]\d*$/.test(number) && Number(number)>=entry.from && Number(number)<=entry.to));
}

// Count and page over the registered ranges. Overlapping ranges and literal
// numbers are deduplicated without creating stored problem records.
export function sectionProblemPage(section, offset=0, limit=24) {
  const numbers=[];
  const entries=section.problems??[];
  let position=0;
  function add(number) {
    if (position>=offset && numbers.length<limit) numbers.push(number);
    position++;
    return position>offset+limit;
  }
  for (const [index,entry] of entries.entries()) {
    const earlier=entries.slice(0,index);
    if (typeof entry==='string') {
      if (!includesProblem(earlier,entry) && add(entry)) break;
    } else {
      for (let n=entry.from;n<=entry.to;n++) {
        const number=String(n);
        if (!includesProblem(earlier,number) && add(number)) return {numbers,more:true};
      }
    }
  }
  return {numbers,more:position>offset+limit};
}

export function problemReview(state,book,number,sectionId) {
  const matches=state.reviews.filter(r=>r.bookId===book.id && r.number===number);
  if (sectionId) {
    const scoped=matches.find(r=>r.sectionId===sectionId);
    if (scoped) return scoped;
  } else {
    const legacy=matches.find(r=>!r.sectionId);
    if (legacy) return legacy;
  }
  if (!matches.length) return undefined;
  const owners=bookSections(book).filter(({section})=>includesProblem(section.problems,number));
  if (owners.length!==1) return undefined;
  return sectionId ? matches.find(r=>!r.sectionId) : matches.find(r=>r.sectionId===owners[0].section.id);
}

export function sectionRecord(state,target,{id,date,result,note,planId}) {
  if (!Object.hasOwn(SECTION_RESULTS,result)) throw Error('学習状況を選んでください。');
  if (planId && state.sectionProgress?.some(r=>r.planId===planId)) throw Error('この計画はすでに記録されています。');
  const {book,chapter,section}=target;
  const entry={id,date,result,bookId:book.id,sectionId:section.id,bookTitle:book.title,subject:book.subject,
    chapterTitle:chapter.title,sectionTitle:section.title,unit:section.unit??book.unit??'',
    ...(section.pages && {pages:section.pages}),...(note && {note}),...(planId && {planId})};
  (state.sectionProgress??=[]).push(entry);
  return entry;
}

export function undoSectionRecord(state,entry) {
  const last=state.sectionProgress?.findLast(r=>r.bookId===entry.bookId && r.sectionId===entry.sectionId);
  if (last?.id!==entry.id) throw Error('その節に新しい記録があります。');
  state.sectionProgress=state.sectionProgress.filter(r=>r.id!==entry.id);
  state.sessions=state.sessions.filter(r=>r.id!==entry.id);
  if (entry.planId) {
    const plan=state.plans.find(p=>p.id===entry.planId);
    if (plan?.done && plan.completedNote==='節の記録 '+SECTION_RESULTS[entry.result] && plan.completedOn===entry.date) {
      plan.done=false;
      delete plan.completedNote;
      delete plan.completedOn;
    }
  }
}
