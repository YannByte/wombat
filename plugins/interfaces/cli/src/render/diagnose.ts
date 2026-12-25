import {isAbsolute,relative} from 'node:path';
import type {DiagnosisResult,StaticObservation} from '../contracts.js';
import {t,plural,label} from '../copy/index.js';
import {diagnosisActions,issueCommands} from '../commands/hints.js';
import {projectCommand} from '../commands/command.js';

type Issue=DiagnosisResult['issues'][number];
type Detail=NonNullable<DiagnosisResult['details']>[number];
type Focus=NonNullable<NonNullable<DiagnosisResult['priority']>['focus']>;

// Never parse stored evidence or a model response as copy.
export function findingText(fact:StaticObservation,rule?:string) {
  const {state,target,name,provider,host,constraint}=fact;
  if (constraint) return t(`cli.diagnosis.fact.${constraint}`);
  if (target==='variable' && name && provider && host)
    return t('cli.diagnosis.fact.variable',{name,provider,host});
  if (target==='package' && name && state==='invalid') return t('cli.diagnosis.fact.emptyScript',{name});
  if (target && target!=='variable' && name && state==='missing')
    return t(`cli.diagnosis.fact.missing.${target}`,{name});
  if (fact.approval) return t('cli.diagnosis.fact.approval');
  if (rule==='instruction.entry' && state==='missing') return t('cli.diagnosis.fact.entry');
  if (rule==='hook.definition' && state==='invalid') return t('cli.diagnosis.fact.hook');
  return t(`cli.diagnosis.fact.${state}`);
}

