import type {NativeSummary} from '@wombat/evaluation';
import {label,t} from '../copy/index.js';
import {esc,paragraphs,references} from './report-html.js';

type Task=NativeSummary['tasks'][number];
type Sample=NonNullable<Task['baseline']>;
const sides=['baseline','candidate'] as const;
const order=['regressed','unconfirmed','unchanged_failure','improved','preserved'];
const direction=(outcome:string)=>outcome==='unchanged_failure'?t('cli.report.unchangedFailure'):label(outcome);

function criterion(task:Task,id:string){
  const index=Number(id.slice(8));
  const command=task.commands?.[index-1];
  const text=task.comparisons?.find(c=>c.criterionId===id)?.label;
  const name=id.startsWith('forbidden-')?t('cli.diagnosis.review.forbidden')+' · '+(text??id):
    id==='requested-change'?t('cli.report.requested'):
    id.startsWith('protected-')?t('cli.report.protected')+' '+id.slice(10):
    command==='default_help'?t('cli.report.defaultHelp'):command==='long_help'?'--help':
    command==='syntax'?t('cli.report.syntax'):t('cli.report.call')+' '+index;
  const verdict=(sample?:Sample)=>{
    if(!sample)return t('cli.report.unknownSample');
    const check=sample.checks.find(c=>c.criterionId===id);
    if(check?.gap==='PARTIAL_CHECK')return t('cli.report.narrower');
    if(check?.gap==='EDIT_AFTER_CHECK')return t('cli.report.laterEdit');
    if(check?.gap==='FINAL_EDIT_UNCONFIRMED'||check?.gap==='FINAL_RESULT_UNCONFIRMED')return t('cli.report.finalUnknown');
    if(!check||check.status==='unconfirmed'||check.evidence==='insufficient')return t('cli.report.unknown');
    if(id.startsWith('forbidden-'))return t(check.status==='pass'?'cli.diagnosis.review.respected':'cli.diagnosis.review.violated');
    if(check.evidence==='complete_trace'){
      if(!sample.complete)return t('cli.report.partial');
      return command==='default_help'&&sample.pluginHelp?t('cli.report.pluginOnly'):t('cli.report.invocationMismatch');
    }
    if(check.evidence==='command')return t(check.status==='pass'?'cli.report.ran':'cli.report.failed');
    return label(check.status);
  };
  const title=text&&!id.startsWith('forbidden-')?(id.startsWith('command-')?text:name+' · '+text):name;
  return {name:title,limited:id.startsWith('command-')&&!text&&(!command||command==='other'),
    before:verdict(task.baseline),after:verdict(task.candidate)};
}

function notes(sample?:Sample){
  if(!sample)return [t('cli.report.unknownSample')];
  return [!sample.assignmentVerified&&t('cli.report.assignmentUnknown'),!sample.loaded&&t('cli.report.noLoad'),
    !sample.complete&&t('cli.report.partial'),...sample.violations.map(term=>t('cli.report.outOfScope',{term}))].filter(Boolean);
}

// Pair only by the frozen criterion identity. Evaluation owns all comparisons.
function presentation(trial:NativeSummary){
  const heading=trial.recommendation==='adopt'?t('cli.report.adopt'):
    trial.recommendation==='keep_original'?t('cli.report.keep'):t('cli.report.more');
  const counts=t('cli.report.hostCounts',{tasks:trial.taskCount,checks:trial.checkCount,done:trial.executed,total:trial.planned});
  const cost='Agent CLI · '+label(trial.execution)+' · '+t('cli.field.sessions')+' '+trial.budget.sessions+'/'+trial.budget.maxSessions+
    ' · Token '+(trial.usage.total??t('cli.report.unavailable'));
  const rows=trial.tasks.flatMap((task,i)=>{
    const ids=new Set([...task.comparisons?.map(c=>c.criterionId)??[],
      ...sides.flatMap(side=>task[side]?.checks.map(c=>c.criterionId)??[])]);
    return [...ids].map(id=>{
      const outcome=task.comparisons?.find(c=>c.criterionId===id)?.outcome??'unconfirmed';
      return {task,i,id,outcome,...criterion(task,id)};
    });
  }).sort((a,b)=>order.indexOf(a.outcome)-order.indexOf(b.outcome));
  const gaps=[trial.scope==='once'&&t('cli.report.singleTask'),!trial.revision&&t('cli.report.unknownRevision'),
    trial.tasks.some(task=>!task.comparisons?.length)&&t('cli.report.unknownPair'),
    trial.tasks.some(task=>task.paired===false)&&t('cli.report.conditionsUnknown'),
    rows.some(r=>r.limited)&&t('cli.report.unknownCall')].filter(Boolean);
  const warnings=trial.tasks.flatMap((task,i)=>notes(task.candidate).map(text=>({i,text:task.title+' · '+label('candidate')+' · '+text})));
  return {heading,counts,cost,rows,gaps,warnings};
}

