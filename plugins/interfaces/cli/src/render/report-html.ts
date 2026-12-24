import {t} from '../copy/index.js';

export const esc=(x:unknown)=>String(x??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
export function references(values:unknown[],title=t('cli.report.details')){
  const ids=values.filter(v=>typeof v==='string'&&v.length>0);
  return ids.length?'<details><summary>'+esc(title)+'</summary>'+ids.map(id=>'<code>'+esc(id)+'</code>').join('')+'</details>':'';
}
export const paragraphs=(lines:unknown[])=>lines.filter(Boolean).map(line=>'<p>'+esc(line)+'</p>').join('');
