import type {ImprovementResult} from '../contracts.js';
import {reportStyle} from './report-style.js';
import type {NativeSummary,ComparisonReview,editSummary} from '@wombat/evaluation';
import {label,locale,t,knownLabel} from '../copy/index.js';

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
type Round=NonNullable<ComparisonReview['rounds']>[number];
type Proof=Round['after'];
const unknown=()=>t('cli.report.unknown');
function translated(value:unknown,fallback=label('unknown')){
  if(typeof value!=='string')return fallback;
  return knownLabel(value)??fallback;
}
type NamedCase={caseId?:string;revision?:string;title?:string};
function taskNames(c:ComparisonReview){
  const names=new Map<string,string>();
  const counts=new Map<string,number>();
  const key=(r:NamedCase)=>JSON.stringify([r.caseId,r.revision]);
  for(const row of [...c.criteria,...c.probes??[]]){
    if(!row.caseId||names.has(key(row)))continue;
    const title=row.title?.trim()||row.caseId;
    const name=title&&/^[\p{L}\p{N} ._()（）-]{1,60}$/u.test(title)&&!/[a-f\d]{24}|[a-f\d]{8}-[a-f\d]{4}-|[\w-]{32}|\b(?:password|secret|token|bearer)\b/i.test(title)
      ?title:t('cli.report.taskName',{index:names.size+1});
    names.set(key(row),name);
    counts.set(name,(counts.get(name)??0)+1);
  }
  let index=0;
  for(const [id,name] of names){
    index++;
    if((counts.get(name)??0)>1)names.set(id,name+' #'+index);
  }
  return (row:NamedCase)=>names.get(key(row));
}
function outcomeLines(data:Data,c:ComparisonReview){
  if(!data.execution)return [];
  const verdict=data.verdict==='passed'?t('cli.report.passVerdict'):
    data.verdict==='failed'?t('cli.report.failVerdict'):translated(data.verdict);
  const status=[label('execution','field')+' · '+translated(data.execution),
    data.verdict?label('verdict','field')+' · '+verdict:''].filter(Boolean).join('　');
  if(data.execution!=='completed')return [status,t('cli.report.incompleteRun')];
  const task=taskNames(c);
  const omissions=c.criteria.filter(r=>r.omissions?.length).slice(0,5).map(r=>
    [task(r),t('cli.report.omission',{check:r.criterion,rounds:r.omissions.join(locale()==='zh'?'、':', ')})].filter(Boolean).join(' · '));
  if(data.verdict==='inconclusive')return [status,unknown(),...omissions];
  return [status,...omissions.length?omissions:data.verdict==='failed'?[t('cli.report.checkFailed')]:[]];
}
function improvementLead(data:Data){
  if(data.stage==='cancelled')return [t('cli.report.cancelled')];
  if(data.stage==='failed')return [t('cli.report.executionFailed')];
  const trial=data.trial as {observed:number;preserved:number;unconfirmed:number;recommendation:string}|undefined;
  if(!trial)return [];
  const edits=data.edits as ReturnType<typeof editSummary>|undefined;
  const files=[...new Set(edits?.flatMap(e=>e.file?[e.file]:[]))].join(', ');
  const scope=files&&edits?[t('cli.report.trialScope',{files}),
    t('cli.report.removed',{n:edits.reduce((n,e)=>n+e.removed,0)}),
    t('cli.report.added',{n:edits.reduce((n,e)=>n+e.added,0)})].join(' · '):'';
  return [trial.recommendation==='keep_original'?t('cli.report.keep'):t('cli.report.trialReady'),scope,
    trial.observed?t('cli.report.trialCounts',{preserved:trial.preserved,pending:trial.unconfirmed}):unknown(),
    t('cli.report.notAssessed')].filter(Boolean);
}
function expected(r:Round){
  const command=r.after?.command??r.before?.command;
  return command?t('cli.report.expected',{command}):r.criterion;
}
function explain(a:Proof){
  if(!a)return unknown();
  const command=a.command||a.basis==='command'||a.omitted;
  if(!command)return translated(a.status);
  if(a.omitted)return a.complete===true?t('cli.report.missed'):t('cli.report.partial');
  const state=a.basis==='command'&&a.status==='fail'?t('cli.report.failed'):
    a.basis==='command'&&a.status==='pass'?t('cli.report.ran'):unknown();
  const exits=(a.commands??[]).flatMap(m=>typeof m.exitCode==='number'?[t('cli.report.exit',{code:m.exitCode})]:[]);
  return [state,...exits,a.complete?t('cli.report.complete'):t('cli.report.partial')].join(' · ');
}
function location(edit:NonNullable<Round['change']>){
  const file=edit.file.split('/').at(-1);
  return file&&['AGENTS.md','CLAUDE.md','SKILL.md'].includes(file)?file+':'+edit.before+' → '+edit.after:'';
}
function direction(r:Count){
  const delta=r.candidate-r.baseline;
  if(!r.paired)return unknown();
  return delta>0?'↑ '+label('improved')+' +'+delta:delta<0?'↓ '+label('regressed')+' '+delta:'= '+t('cli.report.stable');
}
function hostTrialLines(data:Data){
  const trial=data as NativeSummary;
  const result=[trial.recommendation==='adopt'?t('cli.report.adopt'):
    trial.recommendation==='keep_original'?t('cli.report.keep'):t('cli.report.more'),
    t('cli.report.hostCounts',{tasks:trial.taskCount,checks:trial.checkCount,done:trial.executed,total:trial.planned})];
  result.push('Agent CLI · '+translated(trial.execution)+' · '+t('cli.field.sessions')+' '+trial.budget.sessions+'/'+trial.budget.maxSessions+
    ' · Token '+(trial.usage.total===undefined?t('cli.report.unavailable'):numeric(trial.usage.total)));
  if(trial.scope==='once')result.push(t('cli.report.singleTask'));
  for(const task of trial.tasks){
    result.push(task.title+' · '+task.output);
    for(const side of ['baseline','candidate'] as const){
      const sample=task[side];
      if(!sample){result.push(label(side)+' · '+unknown());continue;}
      if(!sample.assignmentVerified)result.push(label(side)+' · '+t('cli.report.assignmentUnknown'));
      if(!sample.loaded)result.push(label(side)+' · '+t('cli.report.noLoad'));
      for(const c of sample.checks){
        const command=task.commands[Number(c.criterionId.slice(8))-1];
        const name = c.criterionId==='requested-change'?t('cli.report.requested'):
          c.criterionId.startsWith('protected-')?t('cli.report.protected')+' '+c.criterionId.slice(10):
          command==='default_help'?t('cli.report.defaultHelp'):command==='long_help'?'--help':
          command==='syntax'?t('cli.report.syntax'):t('cli.report.call')+' '+c.criterionId.slice(8);
        const verdict=c.evidence==='complete_trace'?
          command==='default_help'&&sample.pluginHelp?t('cli.report.pluginOnly'):t('cli.report.invocationMismatch'):
          c.evidence==='insufficient'?t('cli.report.partial'):
          c.evidence==='command'?(c.status==='pass'?t('cli.report.ran'):t('cli.report.failed')):translated(c.status);
        result.push([label(side),name,verdict].join(' · '));
      }
      for(const term of sample.violations)result.push(label(side)+' · '+t('cli.report.outOfScope',{term}));
    }
  }
  return result;
}
export function reviewLines(data:Data,details:boolean) {
  if(data.nativeTrial)return hostTrialLines(data);
  const c=data.comparison as ComparisonReview|undefined;
  if(!c)return improvementLead(data);
  const task=taskNames(c);
  const lines=[advice(c),...outcomeLines(data,c)];
  for(const r of c.criteria.slice(0,details?64:5)){
    lines.push([r.criterion,task(r),details?r.caseId:'',ratio(r),direction(r),r.regressions.length?t('cli.report.rounds')+' '+r.regressions.join(', '):'',
      r.unknown?t('cli.report.unknown')+' '+r.unknown:''].filter(Boolean).join(' · '));
  }
  if(c.unpaired)lines.push(t('cli.report.unknown')+' '+c.unpaired);
  if(c.probes?.length){
    lines.push(t('cli.report.skills'));
    for(const probe of c.probes.slice(0,details?64:5)){
      lines.push([task(probe),'#'+probe.round,label(probe.status),...details?[probe.caseId,...probe.evaluations??[]]:[]].join(' · '));
      for(const row of probe.stats??[])lines.push(probeLine(row));
    }
  }
  if(c.total.paired)lines.push(t('cli.report.total')+' '+ratio(c.total));
  if(details)for(const r of c.rounds??[]){
    if(r.outcome!=='regressed')continue;
    lines.push([task(r),r.criterion+' #'+r.round,expected(r),t('cli.report.before')+' · '+explain(r.before),
      t('cli.report.after')+' · '+explain(r.after)].join('  '));
    const edit=r.change;
    if(edit&&location(edit)){
      lines.push(location(edit));
      if(edit.original&&edit.replacement)lines.push('− '+edit.original,'+ '+edit.replacement);
    }else if(data.revision)lines.push(t('cli.report.unlinked'));
  }
  if(c.criteria.some(r=>r.regressions.length))lines.push(t('cli.report.association'));
  if(c.missingEvidence)lines.push(unknown());
  return lines;
}