// Only protocol codes with a known meaning have local labels.
export function evidenceLabel(code:string){
  switch(code){
    case 'REQUEST_COVERAGE_UNKNOWN':return t('cli.diagnosis.REQUEST_COVERAGE_UNKNOWN');
    case 'ACCEPTANCE_UNKNOWN':return t('cli.diagnosis.ACCEPTANCE_UNKNOWN');
    case 'CAUSE_UNKNOWN':return t('cli.diagnosis.CAUSE_UNKNOWN');
    case 'REQUIREMENT_LINK_LIMIT':return t('cli.diagnosis.review.limit');
    case 'INTENT_PARTIAL':return t('cli.diagnosis.review.intentPartial');
    case 'REQUIREMENT_UNOBSERVED':return t('cli.diagnosis.review.unobserved');
    case 'RESULT_UNKNOWN':return t('cli.diagnosis.RESULT_UNKNOWN');
    case 'DETAIL_LIMIT':return t('cli.diagnosis.DETAIL_LIMIT');
    case 'UNRESOLVED_FAILURE':return t('cli.diagnosis.UNRESOLVED_FAILURE');
    case 'SOURCE_UNAVAILABLE':return t('cli.diagnosis.SOURCE_UNAVAILABLE');
    case 'ORIGINAL_PROMPT':return t('cli.diagnosis.ORIGINAL_PROMPT');
    case 'FROZEN_MATERIALS':return t('cli.diagnosis.FROZEN_MATERIALS');
    case 'HISTORICAL_ENVIRONMENT':return t('cli.diagnosis.HISTORICAL_ENVIRONMENT');
    case 'INDEPENDENT_CRITERIA':return t('cli.diagnosis.INDEPENDENT_CRITERIA');
    case 'INSUFFICIENT_EVIDENCE':return t('cli.diagnosis.INSUFFICIENT_EVIDENCE');
    case 'NO_MODEL_INPUT':return t('cli.diagnosis.NO_MODEL_INPUT');
    case 'ACTIVE':return t('cli.diagnosis.ACTIVE');
    case 'NOT_COMPLETED':return t('cli.tui.incomplete');
    case 'OUTSIDE_WINDOW':return t('cli.diagnosis.OUTSIDE_WINDOW');
    case 'UNVERIFIED_SOURCE_OR_PROJECT':return t('cli.diagnosis.UNVERIFIED_SOURCE_OR_PROJECT');
    case 'TRIAL_OR_SUBAGENT':return t('cli.diagnosis.TRIAL_OR_SUBAGENT');
    case 'GOAL_UNKNOWN':return t('cli.diagnosis.GOAL_UNKNOWN');
    case 'BOUNDARIES_UNCONFIRMED':return t('cli.diagnosis.BOUNDARIES_UNCONFIRMED');
    case 'INCOMPLETE':return t('cli.diagnosis.INCOMPLETE');
    case 'AMBIGUOUS_VERSION':return t('cli.diagnosis.AMBIGUOUS_VERSION');
    case 'UNREADABLE':return t('cli.diagnosis.UNREADABLE');
    case 'ENTRY_LIMIT':return t('cli.diagnosis.entryLimit');
    case 'MODEL_CONNECTION_FAILED':return t('cli.diagnosis.modelConnection');
    case 'MODEL_STREAM_DISCONNECTED':return t('cli.diagnosis.modelStream');
    case 'DEADLINE':return t('cli.diagnosis.deadline');
    case 'TOKEN_LIMIT':return t('cli.diagnosis.tokenLimit');
    case 'TIME_LIMIT':return t('cli.diagnosis.timeLimit');
    case 'BYTE_LIMIT':return t('cli.diagnosis.byteLimit');
    case 'DISCOVERY_LIMIT':return t('cli.diagnosis.DISCOVERY_LIMIT');
    case 'DEPTH_LIMIT':return t('cli.diagnosis.DEPTH_LIMIT');
    case 'TASK_LIMIT':return t('cli.diagnosis.TASK_LIMIT');
    case 'NATIVE_COVERAGE_UNCONFIRMED':return t('cli.diagnosis.NATIVE_COVERAGE_UNCONFIRMED');
    case 'STATIC_TRUNCATED':return t('cli.diagnosis.STATIC_TRUNCATED');
    case 'TRACE_LIMIT':return t('cli.diagnosis.TRACE_LIMIT');
    case 'MODEL_INCOMPLETE':return t('cli.diagnosis.MODEL_INCOMPLETE');
    case 'MISSING_PARENT':return t('cli.diagnosis.MISSING_PARENT');
    case 'AMBIGUOUS_CALL':return t('cli.diagnosis.AMBIGUOUS_CALL');
    case 'ORPHAN_RESPONSE':return t('cli.diagnosis.ORPHAN_RESPONSE');
    case 'CONFLICTING_LOCATION':return t('cli.diagnosis.CONFLICTING_LOCATION');
    case 'CONCURRENT_WRITES':return t('cli.diagnosis.CONCURRENT_WRITES');
    case 'END_UNKNOWN':return t('cli.diagnosis.END_UNKNOWN');
    case 'DIRECTORY_UNCONFIRMED':return t('cli.diagnosis.DIRECTORY_UNCONFIRMED');
    case 'ANCHOR_UNCONFIRMED':return t('cli.diagnosis.ANCHOR_UNCONFIRMED');
    case 'BACKTRACK_LIMIT':return t('cli.diagnosis.BACKTRACK_LIMIT');
    case 'LINK_LIMIT':return t('cli.diagnosis.LINK_LIMIT');
    case 'CYCLE':return t('cli.diagnosis.CYCLE');
    case 'SEMANTIC_COVERAGE_PARTIAL':return t('cli.diagnosis.SEMANTIC_COVERAGE_PARTIAL');
    case 'SEMANTIC_LINKS_UNAVAILABLE':return t('cli.diagnosis.SEMANTIC_LINKS_UNAVAILABLE');
    case 'SCOPE_CHANGED':return t('cli.diagnosis.SCOPE_CHANGED');
    case 'ASSEMBLY_CHANGED':return t('cli.diagnosis.ASSEMBLY_CHANGED');
    case 'EXPECTATION_UNCONFIRMED':return t('cli.diagnosis.EXPECTATION_UNCONFIRMED');
    case 'completed':return t('cli.diagnosis.completed');
    case 'aborted':return t('cli.diagnosis.aborted');
    case 'unknown':return t('cli.diagnosis.unknownOutcome');
    default:return code.startsWith('AGENT_VERSION_CHANGED/')?
      t('cli.diagnosis.AGENT_VERSION_CHANGED',{agent:code.slice('AGENT_VERSION_CHANGED/'.length)}):code;
  }
}
function layer(code:string){
  return code==='E'||code==='T'||code==='C'||code==='L'||code==='O'||code==='V'||code==='G'?
    t(`cli.diagnosis.coverage.${code}`):code;
}

function issueHeadline(value:DiagnosisResult){
  if(value.draft)return t('cli.diagnosis.preview');
  if(value.details)return t('cli.diagnosis.summary.detail');
  const {total,returned,partial,history}=value;
  if(!total)return t(partial||history.status==='partial'||history.status==='unavailable'||value.priority?.status==='insufficient'?
    'cli.diagnosis.summary.partialEmpty':'cli.diagnosis.summary.none');
  if(value.overview&&(value.overview.signals||value.overview.reviews))
    return t('cli.diagnosis.summary.overview',value.overview);
  if(returned<total)return t(value.check?'cli.diagnosis.summary.first':'cli.diagnosis.summary.page',{total,returned});
  const pending=value.issues.filter(i=>i.findingId&&i.severity==='unknown').length;
  if(pending===total)return t('cli.diagnosis.summary.pending');
  if(pending)return t('cli.diagnosis.summary.mixed',{confirmed:total-pending,pending});
  return t(`cli.diagnosis.summary.${plural(total)}`,{count:total});
}

