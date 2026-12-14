import { TYPES, daysUntil } from './core.mjs';

export const PRIORITY_LABELS = {highest:'最優先',high:'優先',normal:'通常',low:'抑制'};
const PRIORITY_POINTS = {highest:16,high:8,normal:0,low:-18};
const PREP_DAYS = 3;
const PREP_POINTS = 14;
export const PREDICTION_BOOK = '予想問題集';

export function emptyStrategy() {
  return {kind:'study-strategy',version:1,priorities:[],school:[]};
}

const object = value => value && typeof value==='object' && !Array.isArray(value);
const allowed = (value,keys) => object(value) && Object.keys(value).every(key=>keys.includes(key));
const label = value => typeof value==='string' && value.length<=200 && value.trim()===value && Boolean(value);
const identifier = value => typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(value);
const date = value => typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const validRows = (rows,check) => Array.isArray(rows) && rows.length<=500 &&
  rows.every(row=>check(row) && identifier(row.id) && label(row.subject)) && new Set(rows.map(row=>row.id)).size===rows.length;

function validPriority(row) {
  return allowed(row,['id','subject','level','start','end']) && typeof row.level==='string' && Object.hasOwn(PRIORITY_LABELS,row.level) &&
    (row.start===undefined || date(row.start)) && (row.end===undefined || date(row.end)) &&
    (!row.start || !row.end || row.start<=row.end);
}
function validSchool(row) {
  return allowed(row,['id','subject','date','category','templateId','round']) && date(row.date) && TYPES.includes(row.category) &&
    (row.templateId===undefined || (row.category===PREDICTION_BOOK && identifier(row.templateId))) &&
    (row.round===undefined || (row.templateId && Number.isInteger(row.round) && row.round>=1 && row.round<=999));
}

export function validateStrategy(data) {
  if (!allowed(data,['kind','version','priorities','school']) || data.kind!=='study-strategy' || data.version!==1 ||
      !validRows(data.priorities,validPriority) || !validRows(data.school,validSchool))
    throw Error('学習戦略JSONの形式を確認してください。');
  const bySubject=new Map();
  for (const entry of data.priorities) {
    const earlier=bySubject.get(entry.subject)??[];
    if (earlier.some(other=>(other.start??'0000-01-01')<=(entry.end??'9999-12-31') &&
      (entry.start??'0000-01-01')<=(other.end??'9999-12-31')))
      throw Error(entry.subject+'の優先期間が重複しています。');
    earlier.push(entry);
    bySubject.set(entry.subject,earlier);
  }
  return data;
}

export function strategyForDate(settings,date) {
  const {priorities,school}=settings.strategy??emptyStrategy();
  const active=new Map(priorities.filter(row=>(!row.start || row.start<=date) && (!row.end || row.end>=date))
    .map(row=>[row.subject,row]));
  const preparation=new Map();
  const reserved=new Map();
  for (const event of school) {
    if (event.category!==PREDICTION_BOOK || event.date<date) continue;
    const distance=daysUntil(event.date,date);
    if (distance>=1 && distance<=PREP_DAYS && (!preparation.has(event.subject) || event.date<preparation.get(event.subject).date))
      preparation.set(event.subject,event);
    if (event.templateId) {
      const key=event.round===undefined ? event.templateId : event.templateId+':'+event.round;
      if (!reserved.has(key)) reserved.set(key,new Set());
      reserved.get(key).add(event.subject);
    }
  }
  function held(templateId,round,subject) {
    return Boolean((reserved.get(templateId)?.has(subject) || reserved.get(templateId+':'+round)?.has(subject)));
  }
  return {
    held, active, preparation,
    points(subject,preparing=false) {
      return (PRIORITY_POINTS[active.get(subject)?.level]??0)+(preparing && preparation.has(subject)?PREP_POINTS:0);
    },
    suppresses(subject) { return active.get(subject)?.level==='low'; },
    reason(subject,preparing=false) {
      const rule=active.get(subject);
      const event=preparing && preparation.get(subject);
      return [
        rule && `科目設定で${PRIORITY_LABELS[rule.level]}${rule.start || rule.end ? `（${rule.start??'開始指定なし'}〜${rule.end??'終了指定なし'}）` : ''}`,
        event && `${event.date}の学校の予想問題演習に備えるため、過去問・弱点補強を優先`,
      ].filter(Boolean).join('。');
    },
  };
}

export function schoolMaterial(state,event) {
  if (!event.templateId) return undefined;
  const template=state.practiceTemplates.find(row=>row.id===event.templateId &&
    row.type===PREDICTION_BOOK && row.subject===event.subject);
  return template && (event.round===undefined || template.runs.some(run=>run.round===event.round)) ? template : undefined;
}
