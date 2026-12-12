import {randomBytes} from 'node:crypto';
import type {ReportRendererPort, ReviewReportModel} from '@wombat/engine';
import {locale,t} from '@wombat/protocol/locale';
import {reportStyle,reportScript} from './report-assets.js';

const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'","&#39;");
const fmt=(n:number)=>n.toLocaleString('en-US');
const clip=(s:string,max=22)=>Array.from(s).length>max?Array.from(s).slice(0,max-1).join('')+'…':s;

const labels=()=>{
  const words:Record<string,string>={
    baseline:t('report.baseline'),candidate:t('report.candidate'),regressed:t('report.regressed'),
    pass:t('report.good'),fail:t('report.failed'),criterion_failed:t('report.failed'),failed:t('report.failed'),
    preserved:t('report.preserved'),improved:t('report.improved'),baseline_passed:t('report.baseline_passed'),
    unconfirmed:t('report.unknown'),CASE_STALE:t('report.stale'),proposed:t('report.proposed'),
    recommended:t('report.recommended'),skipped:t('report.skipped'),applied:t('report.applied'),
    undone:t('report.undone'),completed:t('report.completed'),reviewed:t('report.blind'),
    missed_trigger:t('report.missed_trigger'),false_trigger:t('report.false_trigger'),explicit_load:t('report.explicit_load'),
    correct_trigger:t('report.correct_trigger'),correct_non_trigger:t('report.correct_non_trigger'),
  };
  return (s:string)=>Object.hasOwn(words,s)?words[s]:escape(s);
};

function group(s:string){
  if (['regressed','fail','failed','criterion_failed','missed_trigger','false_trigger'].includes(s)) return 'bad';
  if (['pass','improved','preserved','baseline_passed','explicit_load','correct_trigger','correct_non_trigger','recommended','completed'].includes(s)) return 'good';
  if (s==='CASE_STALE') return 'stale';
  if (['proposed','applied','undone','reviewed','skipped'].includes(s)) return 'neutral';
  return 'unknown';
}

function toneColor(kind:string){
  return kind==='bad'?'var(--warn)':kind==='good'?'var(--green)':kind==='unknown'||kind==='stale'?'var(--amber)':'var(--accent)';
}

function renderDiff(diff:string){
  return `<pre class="diff">${diff.split('\n').map(line=>{
    const cls=line.startsWith('+++')||line.startsWith('---')||line.startsWith('@@')?'meta':
      line.startsWith('+')?'plus':line.startsWith('-')?'minus':'';
    return `<span class="${cls}">${escape(line)}</span>`;
  }).join('\n')}</pre>`;
}

type UsageEntry=NonNullable<NonNullable<ReviewReportModel['usage']>['execution']>;
function usageCount(row?:UsageEntry):number|undefined{
  // Hosts can include cache hits in input. Compare only explicit totals.
  return row?.status==='observed'?row.total:undefined;
}

function tokens(usage:NonNullable<ReviewReportModel['usage']>) {
  const pairPeak=Math.max(1,usageCount(usage.baseline)??0,usageCount(usage.candidate)??0);
  const splitPeak=Math.max(1,usageCount(usage.execution)??0,usageCount(usage.overhead)??0);
  const rows:[UsageEntry|undefined,string,number,string][]=[
    [usage.baseline,t('report.baseline'),pairPeak,'var(--muted)'],
    [usage.candidate,t('report.candidate'),pairPeak,'var(--accent)'],
    [usage.execution,t('report.execution'),splitPeak,'var(--accent)'],
    [usage.overhead,t('report.overhead'),splitPeak,'var(--amber)'],
  ];
  const body=rows.map(([row,name,peak,fill])=>{
    if(!row) return '';
    const value=usageCount(row);
    const parts=(['input','output','cached','reasoning'] as const).flatMap(key=>
      row[key]===undefined?[]:[t(`report.${key}`)+' '+fmt(row[key]!)]).join(' · ');
    return `<div><small>${name}</small><strong>${value!==undefined?fmt(value):(parts?'—':t('report.missing'))}</strong>
      ${value===undefined?'':`<svg width="100%" height="6"><rect rx="3" width="100%" height="6" fill="var(--line)"/><rect rx="3" width="${Math.min(100,100*value/peak)}%" height="6" fill="${fill}"/></svg>`}
      <span>${parts}</span></div>`;
  }).join('');
  const base=usageCount(usage.baseline),cand=usageCount(usage.candidate);
  const change=base!==undefined&&cand!==undefined?cand-base:undefined;
  const pct=change!==undefined&&base?Math.round(100*change/base):undefined;
  const deltaClass=change===undefined?'':change>0?'delta-up':change<0?'delta-down':'';
  return body+(change===undefined?'':`<div><small>${t('report.delta')}</small><strong class="${deltaClass}">${change>0?'+':''}${fmt(change)}</strong>
    <span>${pct!==undefined?(pct>0?'+':'')+pct+'%':''}</span></div>`);
}

