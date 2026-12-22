import type {ComparisonReview} from '@wombat/evaluation';
import {label,locale,t} from '../copy/index.js';

type Data=Record<string,unknown>;
type Count=ComparisonReview['total'];
const ratio=(r:Count)=>r.paired?r.baseline+'/'+r.paired+' → '+r.candidate+'/'+r.paired:'—';
function advice(c:ComparisonReview){
  return c.recommendation==='keep_original'?t('cli.report.keep'):
    c.recommendation==='adopt'?t('cli.report.adopt'):t('cli.report.more');
}
function probeLine(a:NonNullable<ComparisonReview['probes'][number]['stats']>[number]){
  const count=(n:number,d:number)=>d?n+'/'+d:'—';
  return [label(a.split),label(a.side,'field'),t('cli.report.hits')+' '+count(a.hits,a.hits+a.misses),
    t('cli.report.falseTriggers')+' '+count(a.falseTriggers,a.falseTriggers+a.correctNegatives),
    t('cli.report.explicit')+' '+a.explicitLoads,t('cli.field.unconfirmed')+' '+a.unconfirmed].join(' · ');
}
export function reviewLines(data:Data,details:boolean) {
  const c=data.comparison as ComparisonReview|undefined;
  if(!c)return [];
  const lines=[advice(c)];
  for(const r of c.criteria.slice(0,details?64:5)){
    lines.push([r.criterion,r.caseId,ratio(r),r.regressions.length?t('cli.report.rounds')+' '+r.regressions.join(', '):'',
      r.unknown?t('cli.report.unknown')+' '+r.unknown:''].filter(Boolean).join(' · '));
  }
  if(c.unpaired)lines.push(t('cli.report.unknown')+' '+c.unpaired);
  if(c.probes?.length){
    lines.push(t('cli.report.skills'));
    for(const probe of c.probes.slice(0,details?64:5)){
      lines.push([probe.caseId,'#'+probe.round,label(probe.status),...(details?probe.evaluations??[]:[])].join(' · '));
      for(const row of probe.stats??[])lines.push(probeLine(row));
    }
  }
  if(c.total.paired)lines.push(t('cli.report.total')+' '+ratio(c.total));
  if(details)for(const r of c.rounds??[]){
    if(r.outcome!=='regressed')continue;
    const reason=r.after?.omitted?t('cli.report.missed'):r.after?.basis==='command'?t('cli.report.failed'):r.after?.basis??t('cli.report.unknown');
    lines.push([r.criterion+' #'+r.round,reason,r.after?.command,r.candidate.trialId,
      r.change&&r.change.file+':'+r.change.before+' → '+r.change.after].filter(Boolean).join(' · '));
  }
  if(c.criteria.some(r=>r.regressions.length))lines.push(t('cli.report.association'));
  if(c.missingEvidence)lines.push(t('cli.report.unknown'));
  return lines;
}

const esc=(x:unknown)=>String(x??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const code=(x:unknown)=>typeof x==='string'&&/^[a-z0-9._-]{1,128}$/i.test(x)?esc(x):'—';
const numeric=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)?String(x):'—';
const meter=(r:Count,n:number)=>r.paired?
  '<meter min="0" max="'+r.paired+'" value="'+n+'"></meter> '+n+'/'+r.paired:'—';

