import type {DiagnosisResult} from '../contracts.js';
import {label,plural,t} from '../copy/index.js';
import {behavior,context,environment,evidenceLabel,findingText,headline,priority,verification} from './diagnose.js';
import {esc,paragraphs,references} from './report-html.js';

const back=()=>'<a href="#top">'+t('cli.report.return')+'</a>';
const section=(id:string,title:string,content:string)=>content?
  '<h2 id="'+id+'" tabindex="-1">'+esc(title)+'</h2><section>'+content+back()+'</section>':'';

function representative(value:DiagnosisResult){
  const f=value.priority?.focus;
  if(!f)return '';
  const detail=value.details?.find(d=>d.id===f.detailId&&d.execution===f.execution);
  const ids=new Set([f.step,f.recovery,f.followup,f.submission]);
  const steps=detail?.steps.filter(step=>ids.has(step.id)).map(step=>{
    const action=step.command??step.action;
    const status=step.result==='success'?label('passed'):step.result==='failure'?label('failed'):label(step.result);
    const result=[status,step.verdict&&label(step.verdict),step.started,step.ended].filter(Boolean).join(' · ');
    const recovery=step.id===f.recovery?'<b>'+t('cli.report.recovery')+'</b> ':'';
    return '<div class="step">'+recovery+'<code>'+esc(action)+'</code><small>'+esc(result)+'</small>'+
      references([step.id])+'</div>';
  }).join('');
  const task=detail?'<h3>'+t('cli.diagnosis.evidence.goal')+'</h3>'+paragraphs([detail.expectation])+
    '<h3>'+t('cli.diagnosis.evidence.observed')+'</h3>'+paragraphs([detail.observation])+
    references([detail.execution,detail.id,detail.version]):'';
  const counter=f.counterexample?t('cli.diagnosis.counterexample',{id:f.counterexample}):t('cli.report.noCounter');
  const check=verification(f)??detail?.test;
  return section('sample',t('cli.report.sample'),task+(steps||paragraphs([t('cli.report.noSample')]))+
    paragraphs([counter])+references([value.diagnosisId+':'+f.issueId,...detail?.counterevidence??[]])+
    (check?'<h3>'+t('cli.report.verify')+'</h3>'+paragraphs([check]):''));
}

function findings(value:DiagnosisResult){
  const issues=value.issues.filter(i=>i.category!=='signal').map(i=>{
    const where=[i.location?.source,i.location?.line].filter(Boolean).join(':');
    const title=i.verificationAction?t('cli.diagnosis.verification',{action:i.verificationAction}):
      i.rule?label(i.rule,'rule'):i.title;
    return '<div class="step"><b>'+esc(title)+'</b> · '+esc(t(`cli.diagnosis.${i.severity}`))+
      (where?'<small><code>'+esc(where)+'</code></small>':'')+paragraphs([i.fact&&findingText(i.fact,i.rule)])+
      references([value.diagnosisId+':'+i.id,...i.gaps.map(evidenceLabel)])+'</div>';
  });
  return section('findings',t('cli.report.findings'),issues.join('')+paragraphs([
    value.truncated&&t('cli.diagnosis.summary.page',{total:value.total,returned:value.returned}),
    value.additionalCritical>0&&t(`cli.diagnosis.critical.${plural(value.additionalCritical)}`,{count:value.additionalCritical})]));
}

function activity(value:DiagnosisResult){
  const b=value.behavior;
  if(!b)return paragraphs(behavior(value));
  return paragraphs(behavior(value))+references([
    ...b.checks.flatMap(row=>[row.example,row.counterexample]),b.recoveryExample,b.correctionExample,b.followUp?.example]);
}

export function diagnosisView(value:DiagnosisResult,selected?:{id:string;lines:string[]}){
  const selection=selected?section('issue-'+esc(selected.id),t('cli.tui.selected'),
    paragraphs(selected.lines)+references([value.diagnosisId+':'+selected.id])):'';
  if(selected&&value.priority?.focus?.issueId!==selected.id)value={...value,priority:undefined};
  const scope=value.environment;
  const [decision,...rationale]=priority(value);
  const summary=headline({...value,details:undefined});
  const focus=value.priority?.focus;
  const verificationLine=focus&&verification(focus);
  const sample=representative(value);
  const risks=findings(value);
  const facts=activity(value);
  const nav=[sample&&['sample',t('cli.report.sample')],facts&&['behavior',t('cli.report.activity')],
    ['environment',t('cli.report.environment')],risks&&['findings',t('cli.report.findings')],['limits',t('cli.report.limits')]]
    .flatMap(item=>item?['<a href="#'+item[0]+'">'+esc(item[1])+'</a>']:[]).join('');
  const inventory=scope?environment(value):[];
  const factsAtTop=inventory.slice(0,2);
  const {from,until,zone}=value.history;
  const window=from&&until&&zone?t('cli.diagnosis.history.window',{from,until,zone}):undefined;
  const scopeLine=value.history.status==='not_requested'?t('cli.diagnosis.scope.static'):window;
  const lead=selection+paragraphs([...factsAtTop,scopeLine,summary,value.partial&&t('cli.diagnosis.partial')])+
    (decision?'<p class="decision">'+esc(decision)+'</p>':'')+'<nav>'+nav+'</nav>';
  // Retain the same counts as the terminal. Unselected task text and model
  // inspections are not part of the snapshot, even inside collapsed sections.
  const {history}=value;
  const tasks=history.tasks.map(task=>({...task,inspections:undefined,requirements:undefined,reviewGaps:undefined}));
  const limits=paragraphs([...context({...value,history:{...history,tasks}}).filter(line=>line!==window),
    ...history.excluded.map(e=>evidenceLabel(e.reason)+' × '+e.count),...value.gaps.map(evidenceLabel)]);
  const assets=scope?paragraphs(inventory.slice(2))+references(scope.examples.flatMap(e=>
    e.fingerprint?[[e.path??e.name,e.fingerprint].join(' · ')]:[])):
    paragraphs([t('cli.report.oldEnvironment')]);
  return {heading:t('cli.report.diagnosis'),lead,ids:[value.diagnosisId,value.checkId,value.program,value.taxonomy],
    summary:paragraphs(rationale.filter(line=>line!==verificationLine))+sample+section('behavior',t('cli.report.activity'),facts)+
      section('environment',t('cli.report.environment'),assets)+risks+section('limits',t('cli.report.limits'),limits)};
}