function triggers(stats:ReviewReportModel['stats']) {
  if (!stats?.length) return '';
  return '<section class="triggers">'+stats.map(s=>{
    const chart=(name:string,n:number,total:number,kind:string)=>`<div>${name}
      <svg width="100%" height="6"><rect rx="3" width="100%" height="6" fill="var(--line)"/>
      <rect rx="3" width="${total?100*n/total:0}%" height="6" fill="var(--${kind})"/></svg>
      ${total?n+'/'+total:'—'}</div>`;
    return `<section data-split="${escape(s.split)}"><b>${t(`report.${s.split}`)} · ${t(`report.${s.side}`)}</b>
      ${chart(t('report.hits'),s.hits,s.hits+s.misses,'green')}
      ${chart(t('report.false'),s.falseTriggers,s.falseTriggers+s.correctNegatives,'warn')}
      <small>${t('report.loads')} ${s.explicitLoads} · ${t('report.unknown')} ${s.unconfirmed}</small></section>`;
  }).join('')+'</section>';
}

function lineage(cards:ReviewReportModel['cards']) {
  const nodes=cards.map((c,i)=>({...c,i})).filter(c=>c.revision).sort((a,b)=>(a.round??0)-(b.round??0));
  if (!nodes.length) return '';
  const root={x:12,y:12,w:176,h:34};
  const rounds=[...new Set(nodes.map(n=>n.round??1))];
  const graph=nodes.map(c=>{
    const col=rounds.indexOf(c.round??1)+1;
    const sameRound=nodes.filter(n=>(n.round??1)===(c.round??1));
    const row=sameRound.indexOf(c);
    return {...c,x:12+col*224,y:12+row*52,w:196,h:36};
  });
  const width=Math.max(660,12+(rounds.length+1)*224);
  const maxRows=Math.max(1,...rounds.map(r=>nodes.filter(n=>(n.round??1)===r).length));
  const height=Math.max(84,maxRows*52+20);
  const curve=(x1:number,y1:number,x2:number,y2:number)=>{
    const mx=(x1+x2)/2;
    return `<path d="M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="var(--muted)" stroke-width="1.8" marker-end="url(#arrow)"/>`;
  };
  const edges=graph.map(c=>{
    const sources=(c.parents??[]).map(id=>graph.find(p=>p.revision===id)).filter((p):p is NonNullable<typeof p>=>!!p);
    if (!sources.length) return curve(root.x+root.w,root.y+root.h/2,c.x-4,c.y+c.h/2);
    return sources.map(from=>curve(from.x+from.w,from.y+from.h/2,c.x-4,c.y+c.h/2)).join('');
  }).join('');
  return `<svg class="tree" viewBox="0 0 ${width} ${height}">
    <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0 1 L10 5 L0 9 z" fill="var(--muted)"/></marker></defs>
    ${edges}
    <g class="root"><rect x="${root.x}" y="${root.y}" width="${root.w}" height="${root.h}" rx="8" fill="var(--bg)" stroke="var(--line)" stroke-width="1.5"/>
      <text x="${root.x+12}" y="${root.y+22}" fill="var(--muted)">${escape(t('report.dag.baseline'))}</text></g>
    ${graph.map(c=>{
      const stroke=toneColor(group(c.status));
      const text=clip(c.title+(c.status==='recommended'?' ✓':''),24);
      return `<g tabindex="0" role="button" data-card="${c.i}"><title>${escape(c.title)} · ${escape(c.status)}</title>
        <rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="8" fill="var(--paper)" stroke="${stroke}" stroke-width="1.8"/>
        <text x="${c.x+10}" y="${c.y+22}" fill="var(--ink)">${escape(text)}</text></g>`;
    }).join('')}</svg>`;
}