export function hostTrialLines(trial:NativeSummary,details:boolean){
  const {heading,counts,cost,rows,gaps,warnings}=presentation(trial);
  const lines=[heading,counts,...warnings.map(w=>w.text),...gaps,cost,
    ...rows.map(r=>[direction(r.outcome),r.task.title,r.name,r.before+' → '+r.after].join(' · '))];
  for(const task of trial.tasks){
    lines.push(...notes(task.baseline).map(n=>task.title+' · '+label('baseline')+' · '+n));
    if(details)for(const side of sides){
      const sample=task[side];
      if(sample)lines.push([task.title,label(side),task.output,sample.outputSha256,sample.trialId,
        ...sample.checks.flatMap(c=>c.itemIds??[])].filter(Boolean).join(' · '));
    }
  }
  return lines.filter((line):line is string=>typeof line==='string');
}

type Rows=ReturnType<typeof presentation>['rows'];
function taskProof(task:Task,i:number,revision:boolean,rows:Rows){
  const duet=(cell:(side:typeof sides[number])=>string)=>'<div class="duet">'+
    sides.map(side=>'<div><b class="side">'+label(side)+'</b>'+cell(side)+'</div>').join('')+'</div>';
  const checks=rows.map(row=>'<div class="step"><h3>'+esc(row.name)+'</h3>'+duet(side=>{
    const proof=task[side]?.checks.find(c=>c.criterionId===row.id);
    return esc(side==='baseline'?row.before:row.after)+references(proof?.itemIds??[]);
  })+'</div>').join('');
  const samples=duet(side=>{
    const sample=task[side];
    return paragraphs(notes(sample))+(sample?
      references([sample.trialId,sample.profileSha256,sample.traceSha256,sample.harnessSha256],t('cli.report.trialReference'))+
      (sample.outputSha256?references([sample.outputSha256],t('cli.report.output')+' · SHA-256'):
        '<p>'+t('cli.report.output')+' · '+t('cli.report.unavailable')+'</p>'):'');
  });
  const role=task.role==='original'?t('cli.report.originalTask'):task.role==='adjacent'?t('cli.report.adjacentTask'):
    task.role==='outside'?t('cli.report.outsideTask'):'';
  return '<article tabindex="-1" id="task'+i+'"><h2>'+esc([role,task.title].filter(Boolean).join(' · '))+'</h2><code>'+esc(task.output)+'</code>'+
    checks+samples+'<nav><a href="#comparison">'+t('cli.report.back')+'</a>'+
    (revision?'<a href="#revision">'+t('cli.report.viewRevision')+'</a>':'')+'</nav></article>';
}

export function hostTrialView(trial:NativeSummary){
  const {heading,counts,cost,rows,gaps,warnings}=presentation(trial);
  const link=(i:number,text:string)=>'<a href="#task'+i+'">'+esc(text)+'</a>';
  const first=rows[0];
  const lead='<p>'+esc(counts)+'</p>'+
    (first?'<p class="decision">'+esc(direction(first.outcome))+' · '+link(first.i,first.name)+'　'+
      esc(first.before+' → '+first.after)+'</p>':'')+
    warnings.slice(0,2).map(w=>'<p class="risk">'+link(w.i,w.text)+'</p>').join('')+
    paragraphs(gaps);
  const cells=rows.map(r=>{
    const tone=r.outcome==='regressed'||r.outcome==='unchanged_failure'?'risk':r.outcome==='improved'?'gain':'';
    return '<div class="row"><b>'+link(r.i,r.name)+'<small>'+esc(r.task.title)+'</small></b>'+
      '<div><small class="side">'+label('baseline')+'</small>'+esc(r.before)+'</div>'+
      '<div><small class="side">'+label('candidate')+'</small>'+esc(r.after)+'</div>'+
      '<b class="'+tone+'">'+esc(direction(r.outcome))+'</b></div>';
  }).join('');
  const matrix='<div id="comparison" tabindex="-1" class="matrix"><div class="row head">'+
    [t('cli.report.criteria'),t('cli.report.before'),t('cli.report.after'),t('cli.report.direction')].map(h=>'<span>'+h+'</span>').join('')+
    '</div>'+(cells||paragraphs([t('cli.report.noRounds')]))+'</div>';
  const evidence='<h2>'+t('cli.report.checkEvidence')+'</h2>'+trial.tasks.map((task,i)=>taskProof(task,i,!!trial.revision,rows.filter(row=>row.i===i))).join('');
  const usage='<h2>'+t('cli.report.usage')+'</h2>'+paragraphs([cost,t('cli.report.totalOnly')]);
  return {heading,lead,summary:matrix+paragraphs([t('cli.report.association'),trial.revision&&t('cli.report.unlinked')]),evidence,usage};
}
