import {isAbsolute,relative} from 'node:path';
import type {DiagnosisResult} from '@wombat/protocol';
import {t} from '../copy/index.js';
import {diagnosisCommands,issueCommands} from '../commands/hints.js';

function label(code:string){
  switch(code){
    case 'not_requested':return t('cli.diagnosis.not_requested');
    case 'completed':return t('cli.diagnosis.completed');
    case 'observed':return t('cli.diagnosis.observed');
    case 'partial':return t('cli.diagnosis.partial');
    case 'empty':return t('cli.diagnosis.empty');
    case 'unavailable':return t('cli.diagnosis.unavailable');
    case 'aborted':return t('cli.diagnosis.aborted');
    case 'unknown':return t('cli.diagnosis.unknown');
    case 'high':return t('cli.diagnosis.high');
    case 'medium':return t('cli.diagnosis.medium');
    case 'low':return t('cli.diagnosis.low');
    case 'GOAL_UNKNOWN':return t('cli.diagnosis.GOAL_UNKNOWN');
    case 'ACTIVE':return t('cli.diagnosis.ACTIVE');
    case 'OUTSIDE_WINDOW':return t('cli.diagnosis.OUTSIDE_WINDOW');
    case 'UNVERIFIED_SOURCE_OR_PROJECT':return t('cli.diagnosis.UNVERIFIED_SOURCE_OR_PROJECT');
    case 'REQUEST_COVERAGE_UNKNOWN':return t('cli.diagnosis.REQUEST_COVERAGE_UNKNOWN');
    case 'ACCEPTANCE_UNKNOWN':return t('cli.diagnosis.ACCEPTANCE_UNKNOWN');
    case 'CAUSE_UNKNOWN':return t('cli.diagnosis.CAUSE_UNKNOWN');
    case 'RESULT_UNKNOWN':return t('cli.diagnosis.RESULT_UNKNOWN');
    case 'SOURCE_UNAVAILABLE':return t('cli.diagnosis.SOURCE_UNAVAILABLE');
    case 'FROZEN_MATERIALS':return t('cli.diagnosis.FROZEN_MATERIALS');
    case 'HISTORICAL_ENVIRONMENT':return t('cli.diagnosis.HISTORICAL_ENVIRONMENT');
    case 'INDEPENDENT_CRITERIA':return t('cli.diagnosis.INDEPENDENT_CRITERIA');
    case 'ORIGINAL_PROMPT':return t('cli.diagnosis.ORIGINAL_PROMPT');
    case 'DETAIL_LIMIT':return t('cli.diagnosis.DETAIL_LIMIT');
    case 'UNRESOLVED_FAILURE':return t('cli.diagnosis.UNRESOLVED_FAILURE');
    default:return code;
  }
}
export function renderDiagnosis(value:DiagnosisResult,json:boolean,project:string){
  const {history,analysis}=value;
  const unconfirmed=history.tasks.reduce((n,task)=>n+task.unconfirmedFailures,0);
  const summary=t('cli.diagnosis.summary',{id:value.diagnosisId,check:value.checkId,total:value.total,
    history:label(history.status),tasks:history.completed,trials:history.trials??0,model:label(analysis.status),sessions:analysis.sessions})+(unconfirmed?' · '+t('cli.diagnosis.unknownFailures',{count:unconfirmed}):'');
  const next=diagnosisCommands(value,project);

  function location(source:string){
    if(!isAbsolute(source))return source;
    const path=relative(project,source);
    return path.startsWith('..')||isAbsolute(path)?'[external]':path||'.';
  }
  const issues=value.issues.map(i=>({...i,next:issueCommands(value,i,project),
    location:i.location&&{...i.location,source:location(i.location.source)}}));
  if(json)return ({outputVersion:1,status:'completed',summary,data:{...value,issues},
    next:[...issues.flatMap(i=>i.next),...next]});
  const lines=[summary,value.partial&&history.status!=='partial'?t('cli.diagnosis.partial'):'',analysis.model,
    ...history.outcomes.map(o=>label(o.outcome)+' '+o.tasks),history.from&&[history.from,history.until,history.zone].join(' .. '),
    t('cli.diagnosis.scope',{agents:value.scope.map(s=>s.agent).join(', ')}),...history.excluded.map(e=>label(e.reason)+' '+e.count),
    t('cli.diagnosis.coverage',{version:value.taxonomy}),
    ...value.coverage.filter(c=>c.staticRules.length||c.historySteps||c.attributed).map(c=>
      [c.layer,c.staticRules.join(', '),history.status!=='not_requested'?
        t('cli.diagnosis.counts',{steps:c.historySteps,attributed:c.attributed}):''].filter(Boolean).join('  ')),
    ...issues.flatMap(i=>[value.diagnosisId+':'+i.id+'  '+label(i.severity)+'  '+(i.verificationAction?t('cli.diagnosis.verification',{action:i.verificationAction}):i.title),
      i.location?[i.location.source,i.location.line].filter(Boolean).join(':'):'',
      (i.diagnoses.length?t('cli.diagnosis.basis'):i.basis)+'  '+(i.comparable?i.affected+'/'+i.comparable:''),
      ...i.diagnoses.length?[t('cli.diagnosis.impact',{retries:i.retries,unknown:i.inconclusive}),
        i.affected?t('cli.diagnosis.recovery',{recovered:i.recovered,unresolved:i.unresolved}):'',
        ...i.flaws.map(f=>value.diagnosisId+':'+f.id+'  '+f.mechanism+'  '+f.tasks+'  '+f.layers.join(', ')),
        ...value.details?i.counterexamples.slice(0,3).map(id=>t('cli.diagnosis.counterexample',{id})):[]]:[],
      ...i.next]),value.additionalCritical?t('cli.diagnosis.critical',{count:value.additionalCritical}):'',
    ...value.details?.flatMap(d=>[t('cli.diagnosis.example',{id:d.id}),d.expectation,d.observation,d.reason,d.mechanism,d.test,d.source,d.version,d.ended,label(d.outcome),
      ...d.responsibilities?.map(a=>[a.layer,a.mechanism,a.reason,a.anchor,...a.steps].join(' '))??[],
      ...d.steps.filter(s=>d.evidence.includes(s.id)||d.recovery.includes(s.id)||d.responsible.includes(s.id)).flatMap(s=>[[s.id,s.action,s.result,s.verdict,s.started,s.ended,s.locations.join(',')].join(' '),
        ...s.calls?.map(c=>[c.id,c.action,c.result,c.exit,c.transport,c.locations.join(',')].join(' '))??[]]),...d.gaps.filter(g=>!value.gaps.includes(g)).map(label)])??[],
    ...value.draft?[t('cli.diagnosis.preview'),value.draft.prompt,...value.draft.criteria,...value.draft.missing.map(label),value.draft.missing.includes('SOURCE_UNAVAILABLE')?'':t('cli.diagnosis.prepare')]:[],
    ...value.gaps.filter(g=>g!=='EXPECTATION_UNCONFIRMED'&&!history.excluded.some(e=>e.reason===g)).map(label),...next];
  return lines.filter(Boolean).join('\n');
}