export function headline(value:DiagnosisResult){
  const summary=issueHeadline(value);
  if(value.details||value.draft)return summary;
  const calls=value.history.tasks.reduce((n,s)=>n+(s.calls??0),0);
  if(!calls||value.history.tasks.some(s=>s.knownResults))return summary;
  return value.total?summary+' '+t('cli.diagnosis.unknownHistory',{calls}):t('cli.diagnosis.noResults',{calls});
}

export function environment(value:DiagnosisResult){
  const env=value.environment??value.check?.summary?.environment;
  if(!env)return [t('cli.diagnosis.env.unknown')];
  const {project,cwd,configurationAgents,agentVersions,assets,counts,examples,gaps,excluded}=env;
  const agents=configurationAgents.map(agent=>[agent,agentVersions[agent]].filter(Boolean).join(' ')).join(', ');
  const inventory=counts.map(row=>t(`cli.diagnosis.env.${row.kind}`)+' '+row.count).join(' · ');
  return [t('cli.diagnosis.env.project',{project,cwd}),t('cli.diagnosis.env.host',{agents}),
    assets?t('cli.diagnosis.env.found',{counts:inventory}):t('cli.diagnosis.env.none'),
    ...examples.map(item=>[configurationAgents.length>1?item.agent:'',item.path??item.name,
      t(`cli.diagnosis.env.${item.activation}`),t(`cli.diagnosis.env.${item.availability}`)].filter(Boolean).join(' · ')),
    t('cli.diagnosis.env.boundary'),
    env.truncated?t('cli.diagnosis.env.partial'):'',
    excluded?t('cli.diagnosis.env.excluded',{count:excluded}):'',
    ...gaps.map(reason=>t('cli.diagnosis.env.gap',{reason:
      reason==='SKILL_SCOPE_PARTIAL'||reason==='COVERAGE_UNKNOWN'||reason==='MORE_GAPS'?
        t(`cli.diagnosis.env.${reason}`):reason})),
    assets>examples.length?t('cli.diagnosis.env.more',{shown:examples.length,total:assets}):
      env.omitted?t('cli.diagnosis.env.saved'):''].filter(Boolean);
}

export function behavior(value:DiagnosisResult){
  const b=value.behavior;
  if(!b)return value.history.completed?[t('cli.diagnosis.behavior.unavailable')]:[];
  const follow=b.followUp;
  const usage=[b.durationMs!==undefined?b.durationMs+' ms':'',b.tokens!==undefined?b.tokens+' tokens':''].filter(Boolean).join(' · ');
  const example=(ref?:string)=>ref?t('cli.diagnosis.behavior.example',{id:ref.slice(0,12)}):'';
  return [...follow?[[t('cli.diagnosis.followUp.revision',{revision:follow.revision}),follow.appliedAt].filter(Boolean).join(' · '),
      follow.status==='observed'?t('cli.diagnosis.followUp.observed',follow):t(`cli.diagnosis.followUp.${follow.status}`),
      example(follow.example),t('cli.diagnosis.followUp.limit')]:[],
    ...b.completed?[t('cli.diagnosis.behavior.scope',b),
      b.checks.some(c=>c.unknown)?t('cli.diagnosis.behavior.finalUnknown'):'',
      ...b.checks.map(row=>[t(`cli.diagnosis.review.${row.mode}`),row.action,t('cli.diagnosis.behavior.check',row),
        example(row.example),row.counterexample&&(row.example?t('cli.diagnosis.counterexample',{id:row.counterexample.slice(0,12)}):
          example(row.counterexample))].filter(Boolean).join(' · ')),
      b.omitted?t('cli.diagnosis.behavior.omitted',{count:b.omitted}):'',
      b.recovered?[t('cli.diagnosis.behavior.recovered',{count:b.recovered}),example(b.recoveryExample)].filter(Boolean).join(' · '):'',
      b.corrections?[t('cli.diagnosis.behavior.corrections',{count:b.corrections}),example(b.correctionExample)].filter(Boolean).join(' · '):'',
      usage?t('cli.diagnosis.behavior.cost',{usage}):'']:[]].filter(Boolean);
}

