const normalized = value => String(value??'').normalize('NFKC').toLowerCase();
const subjectKey = value => normalized(value).replace(/[・･\s]/g,'');
const shortSubjects = new Map(Object.entries({
  '数学ⅠA':'数ⅠA','数学ⅡBC':'数ⅡBC','数学ⅡB':'数ⅡB','英語リーディング':'英R',
  '英語リスニング':'英L','地理総合地理探究':'地理','地理探究':'地理','地理B':'地理B',
}).map(([name,label])=>[subjectKey(name),label]));

const commonTypes = {'共通テスト過去問':'本','共通テスト追試験':'追'};
export const examKey = (id,round) => id+':'+round;
export const officialTitle = (template,round) => `${template.title} 第${round}回`;
function shorten(text,limit) {
  const chars=[...text];
  return chars.length<=limit ? text : chars.slice(0,limit-1).join('')+'…';
}
const shortYear = year => (year>=2000 && year<2100 ? String(year).slice(2) : year)+'年';

function isPackV(template) {
  if (template.type!=='予想問題集') return false;
  const title=normalized(template.title).replace(/[ ・·：:｜|\-]/g,'');
  const match=/^(?:(?:19|20|21|22)\d{2}(?:年度?)?)?(?:共通テスト実戦問題パックv|駿台(?:共通テスト実戦問題パック|パック)v|vパック|パv)(.*)$/.exec(title);
  const subject=subjectKey(template.subject);
  return Boolean(match && (!match[1] || subjectKey(match[1])===subject ||
    subjectKey(match[1])===subjectKey(shortSubjects.get(subject)??'')));
}

function shortTitle(template, run, packYear=false) {
  const subject=shortSubjects.get(subjectKey(template.subject))??template.subject;
  const source=run.source??template.source;
  const confirmed=source?.status==='verified' || source?.status==='fictional';
  const common=Object.hasOwn(commonTypes,template.type);
  if (common) {
    const year=confirmed ? run.examYear??template.year : undefined;
    let session=confirmed ? commonTypes[template.type] : '';
    // A historic round number is an identifier, not an exam schedule.
    if (session==='本') {
      const named=[...normalized(template.title).matchAll(/第\s*([12])\s*日程/g)];
      const day=run.examDay ?? (template.runs.length===1 && named.length===1 ? named[0][1] : undefined);
      if (day) session+=day;
    }
    const needsRound=!session || (template.runs.length>1 && !run.examDay);
    return ['共テ',subject,year && shortYear(year),session,needsRound && `第${run.round}回`].filter(Boolean).join('-');
  }
  if (isPackV(template)) {
    return ['パV',subject,packYear && shortYear(template.year),run.round].filter(Boolean).join('-');
  }
  const title=template.title;
  const bookTitle=title.endsWith(subject)||title.endsWith(template.subject) ? shorten(title,30) : shorten(title,26)+'-'+subject;
  const examYear=confirmed && run.examYear;
  return [bookTitle,examYear && shortYear(examYear),`第${run.round}回`].filter(Boolean).join('-');
}

export function examLabels(state) {
  const recorded=new Set(state.practices.filter(row=>row.paper).map(row=>examKey(row.paper.templateId,row.paper.round)));
  const reserved=new Set(state.settings.reservedRuns??[]);
  const packYears=new Map();
  for (const template of state.practiceTemplates.filter(isPackV)) {
    for (const run of template.runs) {
      const key=shortTitle(template,run);
      if (!packYears.has(key)) packYears.set(key,new Set());
      packYears.get(key).add(template.year);
    }
  }
  const groups=new Map();
  const order=[];
  for (const template of state.practiceTemplates) for (const run of template.runs) {
    const key=examKey(template.id,run.round);
    const base=shortTitle(template,run);
    const title=packYears.get(base)?.size>1 ? shortTitle(template,run,true) : base;
    const entry={key,title,template,run,recorded:recorded.has(key),reserved:reserved.has(key)};
    if (!groups.has(title)) groups.set(title,[]);
    groups.get(title).push(entry);
    order.push(key);
  }
  const index=new Map();
  for (const group of groups.values()) {
    const publishers=new Map();
    const titles=new Map();
    for (const {template} of group) {
      publishers.set(template.publisher,(publishers.get(template.publisher)??0)+1);
      titles.set(template.title,(titles.get(template.title)??0)+1);
    }
    const suffixes=new Map(group.map(({key,template})=>[key,publishers.get(template.publisher)===1 ? shorten(template.publisher,15) :
      titles.get(template.title)===1 ? shorten(template.title,15) : key]));
    for (const entry of group) {
      const {key,template,run}=entry;
      let title=entry.title;
      if (group.length>1) {
        const suffix=suffixes.get(key);
        const duplicate=group.some(other=>other.key!==key && suffixes.get(other.key)===suffix);
        title+=`（${duplicate?key:suffix}）`;
      }
      const status=entry.recorded?'済':'未';
      const recordedLabel=entry.recorded?'演習済':'未演習';
      const label=title+'-'+status;
      const source=run.source??template.source;
      const notes=[entry.reserved && '直前用に確保',!template.curriculum || template.curriculum==='unknown' ? '課程未確認' : '',
        source?.status==='unverified' && '出典未確認'].filter(Boolean);
      const years=[template.year,run.examYear].filter(Number.isInteger).flatMap(year=>[year,year+'年',year+'年度']);
      index.set(key,{...entry,title,label,notes,
        search:normalized([label,recordedLabel,isPackV(template) && 'Vパック パックV',template.title,template.publisher,...years,template.subject,template.type,commonTypes[template.type]==='本'?'本試験':'',
          commonTypes[template.type]==='追'?'追試験':'',run.examDay && '第'+run.examDay+'日程',...notes].join(' '))});
    }
  }
  return new Map(order.map(key=>[key,index.get(key)]));
}

export function practiceLabel(row,index) {
  if (!row.paper) return row.title;
  const title=index.get(examKey(row.paper.templateId,row.paper.round))?.title??row.title;
  return title+'-済';
}

export function planLabel(plan,index) {
  const run=plan.auto?.run;
  return run ? index.get(examKey(run.templateId,run.round))?.label ?? plan.title : plan.title;
}

export function findExamOptions(index,query,status) {
  const tokens=normalized(query).trim().split(/\s+/u).filter(Boolean);
  return [...index.values()].filter(entry=>(!status || entry.recorded===(status==='recorded')) &&
    tokens.every(token=>entry.search.includes(token)));
}
