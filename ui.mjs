import { escape as e } from './core.mjs';
const paths = {
  home: '<path d="m3 10 9-7 9 7v10H3zM9 20v-6h6v6"/>',
  practice: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6m-6 4h3"/>',
  library: '<path d="M3 5h5a4 4 0 0 1 4 4v12a4 4 0 0 0-4-4H3zm18 0h-5a4 4 0 0 0-4 4v12a4 4 0 0 1 4-4h5z"/>',
  analytics: '<path d="M4 4v16h16M8 15v-4m4 4V8m4 7V5"/>',
  review: '<path d="M20 11a8 8 0 1 0-2 6m2 2v-5h-5m-3-6v4l-3 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9 3-1 3-3 1-2 4 2 2v4l4 3 3-1 3 1 4-3v-4l2-2-2-4-3-1-1-3z"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  calendar: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4m8-4v4m-7 7h6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  flag: '<path d="M5 21V4h13l-3 4 3 4H5"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
};
export const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? ''}</svg>`;
export const btn = (label, action, id = '', cls = '', glyph = '') => `<button type="button" data-action="${e(action)}" data-id="${e(id)}" class="btn ${cls}"${label ? '' : ` aria-label="${glyph === 'close' ? '閉じる' : '設定'}"`}>${glyph ? icon(glyph) : ''}${e(label)}</button>`;
export const link = (label, page) => `<a class="btn ghost" href="#${page}">${e(label)}${icon('arrow')}</a>`;
export const pageHead = (en, title, subtitle = '') => `<div class="page-head"><p class="eyebrow">${en}</p><h1>${title}</h1>${subtitle ? `<p class="muted">${subtitle}</p>` : ''}</div>`;
export const sectionHead = (en, title, action = '') => `<div class="section-head"><div><p class="eyebrow">${en}</p><h2>${title}</h2></div>${action}</div>`;
export const empty = (message, glyph = 'practice') => `<div class="empty">${icon(glyph)}${e(message)}</div>`;
export const pill = label => `<span class="pill">${e(label)}</span>`;
export const panel = (title, body) => `<section class="panel"><h2>${title}</h2>${body}</section>`;
export const input = (label, name, value = '', type = 'text', attrs = '') => `<label>${e(label)}<input name="${name}" type="${type}" value="${e(value)}" ${attrs}></label>`;
export const text = (label, name, value = '', attrs = '') => `<label>${e(label)}<textarea name="${name}" maxlength="2000" ${attrs}>${e(value)}</textarea></label>`;
export const select = (label, name, options, value = '', attrs = '') => `<label>${e(label)}<select name="${name}" aria-label="${e(label)}" ${attrs}>${options.map(option => {
  const [key, label] = Array.isArray(option) ? option : [option, option];
  return `<option value="${e(key)}"${key === value ? ' selected' : ''}>${e(label)}</option>`;
}).join('')}</select></label>`;
export const check = (label, name, checked) => `<label class="check"><input type="checkbox" name="${name}"${checked ? ' checked' : ''}>${e(label)}</label>`;
export const grid = (...fields) => `<div class="form-grid">${fields.join('')}</div>`;
export const form = (type, body, { id = '', submit = '保存', actions = '' } = {}) => `<form data-form="${type}" data-id="${e(id)}" class="fields">${body}<p class="error" role="alert" hidden></p><div class="actions"><button class="btn primary">${e(submit)}</button>${actions}</div></form>`;
export const MODE = { common:'共通テスト', secondary:'二次試験', shared:'共通・二次' };
export const ATTEMPT = { first:'初見', redo:'解き直し' };
const decimal = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
export const dec = n => decimal.format(n);
export const summaryDate = date => date ? date.replaceAll('-', '/') : '未設定';
export const compactDate = date => date ? date.slice(5).replace('-', '/') : '';

export const aidField = row => select('解答時の状況（任意）','aid',[
  ['','未記録'],['solo','すべて自力で解答'],['help','ヒント・解説を参照して解答'],
],row?.aid??'');