export function context({history,analysis,scope,environment}:DiagnosisResult){
  const {status,completed,excerpts,trials,from,until,zone}=history;
  const {sessions}=analysis;
  const failures=history.tasks.reduce((n,task)=>n+task.unconfirmedFailures,0);
  const measured=history.tasks.filter(task=>task.calls!==undefined);
  const calls=measured.reduce((n,task)=>n+task.calls!,0);
  const known=measured.reduce((n,task)=>n+(task.knownResults??0),0);
  const commands=measured.reduce((n,t)=>n+(t.commandResults?.commands??0),0);
  const exits=measured.reduce((n,t)=>n+(t.commandResults?.exits??0),0);
  const nonzero=measured.reduce((n,t)=>n+(t.commandResults?.nonzero??0),0);
  const attributed=measured.reduce((n,task)=>n+(task.attributed??0),0);
  const unseen=[...new Set(history.tasks.flatMap(task=>task.requirements?.filter(r=>r.mode==='required'&&r.status==='not_observed').map(r=>r.action)??[]))];
  const prohibited=new Set(history.tasks.flatMap(task=>task.requirements?.filter(r=>r.status==='violated').map(r=>r.action)??[]));
  const inspected=history.tasks.flatMap(task=>task.inspections??[]);
  const open=[...new Set(history.tasks.flatMap(task=>task.reviewGaps??[]))];
  const agents=scope.map(s=>s.agent).join(', ');
  const lines=[!environment&&agents?t('cli.diagnosis.scope',{agents}):''];
  if(status==='not_requested'&&analysis.status==='not_requested')return [[...lines,t('cli.diagnosis.scope.static')].filter(Boolean).join(' · ')];
  return [...lines,status==='partial'?t('cli.diagnosis.partialHistory'):
    status==='observed'?'':t(`cli.diagnosis.history.${status}`),
    from&&until&&zone&&t('cli.diagnosis.history.window',{from,until,zone}),
    completed||from?t(`cli.diagnosis.history.${plural(completed)}`,{count:completed}):'',
    excerpts?t(`cli.diagnosis.history.excerpt.${plural(excerpts)}`,{count:excerpts}):'',
    trials?t(`cli.diagnosis.history.trials.${plural(trials)}`,{count:trials}):'',
    calls?t('cli.diagnosis.results',{known,calls,attributed}):'',
    commands?t('cli.diagnosis.commandResults',{commands,exits,nonzero}):'',
    ...[...prohibited].map(action=>[t('cli.diagnosis.review.violated'),action].join(' · ')),
    unseen.length?t('cli.diagnosis.review.unseen',{actions:unseen.join(', ')}):'',
    ...inspected.length?[t('cli.diagnosis.review.inspected'),...inspected.slice(0,3).map(i=>i.source+':'+i.line+' · '+i.conclusion)]:[],
    ...open.length?[t('cli.diagnosis.review.openQuestions'),...open.slice(0,3)]:[],
    ...analysis.shortlist&&completed?[t('cli.diagnosis.shortlist',{total:analysis.shortlist.considered,
      candidates:analysis.shortlist.candidates,picks:analysis.shortlist.picks.length}),
      !analysis.shortlist.picks.length?t('cli.diagnosis.shortlist.none'):'',
      analysis.selected?t('cli.diagnosis.shortlist.allocated',{count:analysis.selected.length}):'',
      analysis.reviewed||analysis.status==='not_requested'?t('cli.diagnosis.shortlist.actual',{count:analysis.reviewed?.length??0}):'',
      ...analysis.shortlist.picks.map(p=>[t(`cli.diagnosis.shortlist.${p.reason}`),p.source,
        t('cli.diagnosis.shortlist.tasks',{count:p.tasks}),p.execution.slice(0,12)].filter(Boolean).join(' · '))]:[],
    analysis.screened?t('cli.diagnosis.selection',{screened:analysis.screened.length,selected:analysis.selected?.length??0}):'',
    analysis.budget?t('cli.diagnosis.budget',{sessions,limit:analysis.budget.sessions,
      turns:analysis.investigations?.reduce((n,i)=>n+i.turns,0)??0,reads:analysis.investigations?.reduce((n,i)=>n+i.reads.length,0)??0}):'',
    ...[...new Set([analysis.stop,...analysis.investigations?.map(i=>i.stop)??[]])].flatMap(reason=>
      reason?[t('cli.diagnosis.stop',{reason:reason==='NO_CANDIDATES'||reason==='SESSION_LIMIT'?
        t(`cli.diagnosis.stop.${reason}`):evidenceLabel(reason)})]:[]),
    analysis.skipped?.length?t('cli.diagnosis.skipped',{count:analysis.skipped.length}):'',
    analysis.uncovered.length?t('cli.diagnosis.uncovered',{count:analysis.uncovered.length}):'',
    failures?t(`cli.diagnosis.issue.unknown.${plural(failures)}`,{count:failures}):'',
    ...history.outcomes.map(o=>evidenceLabel(o.outcome)+'  '+o.tasks),
    !analysis.shortlist&&analysis.reviewed?.length?t('cli.diagnosis.reviewed',{count:analysis.reviewed.length}):'',
    analysis.status==='not_requested'?(analysis.reviewed?.length?'':t('cli.diagnosis.analysis.none')):!sessions?t('cli.diagnosis.model.zero'):
      [analysis.model,t(`cli.diagnosis.analysis.${analysis.status}`),
        t(`cli.diagnosis.model.${plural(sessions)}`,{count:sessions})].filter(Boolean).join(' · ')];
}

