const normalize = name => name?.normalize('NFKC').trim().toLowerCase();
const rangeText = ({from,to}) => from===to ? String(from) : from+'–'+to;
const targetKey = (bookId, sectionId, problem) => JSON.stringify([bookId,sectionId??null,problem??null]);

function sectionsOf(book) {
  return book.outline?.chapters.flatMap(chapter=>chapter.sections.map(section=>({chapter,section}))) ?? [];
}

function includesProblem(entries, problem) {
  return entries?.some(entry=>typeof entry==='string' ? entry===problem :
    /^\d+$/.test(problem) && Number(problem)>=entry.from && Number(problem)<=entry.to);
}

export function bookTarget(state, auto) {
  const book=state.books.find(b=>b.id===auto?.bookId);
  if (!book) return '';
  const choices=sectionsOf(book);
  const exact=auto.unit ? choices.filter(({section})=>section.unit===auto.unit || section.title===auto.unit) : [];
  const found=choices.find(({section})=>section.id===auto.sectionId) ??
    (!auto.sectionId && !auto.problem && exact.length===1 ? exact[0] : undefined);
  const pages=found?.section.pages ?? found?.chapter.pages;
  const problems=found?.section.problems;
  const problem=auto.problem && (auto.sectionId ? includesProblem(problems,auto.problem) : book.numbers?.includes(auto.problem)) ?
    auto.problem : undefined;
  const label=problem ?? (!auto.problem && problems?.length ?
    problems.map(entry=>typeof entry==='string'?entry:rangeText(entry)).join('、') : '');
  return [book.title,found?.chapter.title,found?.section.title ?? '節未確認',
    pages ? 'p. '+rangeText(pages) : book.pages || 'ページ未確認',
    label ? '問題 '+label : '問題番号未確認'].filter(Boolean).join(' · ');
}

// A completed section-only task records coverage of that section, without marking its individual problems.
export function shortMaterials(state, plans) {
  const used=new Set();
  const studied=new Set(state.reviews.filter(r=>r.bookId && r.history.length).map(r=>targetKey(r.bookId,null,r.number)));
  const index=new Map();
  for (const p of plans) {
    const auto=p.auto;
    if (auto?.bookId && (auto.kind==='short' || (auto.kind==='reinforce' && p.done))) {
      used.add(targetKey(auto.bookId,auto.sectionId,auto.problem));

    }
  }
  for (const book of state.books) {
    if (!index.has(book.subject)) index.set(book.subject,[]);
    const entries=index.get(book.subject);
    for (const item of sectionsOf(book)) entries.push({...item,book});
    if (book.numbers?.length || book.unit || book.pages) entries.push({book});
  }
  function pick(item, reference) {
    const entries=[...(index.get(item.subject)??[])];
    const unit=normalize(item.weak?.unit);
    const score=({book,section})=>{
      if (reference?.section && reference.book===book && reference.section===section) return 8;
      const related=unit && [section?.unit,section?.title,!section && book.unit].some(value=>value && normalize(value)===unit);
      return 4*Number(Boolean(related))+2*Number(Boolean(book.preferred))+Number(Boolean(section));
    };
    entries.sort((a,b)=>score(b)-score(a));
    for (const {book,section} of entries) {
      const auto={kind:'short',subject:item.subject,bookId:book.id,
        ...(section && {sectionId:section.id}),
        ...(section?.unit || book.unit ? {unit:section?.unit || book.unit} : {})};
      const registered=section ? section.problems : book.numbers;
      const unused=number=>!used.has(targetKey(book.id,section?.id,number)) && !studied.has(targetKey(book.id,null,number));
      for (const entry of registered??[]) {
        if (typeof entry==='string') {
          if (unused(entry)) return {...auto,problem:entry};
        } else {
          for (let n=entry.from;n<=entry.to;n++) if (unused(String(n))) return {...auto,problem:String(n)};
        }
      }
      if (!registered?.length && !used.has(targetKey(book.id,section?.id))) return auto;
    }
    return null;
  }
  return {pick,reserve(auto) {
    if (!auto?.bookId) return;
    used.add(targetKey(auto.bookId,auto.sectionId,auto.problem));

  }};
}