// The export uses a closed set of public facts. Never serialize arbitrary report data.
export function offlineReport(data:Data,projectId:string){
  const c=data.comparison as ComparisonReview|undefined;
  const heading=c?advice(c):t('cli.report.notAssessed');
  const table=(c?.criteria??[]).map((r,i)=>{
    const evidence=(c?.rounds??[]).filter(e=>e.caseId===r.caseId&&e.revision===r.revision&&e.criterion===r.criterion);
    const details=evidence.map(e=>{
      const side=(a:typeof e.after)=>a?
        [code(a.status),a.command?esc(a.command):'',a.omitted?t('cli.report.missed'):a.basis==='command'&&a.status==='fail'?t('cli.report.failed'):code(a.basis),
          a.trace?code(a.trace):'',...(a.commands??[]).map(m=>[code(m.commandSha256),numeric(m.exitCode)].join(' · '))].filter(Boolean).join(' · '):t('cli.report.unknown');
      const location=e.change&&['AGENTS.md','CLAUDE.md','SKILL.md'].includes(e.change.file)
        ?'<p>'+t('cli.report.change')+' · '+esc(e.change.file)+':'+numeric(e.change.before)+' → '+numeric(e.change.after)+'</p>':'';
      return '<li><strong>#'+e.round+'</strong> '+code(e.outcome)+'<p>'+t('cli.report.before')+' · '+code(e.baseline.trialId)+' · '+side(e.before)+'</p><p>'+
        t('cli.report.after')+' · '+code(e.candidate.trialId)+' · '+side(e.after)+'</p>'+location+'</li>';
    }).join('');
    const label=[code(r.criterion),r.caseId?code(r.caseId):''].filter(Boolean).join(' · ');
    return {row:'<tr id="item'+i+'"><th><a href="#proof'+i+'">'+label+'</a></th><td>'+meter(r,r.baseline)+'</td><td>'+meter(r,r.candidate)+'</td><td>'+r.regressions.join(', ')+'</td></tr>',
      proof:'<section id="proof'+i+'"><h3>'+label+'</h3><ol>'+details+'</ol><a href="#item'+i+'">'+t('cli.report.back')+'</a></section>'};
  });
  const total=c?.total;
  const probes=(c?.probes??[]).map(p=>'<section><h3>'+t('cli.report.skills')+'</h3><p>'+code(p.caseId)+' #'+numeric(p.round)+' · '+code(p.status)+'</p>'+
    (p.stats??[]).map(a=>'<p>'+esc(probeLine(a))+'</p>').join('')+'<p>'+(p.evaluations??[]).map(code).join(' · ')+'</p></section>').join('');
  const costs=['execution','overhead','baseline','candidate'].map(key=>{
    const usage=(data.usage as Record<string,Data>|undefined)?.[key];
    return '<p>'+esc(label(key,'field'))+' · Token · '+(usage?.status==='observed'?numeric(usage.total):t('cli.report.unavailable'))+'</p>';
  }).join('');
  const coverage=['planned','executed','conclusive','unconfirmed'].filter(k=>typeof data[k]==='number')
    .map(k=>esc(label(k,'field'))+' '+numeric(data[k])).join(' · ');
  const versions=[data.id,data.runId,data.changeId,data.revision].filter(Boolean).map(code).join(' · ');
  const html='<!doctype html><html lang="'+locale()+'"><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Wombat · '+heading+'</title>'+
    '<style>body{margin:auto;padding:4vw;max-width:65rem;font:16px/1.6 system-ui;color:#193330;background:#f6faf8;overflow-wrap:anywhere}section,table{background:white;border:1px solid #cadbd5;padding:1rem;margin-block:1rem;border-radius:10px}a{color:#126153}th,td{padding:.55em;text-align:left}table{width:100%;table-layout:fixed}meter{width:60%}:target{background:#fff1c9}li{border-top:1px solid #e4eae8;padding:.5rem}p{margin:.4rem 0}h1{line-height:1.2}@media(max-width:600px){meter{display:block;width:100%}th,td{padding:.25rem}ol{padding-left:1rem}}</style>'+
    '<main><b>Wombat · '+t('cli.report.snapshot')+'</b><h1>'+heading+'</h1><p>'+new Date().toISOString()+' · '+code(projectId)+'</p>'+
    '<p>'+versions+'</p><p>'+t('cli.report.frozen')+'</p><p>'+coverage+'</p>'+
    (table.length&&total?'<table><thead><tr>'+[t('cli.report.criteria'),t('cli.report.before'),t('cli.report.after'),t('cli.report.rounds')].map(h=>'<th>'+h+'</th>').join('')+
      '</tr></thead><tbody>'+table.map(a=>a.row).join('')+'</tbody><tfoot><tr><th>'+t('cli.report.total')+'</th><td colspan="3">'+ratio(total)+'</td></tr></tfoot></table>':t('cli.report.noRounds'))+
    probes+(c?.missingEvidence||c?.unpaired?'<p>'+t('cli.report.unknown')+'</p>':'')+
    (data.attempts!==undefined?'<h2>'+t('cli.report.exploration')+'</h2><p>'+numeric(data.attempts)+' · '+code(data.state)+' · '+code(data.reason)+'</p>':'')+
    '<p>'+t('cli.report.association')+'</p><h2>'+t('cli.report.evidence')+'</h2>'+table.map(a=>a.proof).join('')+
    '<h2>'+t('cli.report.conditions')+'</h2><p>'+[data.agent,data.execution,data.verdict,data.assemblySha256,...Array.isArray(data.models)?data.models:[]].filter(Boolean).map(code).join(' · ')+'</p>'+
    '<p>'+t('cli.field.sessions')+' '+numeric(data.sessions)+' · '+t('cli.field.elapsedMs')+' '+numeric(data.elapsedMs)+'</p>'+costs+'</main></html>';
  return html;
}