export function stageFollowup(f:Focus){
  const order=f.stageOrder;
  if(order&&f.followup)return t('cli.diagnosis.order.later',{step:f.step.slice(0,12),later:f.followup.slice(0,12),
    standalone:order.standalone,scope:order.scope,count:order.outerSuccess});
}

export function protection(f:Focus){
  if(f.stageOrder)return t('cli.diagnosis.order.keep');
  return f.kind==='detour'||f.kind==='active_task'||f.kind==='inactive_test'||f.kind==='reviewed'?
    t(`cli.diagnosis.priority.protect.${f.kind}`):f.protect;
}

export function verification(f:Focus){
  if(f.stageOrder)return t('cli.diagnosis.order.test',{action:f.action});
  switch(f.kind){
    case 'detour':return t('cli.diagnosis.priority.checkDetour');
    case 'omission':return t('cli.diagnosis.priority.checkOmission',{action:f.action});
    case 'inactive_test':return t(f.verifyFirst?'cli.diagnosis.priority.verifySuite':'cli.diagnosis.priority.check.inactive_test');
    case 'active_task':return t('cli.diagnosis.priority.check.active_task');
    case 'reporting':return t('cli.diagnosis.priority.checkReporting');
    case 'investigate':case 'reviewed':return f.verification;
  }
}

export function priority(value:DiagnosisResult){
  const p=value.priority;
  if(!p)return [];
  if(p.status==='none'&&!value.total)return [t('cli.diagnosis.priority.keep')];
  if(p.status==='insufficient'&&p.experiments)return [t('cli.diagnosis.priority.experiments',{count:p.experiments})];
  if(p.status!=='selected')return [t(`cli.diagnosis.priority.${p.status}`)];
  const f=p.focus;
  if(!f)return [];
  const {action}=f;
  const location=[f.source&&t('cli.diagnosis.priority.lead',{location:[f.source,f.line].filter(Boolean).join(':')}),
    f.version&&t('cli.diagnosis.priority.version',{version:f.version}),f.quote,
    f.stageOrder?protection(f):f.protect&&t('cli.diagnosis.preserve',{behavior:protection(f)??f.protect})];
  const order=f.stageOrder;
  if(order&&f.followup)return [
    [t(value.analysis.status==='not_requested'&&!value.analysis.reviewed?.length?
      'cli.diagnosis.order.local':'cli.diagnosis.order.unconfirmed'),t('cli.diagnosis.order.first',{action,observed:order.observed,completed:order.completed.join(' → '),
      linked:f.affected,minutes:Math.round(order.durationMs/6000)/10})].join(' '),
    ...location,
    stageFollowup(f),verification(f)];
  if(f.kind==='reporting')return [
    t('cli.diagnosis.priority.reporting',{action,alternative:f.alternative??''}),
    ...location,...population(f),
    t('cli.diagnosis.priority.claim',{claim:f.summary??''}),
    t('cli.diagnosis.priority.step',{step:[f.step,f.followup,f.submission].map(id=>id?.slice(0,12)).join(' → ')}),
    t('cli.diagnosis.priority.checkReporting')];
  if(f.kind==='investigate')return [t('cli.diagnosis.priority.investigate',{summary:f.summary??''}),
    ...location,...population(f),
    f.alternative&&t('cli.diagnosis.experiment',{change:f.alternative}),
    t('cli.diagnosis.priority.step',{step:f.step.slice(0,12)}),f.verification,f.expectedChange];
  const reason=f.kind==='detour'?t('cli.diagnosis.priority.detour',{action,alternative:f.alternative??''}):
    f.kind==='inactive_test'&&f.verifyFirst?t('cli.diagnosis.priority.verifyEntry',{action}):
    t(`cli.diagnosis.priority.${f.kind}`,{action});
  const expected=f.expectedChange&&(f.kind==='detour'||f.kind==='active_task'||f.kind==='inactive_test'?
    t(`cli.diagnosis.priority.expected.${f.kind}`):f.expectedChange);
  return [reason,f.summary,...population(f),expected,
    ...location,
    t('cli.diagnosis.priority.step',{step:[f.step,f.recovery].flatMap(id=>id?[id.slice(0,12)]:[]).join(' → ')}),
    f.counterexample&&t('cli.diagnosis.counterexample',{id:f.counterexample.slice(0,12)}),
    f.verifyFirst&&f.kind!=='inactive_test'&&t('cli.diagnosis.priority.verify'),verification(f)];
}