const esc=(x:unknown)=>String(x??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const code=(x:unknown)=>typeof x==='string'&&/^[a-z0-9._-]{1,128}$/i.test(x)?esc(x):'—';
const numeric=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)?String(x):'—';
function references(values:unknown[],title=t('cli.report.details')){
  const ids=values.filter(v=>typeof v==='string'&&/^[a-z0-9._-]{1,160}$/i.test(v));
  return ids.length?'<details><summary>'+title+'</summary>'+ids.map(id=>'<code>'+esc(id)+'</code>').join('')+'</details>':'';
}
const side=(name:string,value:string)=>'<p class="pair"><b>'+esc(name)+'</b>'+value+'</p>';
function meter(r:Count,which:'baseline'|'candidate',tone:string){
  const value=r[which],percent=r.paired?100*value/r.paired:0;
  const bar='<span class="track"><span class="fill" style="width:'+numeric(percent)+'%"></span></span>';
  return '<div class="'+tone+'"><small class="side">'+label(which,'field')+'</small><div class="bar">'+
    (r.paired?bar+numeric(value)+'/'+numeric(r.paired):'—')+'</div></div>';
}
function editText(edit:{original?:string;replacement?:string}){
  return edit.original&&edit.replacement?'<code>− '+esc(edit.original)+'</code><code>+ '+esc(edit.replacement)+'</code>':'';
}
type EditLinks=Map<string,{id:string;edit:NonNullable<Round['change']>;back:string[]}>;
function roundView(r:Round,id:string,edits:EditLinks){
  const edit=r.change;
  const target=edit&&location(edit);
  let link='';
  if(edit&&target){
    const key=JSON.stringify(edit);
    const shared=edits.get(key)??{id:'edit'+id,edit,back:[] as string[]};
    shared.back.push('<a href="#round'+id+'">'+t('cli.report.toRound',{round:r.round})+'</a>');
    edits.set(key,shared);
    link='<a href="#'+shared.id+'">'+t('cli.report.toChange')+'</a>';
  }
  const proof=(a:Proof)=>[a?.trace,...a?.commands?.map(m=>m.commandSha256)??[]];
  const tone=r.outcome==='regressed'?'risk':r.outcome==='improved'?'gain':'';
  return '<div class="round" id="round'+id+'"><strong class="'+tone+'">'+t('cli.report.count',{round:r.round})+
    ' · '+esc(translated(r.outcome))+'</strong><p>'+esc(expected(r))+'</p>'+
    side(t('cli.report.before'),esc(explain(r.before)))+side(t('cli.report.after'),esc(explain(r.after)))+link+
    references([r.baseline.trialId,...proof(r.before),r.candidate.trialId,...proof(r.after)])+'</div>';
}
function comparisonView(c:ComparisonReview){
  const task=taskNames(c);
  const rows=c.criteria.map((r,i)=>{
    const edits:EditLinks=new Map();
    const evidence=(c.rounds??[]).filter(e=>e.caseId===r.caseId&&e.revision===r.revision&&e.criterion===r.criterion)
      .map((e,j)=>roundView(e,i+'-'+j,edits));
    const name=[code(r.criterion),task(r)&&esc(task(r))].filter(Boolean).join(' · ');
    const tone=r.regressions.length||r.candidate<r.baseline?'risk':r.candidate>r.baseline?'gain':'';
    const risk=r.regressions.length?'<small class="risk">'+t('cli.report.rounds')+' '+r.regressions.map(numeric).join(', ')+'</small>':'';
    const gaps=r.unknown?'<small>'+label('unconfirmed')+' '+numeric(r.unknown)+'</small>':'';
    return {row:'<div class="row" id="item'+i+'"><b><a href="#proof'+i+'">'+name+'</a></b>'+
      meter(r,'baseline','')+meter(r,'candidate',tone)+'<div class="'+tone+'"><b>'+esc(direction(r))+'</b>'+risk+gaps+'</div></div>',
      proof:'<article id="proof'+i+'"><h3>'+name+'</h3>'+references([r.caseId,r.revision])+(evidence.join('')||unknown())+
        '<a href="#item'+i+'">'+t('cli.report.back')+'</a></article>',
      changes:edits.size?'<h3>'+name+'</h3>'+[...edits.values()].map(e=>
        '<div class="edit" id="'+e.id+'">'+'<b>'+esc(location(e.edit))+'</b>'+editText(e.edit)+'<p>'+e.back.join(' · ')+'</p></div>').join(''):''};
  });
  const matrix=rows.length?'<div class="matrix"><div class="row head">'+
    [t('cli.report.criteria'),t('cli.report.before'),t('cli.report.after'),t('cli.report.direction')].map(h=>'<span>'+h+'</span>').join('')+
    '</div>'+rows.map(r=>r.row).join('')+'<div class="row"><b>'+t('cli.report.total')+'</b><b>'+esc(ratio(c.total))+'</b></div></div>':'';
  const probes=(c.probes??[]).map(p=>'<article><h3>'+t('cli.report.skills')+'</h3><p>'+esc(task(p))+' · '+
    t('cli.report.count',{round:p.round})+' · '+esc(translated(p.status))+'</p>'+
    ((p.stats??[]).map(a=>'<p>'+esc(probeLine(a))+'</p>').join('')||unknown())+references([p.caseId,...p.evaluations??[]])+'</article>').join('');
  const gaps=c.missingEvidence||c.unpaired?'<p>'+unknown()+' '+(c.unpaired?numeric(c.unpaired):'')+'</p>':'';
  return {summary:(matrix||probes?'':t('cli.report.noRounds'))+matrix+probes+gaps,
    evidence:rows.length?'<h2>'+t('cli.report.evidence')+'</h2>'+rows.map(r=>r.proof).join(''):'',
    edits:rows.map(r=>r.changes).join('')};
}
type Tokens=NonNullable<ImprovementResult['tokenUsage']>;
type Attempt=ImprovementResult['attempts'][number];
type Costs={tokens?:Tokens;elapsedMs?:number;sessions?:number}&Partial<Record<'baseline'|'candidate'|'execution'|'overhead',
  {status:string;total?:number;observedSubtotal?:{total?:number}}>>;