export const renderReport:ReportRendererPort = model=>{
  const nonce=randomBytes(16).toString('hex');
  const ratio=model.total?100*model.passed/model.total:0;
  const label=labels();
  const badCount=model.cards.filter(c=>group(c.status)==='bad').length;
  const warnCount=model.cards.filter(c=>['unknown','stale'].includes(group(c.status))).length;
  const ringStroke=badCount?'var(--warn)':warnCount?'var(--amber)':model.total?'var(--green)':'var(--line)';
  const verdict=model.gateId?{tone:'gate',text:t('report.verdict.gate')}:
    badCount?{tone:'bad',text:t('report.verdict.fail',{count:badCount})}:
    warnCount?{tone:'unknown',text:t('report.verdict.warn',{count:warnCount})}:
    model.total&&model.passed===model.total?{tone:'good',text:t('report.verdict.pass',{passed:model.passed,total:model.total})}:
    {tone:'neutral',text:t('report.verdict.neutral')};
  const tree=lineage(model.cards);
  const copy=(text:string)=>`<pre>${escape(text)}</pre><button class="copy" data-label="${escape(t('report.copy'))}" data-done="${escape(t('report.copied'))}" data-manual="${escape(t('report.manual'))}">${escape(t('report.copy'))}</button>`;
  const diffCards=model.cards.filter(c=>c.diff);
  const pinnedDiff=!tree&&diffCards.length===1&&model.cards.length>1?diffCards[0]:undefined;
  const categories={all:t('report.all'),bad:t('report.bad'),unknown:t('report.unknown'),good:t('report.good'),stale:t('report.stale')};
  const filters=Object.entries(categories).map(([key,name])=>{
    const count=model.cards.filter(c=>key==='all'||group(c.status)===key).length;
    return key==='stale'&&!count?'':`<button data-filter="${key}" aria-pressed="${key==='all'}">${name} <b>${count}</b></button>`;
  }).join('');
  const title=(card:ReviewReportModel['cards'][number])=>card.blindReview?t('report.blind'):escape(card.title);
  const badge=(s:string)=>`<span class="pill ${group(s)}" title="${escape(s)}">${label(s)}</span>`;
  const navigation=model.cards.map((c,i)=>`<button data-group="${group(c.status)}" data-status="${escape(c.status)}" aria-current="${i===0}">
    <span class="item-label"><i class="dot ${group(c.status)}" aria-hidden="true"></i>${title(c)}</span>${badge(c.status)}</button>`).join('');
  const cards=model.cards.map((c,i)=>`<article ${i?'hidden':''}>
    <header><h2>${title(c)}</h2>${badge(c.status)}</header>
    ${c.body?`<pre>${escape(c.body)}</pre>`:''}
    ${triggers(c.stats)}
    ${c.sides?.length?`<div class="sides">${c.sides.map(side=>`<section>
      <h3>${label(side.label)}</h3>
      ${(side.quotes??[]).map(q=>`<button class="quote">${escape(q)}</button>`).join('')}
      <pre class="body">${escape(side.body)||t('report.unavailable')}</pre></section>`).join('')}</div>`:''}
    ${c.diff?`<h3>${t('report.diff')}</h3>${renderDiff(c.diff)}`:''}
    <details><summary>${t('report.evidence')}</summary><pre>${escape(c.evidence)}</pre></details>
    ${c.blind?`<details><summary>${t('report.reveal')}</summary><p class="note">${t('report.blind.note')}</p><pre>${escape(c.blind)}</pre></details>`:''}
    ${c.approval?`<h3>${t('report.apply')}</h3>${copy(c.approval)}`:''}</article>`).join('');
  const kind=model.mode??model.subject;
  return `<!doctype html><html lang="${locale.getLocale()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Wombat · ${escape(model.title)}</title>
<style nonce="${nonce}">${reportStyle}</style></head><body data-mode="${kind??''}">
<header class="bar"><div class="wrap"><svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
<rect width="32" height="32" rx="9" fill="var(--accent)"/><path d="M6 10l5 13 5-10 5 10 5-13" fill="none" stroke="var(--paper)" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/></svg>
<b>Wombat</b><span>/</span>${t('report.review')}<time>${escape(model.createdAt.slice(0,16).replace('T',' '))} UTC</time>
<button id="theme" aria-label="${t('report.theme')}" title="${t('report.theme')} (D)">◐</button></div></header>
<div class="wrap"><h1>${kind?t(`report.${kind}`)+' · ':''}${escape(model.title)}</h1>
<div class="scope">${t('report.scope')} &nbsp; ${escape(model.scope)}${model.mode?` &nbsp; <code>${escape(model.mode)}</code>`:''}</div>
<div class="verdict ${verdict.tone}" role="status"><i class="dot ${verdict.tone}" aria-hidden="true"></i><span>${escape(verdict.text)}</span></div>
${model.gateId?`<section class="gate"><div><b>${t('report.gate')}</b><p class="note">${t('report.gate.note')}</p></div><div class="gate-cmd">${copy('/approve '+model.gateId)}</div></section>`:''}
<section class="stats"><div class="ring"><svg width="76" height="76" viewBox="0 0 100 100">
<circle cx="50" cy="50" r="42" fill="none" stroke="var(--line)" stroke-width="9"/>
<circle cx="50" cy="50" r="42" pathLength="100" fill="none" stroke="${ringStroke}" stroke-width="9" stroke-dasharray="${ratio} 100" transform="rotate(-90 50 50)"/>
<text x="50" y="56" text-anchor="middle" fill="currentColor">${model.total?model.passed+'/'+model.total:'—'}</text></svg>
<section><small>${t('report.passRate')}</small><strong>${model.total?Math.round(ratio)+'%':'—'}</strong></section></div>
${model.usage?tokens(model.usage):Object.entries(categories).slice(1).map(([key,name])=>`<div><small>${name}</small><strong>${model.cards.filter(c=>group(c.status)===key).length}</strong></div>`).join('')}</section>
${pinnedDiff?`<details class="diff-drawer"><summary><span>${t('report.diff.whatChanged')} · <code>${escape(pinnedDiff.title)}</code></span>${badge(pinnedDiff.status)}</summary>${renderDiff(pinnedDiff.diff!)}${pinnedDiff.approval?`<h3>${t('report.apply')}</h3>${copy(pinnedDiff.approval)}`:''}</details>`:''}
${triggers(model.stats)}
${tree?`<details open><summary>${t('report.evolution')}</summary>${tree}</details>`:''}
${model.usage?`<details><summary>${t('report.usage')}</summary><pre>${escape(JSON.stringify(model.usage,null,2))}</pre></details>`:''}
${model.truncated?`<p class="note">${t('report.clipped')}</p>`:''}
<div class="tools"><div>${filters}</div><input type="search" aria-label="${t('report.search')}" placeholder="${t('report.search')}"></div>
<main><aside><header>${t('report.items')}<small>J / K</small></header><nav>${navigation}</nav></aside>
<section><div id="empty" hidden><p>${t('report.empty')}</p><button id="reset">${t('report.empty.reset')}</button></div>${cards}</section></main></div>
<script nonce="${nonce}">${reportScript}</script></body></html>`;
};