function population({affected:count,comparable:total,inconclusive}:Pick<Issue,'affected'|'comparable'|'inconclusive'>){
  return [!total&&count?t('cli.diagnosis.observed',{count}):!total?t('cli.diagnosis.issue.noBase'):total===1&&count===1?t('cli.diagnosis.issue.affected.only',{count}):
      t(`cli.diagnosis.issue.affected.${plural(total)}`,{count,total}),
    inconclusive?t(`cli.diagnosis.issue.inconclusive.${plural(inconclusive)}`,{count:inconclusive}):''];
}

function impact(i:Issue,alreadyShown:boolean){
  const {recovered,unresolved,retries}=i;
  return [...alreadyShown?[]:population(i),
    recovered&&unresolved?t('cli.diagnosis.recovery',{recovered,unresolved}):
      recovered?t(`cli.diagnosis.issue.recovered.${plural(recovered)}`,{count:recovered}):
      unresolved?t(`cli.diagnosis.issue.unresolved.${plural(unresolved)}`,{count:unresolved}):'',
    retries?t(`cli.diagnosis.issue.retry.${plural(retries)}`,{count:retries}):'',
    i.durationMs!==undefined?t('cli.diagnosis.issue.duration',{duration:i.durationMs}):'',
    i.tokens!==undefined?t('cli.diagnosis.issue.tokens',{tokens:i.tokens}):''];
}

function evidence(d:Detail,history:DiagnosisResult['history']){
  const task=history.tasks.find(r=>r.execution===d.execution);
  const ids=new Set([...d.evidence,...d.followup??[],...d.recovery,...d.responsible,...d.counterevidence]);
  return [t('cli.diagnosis.example',{id:d.id}),t('cli.diagnosis.evidence.goal'),d.expectation,
    ...task?.requirements?.map(r=>[t(`cli.diagnosis.review.${r.mode}`),r.action,t(`cli.diagnosis.review.${r.status}`)].join(' · '))??[],
    t('cli.diagnosis.evidence.observed'),d.observation,[d.ended,evidenceLabel(d.outcome)].filter(Boolean).join(' · '),
    ...d.steps.filter(s=>ids.has(s.id)).flatMap(s=>[
      [t('cli.diagnosis.evidence.step',{action:s.command??s.action}),label(s.result),s.verdict&&label(s.verdict),
        s.started,s.ended,s.locations.join(', '),s.id].filter(Boolean).join(' · '),
      ...s.calls?.map(c=>['  '+(c.command??c.action),label(c.result),c.exit===undefined?'':t('cli.diagnosis.evidence.exit',{exit:c.exit}),
        c.transport,c.locations.join(', '),c.id].filter(Boolean).join(' · '))??[]]),
    d.reporting&&t('cli.diagnosis.priority.claim',{claim:d.reporting.claim}),
    d.reporting&&t(d.leads?.some(l=>l.relation==='coverage')?'cli.diagnosis.guard':'cli.diagnosis.priority.checkReporting'),
    d.interpretation&&t('cli.diagnosis.interpretation'),d.interpretation,
    ...d.opportunity?[t('cli.diagnosis.experiment',{change:d.opportunity.change}),
      d.opportunity.source+':'+d.opportunity.line+' · '+d.opportunity.quote+' · '+d.opportunity.version,
      t('cli.diagnosis.preserve',{behavior:d.opportunity.protect})]:[],
    d.severity&&[t('cli.diagnosis.review.declaredImpact'),t(`cli.diagnosis.${d.severity}`)].join(' · '),
    (d.confidence==='low'||d.confidence==='medium'||d.confidence==='high')&&[t('cli.diagnosis.review.confidence'),t(`cli.diagnosis.${d.confidence}`)].join(' · '),
    ...d.reviewCandidates?.length?[t('cli.diagnosis.review.candidate'),...d.reviewCandidates]:[],
    d.reason&&t('cli.diagnosis.evidence.reason'),d.reason,d.mechanism&&t('cli.diagnosis.evidence.mechanism'),d.mechanism,
    ...d.responsibilities?.map(a=>[layer(a.layer),...a.component?[t('cli.diagnosis.review.verifiedComponent'),a.component]:[],a.mechanism,a.reason,a.anchor,...a.steps].join(' · '))??[],
    ...d.counterevidence.length?[t('cli.diagnosis.evidence.counterevidence'),...d.counterevidence]:[],
    ...d.leads?.map(l=>[l.source+(l.line?':'+l.line:''),l.basis,l.version].join(' · '))??[],
    d.suggestion&&t('cli.diagnosis.suggestion'),d.suggestion,
    t('cli.diagnosis.evidence.test'),d.test,d.expectedChange&&t('cli.diagnosis.review.expectedChange'),d.expectedChange,
    ...d.reviewGaps?.length?[t('cli.diagnosis.review.openQuestions'),...d.reviewGaps]:[],
    t('cli.diagnosis.evidence.source',{source:d.source,version:d.version})];
}