function usageView(data:Data,exploration:boolean){
  const usage=data.usage as Costs|undefined;
  const tokens=usage?.tokens;
  const sessions=data.sessions??usage?.sessions??tokens?.total.sessions;
  const elapsed=data.elapsedMs??usage?.elapsedMs;
  const value=(n?:number)=>typeof n==='number'?numeric(n):t('cli.report.unavailable');
  const cost=(name:string,row:Tokens['total'])=>side(name,'Token · '+value(row.total)+' · '+
    t('cli.report.observed',{observed:row.observed,sessions:row.sessions}));
  const roles=tokens?cost(label('total','field'),tokens.total)+tokens.roles.map(row=>
    cost(translated(row.role,t('cli.report.other')),row)).join(''):'';
  const keys=exploration?['baseline','candidate'] as const:['execution','overhead','baseline','candidate'] as const;
  const costs=keys.map(key=>{
    const part=usage?.[key],subtotal=part?.observedSubtotal?.total;
    const quantity=part?.status==='observed'?value(part.total):t('cli.report.unavailable')+
      (subtotal===undefined?'':' · '+t('cli.report.partialCost')+' '+numeric(subtotal));
    return side(key==='execution'?label('execution'):label(key,'field'),'Token · '+quantity);
  }).join('');
  return '<h2>'+t('cli.report.usage')+'</h2><section><p>'+t('cli.field.sessions')+' '+numeric(sessions)+' · '+
    t('cli.field.elapsedMs')+' '+numeric(elapsed)+'</p>'+roles+costs+'</section>';
}
function improvementView(data:Data){
  const tasks=data.tasks as ImprovementResult['observations']|null;
  const attempts=data.evidence as Attempt[]|undefined;
  const [lead,...facts]=improvementLead(data);
  const heading=lead??(tasks?.some(task=>task.outcome==='regressed')?t('cli.report.keep'):
    data.verifiedRevision==='behavioral'?t('cli.report.verified'):
    data.verifiedRevision==='static'?t('cli.report.staticOnly'):t('cli.report.notAssessed'));
  const results=tasks?.length?'<h2>'+t('cli.report.preview')+'</h2><section>'+tasks.map(task=>
    side(code(task.criterionId),esc(translated(task.before))+' → '+esc(translated(task.after))+
      ' · <b class="'+(task.outcome==='regressed'?'risk':'')+'">'+esc(translated(task.outcome))+'</b>')).join('')+'</section>':'';
  const evidence=(attempts??[]).map((a,i)=>{
    const ref=a.evidence;
    return '<div class="round"><b>'+t('cli.report.attempt',{number:i+1})+'</b> · '+
      (ref?t('cli.report.trial'):a.recheckId?t('cli.report.static'):t('cli.report.noMatch'))+
      references([a.attemptId,ref?.evaluationId,ref?.runId,ref?.trialId,a.recheckId,a.revision?.changeId,a.revision?.revision])+'</div>';
  }).join('');
  const reason=translated(data.reason,'');
  const summary=[t('cli.field.attempts')+' '+numeric(data.attempts),lead?'':translated(data.state),lead?'':reason].filter(Boolean).join(' · ');
  return {heading,facts,summary:results,evidence:'<h2>'+t('cli.report.exploration')+'</h2><section><p>'+esc(summary)+'</p>'+
    (evidence||unknown())+'</section>'};
}
function changeView(data:Data,links:string){
  const edits=data.edits as ReturnType<typeof editSummary>|undefined;
  if(!links&&!edits?.length&&!data.revision)return '';
  const files=(edits??[]).map(edit=>{
    const location=edit.file?code(edit.file)+':'+numeric(edit.before)+' → '+numeric(edit.after):label('revision','field');
    const excerpt=!links&&edit.original?'<div class="edit">'+editText(edit)+'</div>':'';
    return '<p>'+location+' · '+t('cli.report.removed',{n:edit.removed})+
      ' · '+t('cli.report.added',{n:edit.added})+'</p>'+excerpt;
  }).join('');
  const fallback=edits?.some(e=>e.original)?'':t('cli.report.unlinked');
  return '<h2>'+t('cli.report.change')+'</h2><section>'+files+(links||fallback)+
    '<p class="muted">'+t('cli.report.private')+'</p>'+references([data.changeId,data.revision])+'</section>';
}