export function renderDiagnosis(value:DiagnosisResult,json:boolean,project:string,sub='',references?:string[]){
  const {history,draft,details,diagnosisId,checkId,additionalCritical}=value;
  const summary=headline(value);
  const actions=diagnosisActions(value,project);
  function location(source:string){
    if(!isAbsolute(source))return source;
    const path=relative(project,source);
    return path.startsWith('..')||isAbsolute(path)?source:path||'.';
  }
  const issues=value.issues.map(i=>({...i,next:issueCommands(value,i,project),
    location:i.location&&{...i.location,source:location(i.location.source)}}));
  const focus=value.priority?.focus;
  const snapshot=!details&&!draft&&references?.[0]&&/^D[a-f0-9]{10}$/.test(references[0])?
    projectCommand(project,'report',references[0],'--html'):undefined;
  if(json){
    const next=[...issues.flatMap(i=>i.next),...actions.map(a=>a.command)];
    if(focus)next.unshift(actions[0].command);
    if(snapshot)next.push(snapshot);
    return {outputVersion:1,references,status:'completed',summary,data:{...value,issues},next:[...new Set(next)]};
  }

  // Keep every continuation in JSON. In the terminal, choose one relevant action.
  const first=value.issues[0];
  function nextAction(){
    if(draft&&draft.missing.includes('SOURCE_UNAVAILABLE'))return;
    const pending=!details&&first?.category==='review'&&value.priority?.status==='insufficient';
    if(focus||value.cursor&&!pending||draft||value.check&&first?.category==='signal')return actions[0];
    if(!first)return history.status==='unavailable'?actions[0]:undefined;
    const operation=first.repairable?'improvement_start':details?'diagnosis_draft':'diagnosis_show';
    const index=first.next.indexOf(operation);
    if(index<0)return actions.find(a=>a.kind==='recheck');
    return {label:t(operation==='improvement_start'?'cli.diagnosis.action.fix':
      operation==='diagnosis_draft'?'cli.diagnosis.action.draft':'cli.diagnosis.action.show'),
      command:issues[0].next[index]};
  }
  const selection=actions.find(a=>a.kind==='select');
  const next=nextAction();
  if(next&&references){
    const index=focus?value.issues.findIndex(i=>i.id===focus.issueId):0;
    if(index>=0&&first&&references[index+1]){
      next.command=next.command.replace(diagnosisId+':'+(focus?.issueId??first.id),references[index+1]);
      if(!focus&&first.findingId)next.command=next.command.replace(checkId+':'+first.findingId,references[1]);
    }
    if(!next.command.includes(diagnosisId+':'))next.command=next.command.replace(diagnosisId,references[0]);
  }
  const gaps=new Set([...value.gaps,...issues.flatMap(i=>i.gaps),...details?.flatMap(d=>d.gaps)??[]]);
  for(const e of history.excluded)gaps.delete(e.reason);
  const exclusions=history.excluded.filter(e=>!selection||e.reason!=='DISCOVERY_LIMIT');
  if(value.analysis.status==='partial')gaps.delete('MODEL_INCOMPLETE');
  const overview=!details&&!draft;
  const lines=[...overview&&value.behavior?.followUp?behavior(value):[],...priority(value),
    summary,(sub==='show'||sub==='issues')&&t('cli.diagnosis.summary.saved'),
    value.partial&&value.total>0&&t('cli.diagnosis.partial'),
    ...overview&&history.status==='not_requested'?environment(value):[],
    ...overview&&!value.behavior?.followUp?behavior(value):[],...context(value),
    additionalCritical?t(`cli.diagnosis.critical.${plural(additionalCritical)}`,{count:additionalCritical}):'',
    ...issues.flatMap((i,issueIndex)=>{
      if(value.check&&!details&&i.category==='signal'&&i.id!==focus?.issueId)return [];
      const src=i.location?.source;
      const rule=i.rule&&label(i.rule,'rule');
      const title=rule&&rule!==i.rule?rule:undefined;
      const where=src&&[src,i.location?.line].filter(Boolean).join(':');
      const badge=i.category==='signal'?t('cli.diagnosis.signal'):i.category==='review'?
        t('cli.diagnosis.pendingReview'):t(`cli.diagnosis.${i.severity}`);
      return [[references?.[issueIndex+1],where,'['+badge+'] '+(i.verificationAction?
        t('cli.diagnosis.verification',{action:i.verificationAction}):title??(i.title==='Check the reported scope of verification.'?t('cli.diagnosis.priority.scope'):i.title))].filter(Boolean).join('  '),
        i.fact?findingText(i.fact,i.rule):title&&t('cli.diagnosis.ruleEvidence',{message:i.title}),
        details&&i.fact&&!i.fact.target&&t('cli.diagnosis.ruleEvidence',{message:i.title}),
        ...i.diagnoses.length?[...impact(value.issues[issueIndex],focus?.issueId===i.id&&focus.affected===i.affected),...i.flaws.map(f=>[diagnosisId+':'+f.id,f.mechanism,f.tasks,f.layers.map(layer).join(', ')].join(' · ')),
          ...details?i.counterexamples.slice(0,3).map(id=>t('cli.diagnosis.counterexample',{id})):[]]:
          [details&&i.basis,details&&i.findingId&&t('cli.diagnosis.summary.finding',{ref:checkId+':'+i.findingId})],
        !references?.[issueIndex+1]&&(details||issues.length>1)&&t('cli.diagnosis.summary.ref',{ref:diagnosisId+':'+i.id})];
    }),
    ...draft?[t('cli.diagnosis.draft.goal'),draft.prompt,t('cli.diagnosis.draft.criteria'),...draft.criteria,
      draft.missing.length?t('cli.diagnosis.draft.need'):'',...draft.missing.map(evidenceLabel)]:details?.flatMap(d=>evidence(d,history))??[],
    ...gaps.size||history.excluded.length?[t('cli.diagnosis.gaps'),
      ...exclusions.map(e=>evidenceLabel(e.reason)+(e.reason.endsWith('_LIMIT')?'':'  × '+e.count)),...[...gaps].map(evidenceLabel)]:[],
    ...details&&value.issues[0]?.findingId?[t('cli.diagnosis.scope.version')]:[],
    ...sub==='issues'?[t('cli.diagnosis.summary.id',{id:references?.[0]??diagnosisId}),t('cli.diagnosis.summary.check',{check:checkId})]:
      !details&&issues.length<2&&(!first||first.repairable)?[t('cli.diagnosis.summary.id',{id:references?.[0]??diagnosisId})]:[]];
  const coverage=value.coverage.filter(c=>c.staticRules.length||c.historySteps||c.attributed);
  if(coverage.length&&!details){
    if(sub==='issues')lines.push(t('cli.diagnosis.coverage',{version:value.taxonomy}),t('cli.diagnosis.coverage.note'),
      ...coverage.map(c=>[layer(c.layer),c.staticRules.join(', '),c.historySteps||c.attributed?
        t('cli.diagnosis.counts',{steps:c.historySteps,attributed:c.attributed}):''].filter(Boolean).join(' · ')));
    else lines.push(t('cli.diagnosis.covered',{layers:coverage.map(c=>layer(c.layer)).join(' · ')}));
  }
  if(overview&&history.status!=='not_requested')lines.push(...environment(value));
  if(snapshot)lines.push(t('cli.diagnosis.snapshot',{command:snapshot}));
  if(selection)lines.push(selection.command);
  if(next&&next!==selection)lines.push(next.label,next.command);
  return lines.filter(Boolean).join('\n');
}