// Render selected, version-bound facts. Never embed the full diff, logs or report object.
export function offlineReport(data:Data,projectId:string){
  const c=data.comparison as ComparisonReview|undefined;
  const comparison=c&&comparisonView(c);
  const improvement=data.attempts!==undefined?improvementView(data):undefined;
  const host=data.nativeTrial?hostTrialLines(data):undefined;
  const heading=host?.[0]??(c?advice(c):improvement?.heading??t('cli.report.notAssessed'));
  const coverage=['planned','executed','conclusive','unconfirmed'].filter(k=>typeof data[k]==='number')
    .map(k=>esc(label(k,'field'))+' '+numeric(data[k])).join(' · ');
  const conditions=[data.agent,...Array.isArray(data.models)?data.models:[]].filter(Boolean).map(code);
  const lead=(c?outcomeLines(data,c):improvement?.facts??[]).map(line=>'<p>'+esc(line)+'</p>').join('');
  const identity=references([projectId,data.id,data.runId,data.changeId,data.revision,data.assemblySha256],t('cli.report.identity'));
  return '<!doctype html><html lang="'+locale()+'"><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Wombat · '+heading+'</title><style>'+reportStyle+'</style>'+
    '<main><header><small>Wombat · '+t('cli.report.snapshot')+' · '+new Date().toISOString().slice(0,16).replace('T',' ')+' UTC</small>'+
    '<h1>'+heading+'</h1>'+lead+(coverage?'<p>'+coverage+'</p>':'')+identity+'<small>'+t('cli.report.frozen')+'</small></header>'+
    (host?host.slice(1).map(line=>'<p>'+esc(line)+'</p>').join(''):comparison?.summary??improvement?.summary??unknown())+
    (c?.criteria.length?'<p class="muted">'+t('cli.report.association')+'</p>':'')+
    (comparison?.evidence??improvement?.evidence??'')+changeView(data,comparison?.edits??'')+
    (conditions.length?'<h2>'+t('cli.report.conditions')+'</h2><p>'+conditions.join(' · ')+'</p>':'')+
    (host?'':usageView(data,!!improvement))+'</main></html>';
}
