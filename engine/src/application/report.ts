import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {CoreError, type AgentRequest,type ReportResult,type EvaluationRun,type SkillEvaluation,type SuiteResult,type EvaluationTrial,type ChangeResult} from '@wombat/protocol';
import {atomicWrite,wombatWorkspace} from '../infra/workspace-files.js';
import {openExploration,openSuite,readEvaluation,requireVerifiedChange,artifactsIntact,reviewText,skillRecord,skillStats} from '../domains/evaluation/index.js';
import {currentSkillComparison} from './suites.js';
import {archivedRevision,candidateForEvaluation,changeAction} from '../domains/change/index.js';

type Request=Extract<AgentRequest['params'],{action:'report_render'}>;
type Side={label:string;body:string;quotes?:string[]};
type Card={blindReview?:boolean;sides?:Side[];stats?:SkillEvaluation['stats'];revision?:string;parents?:string[];round?:number;title:string;status:string;body?:string;evidence:string;diff?:string;approval?:string;blind?:string};
export type ReviewReportModel={subject?:'task'|'exploration';gateId?:string;mode?:SuiteResult['mode'];title:string;createdAt:string;scope:string;usage?:EvaluationRun['usage'];cards:Card[];stats?:SkillEvaluation['stats'];
  passed:number;total:number;truncated:boolean};
export type ReportRendererPort=(model:ReviewReportModel)=>string;
const invalid=()=>new CoreError('INVALID_ARGUMENT','Select one record from this project.');
const redact=(s:string)=>s.replace(/((?:token|authorization|password|api[_-]?key)\s*["']?\s*[:=]\s*)[^\n,]+/ig,'$1[redacted]')
  .replace(/(?:sk-|gh[pousr]_)[\w-]{10,}/g,'[redacted]');
const pretty=(value:unknown)=>JSON.stringify(value,null,2)??'';
function change(id:string,revision?:string) {
  return changeAction({action:'change_review',changeId:id,revision},()=>{throw invalid();},()=>{throw invalid();});
}
function trialSide(t:EvaluationTrial,label:string,criterionId?:string):Side {
  const checks=t.criteria.filter(c=>!criterionId||c.criterionId===criterionId);
  const paths=new Set(checks.flatMap(c=>c.artifactPath?[c.artifactPath]:[]));
  const lines=checks.map(c=>c.criterionId+' · '+c.status);
  for (const name of paths) {
    const text=reviewText(t.trialId,t.artifacts,name);
    if (text) lines.push(name+'\n'+text);
  }
  return {label,body:lines.join('\n\n'),quotes:checks.flatMap(c=>c.quote?[c.quote]:[])};
}

function skillCounts(stats:NonNullable<SkillEvaluation['stats']>) {
  let passed=0,failed=0,unknown=0;
  for (const row of stats) if (row.side==='candidate') {
    passed+=row.hits+row.explicitLoads+row.correctNegatives;
    failed+=row.misses+row.falseTriggers;
    unknown+=row.unconfirmed;
  }
  return {passed,failed,unknown,total:passed+failed+unknown};
}

function application(c:ChangeResult,verification?:EvaluationRun['candidate']) {
  if (c.status!=='proposed' || c.activeRevision!==c.revision || c.origin==='exploration'&&!verification) return;
  return pretty({method:'harness',params:{action:'change_apply',changeId:c.changeId,revision:c.revision,activationVersion:c.activationVersion,verification}});
}

function verifiedApplication(c:ChangeResult,reference:NonNullable<EvaluationRun['candidate']>) {
  try {
    requireVerifiedChange(reference,c);
    return application(c,reference);
  } catch (error) {
    if (!(error instanceof CoreError)) throw error;
    return undefined;
  }
}

export function report(request:Request,render?:ReportRendererPort,gate?:string):ReportResult {
  const {action,...ref}=request;
  if ([ref.evaluationId,ref.changeId,ref.suiteRunId,ref.skillEvaluationId,ref.baseline].filter(Boolean).length!==1) throw invalid();
  if (ref.revision&&!ref.changeId||ref.runId&&!ref.evaluationId) throw invalid();
  const {project,root}=wombatWorkspace(request.project);
  const reportId=randomUUID(),createdAt=new Date().toISOString();
  const output:ReportResult={...ref,project,kind:'report',reportId,createdAt};
  const model:ReviewReportModel={title:'Wombat',createdAt,scope:'',cards:[],passed:0,total:0,truncated:false};
  const count=(ok:boolean)=>{model.total++; if(ok) model.passed++;};
  model.gateId=gate;
  const add=(card:Card)=>{
    if (gate) delete card.approval;
    model.cards.push(card);
  };
  if (ref.evaluationId) {
    const {plan,runs}=readEvaluation(ref.evaluationId);
    if (plan.project!==project) throw invalid();
    if(ref.revision || ref.changeId) throw invalid();
    const run=ref.runId?runs.find(r=>r.runId===ref.runId):runs.at(-1);
    if (ref.runId && !run) throw invalid();
    model.subject='task';
    model.title=plan.target;
    model.scope=[plan.host,plan.model,plan.effectiveScope??'workspace',...plan.userFiles?.map(f=>f.path)??[]].join(' · ');
    model.usage=run?.usage;
    const trials=run?.trials.filter(t=>!run.trials.some(other=>other.previousTrialId===t.trialId))??[];
    if (plan.baseline) {
      const base=readEvaluation(plan.baseline.evaluationId);
      if (base.plan.project!==project) throw invalid();
      const t=base.runs.find(r=>r.runId===plan.baseline?.runId)?.trials.find(t=>t.trialId===plan.baseline?.trialId);
      if(t) trials.unshift(t);
    }
    for(const criterion of plan.criteria) {
      const rows=trials.map(t=>({side:t.specId,criterion:t.criteria.find(r=>r.criterionId===criterion.id),artifacts:t.artifacts}));
      const status=run?.comparisons.find(c=>c.criterionId===criterion.id)?.outcome??rows.at(-1)?.criterion?.status??plan.capabilityGap??'unconfirmed';
      count(rows.at(-1)?.criterion?.status==='pass');
      add({title:criterion.purpose+' · '+criterion.id,status,
        sides:trials.map(t=>trialSide(t,t.specId,criterion.id)),evidence:pretty({criterion,rows})});
    }
    if (run?.blind) add({title:'Blind review',blindReview:true,status:run.blind.gap??'reviewed',evidence:pretty(run.blind.results.map(({favored,...rest})=>rest)),blind:pretty(run.blind.results)});
    if (plan.changeId) {
      const c=change(plan.changeId,plan.revision);
      if (c.project!==project) throw invalid();
      add({title:c.path,status:c.status,diff:c.diff,evidence:pretty(run?.candidate),
        approval:run?.candidate && plan.activationVersion===c.activationVersion?verifiedApplication(c,run.candidate):undefined});
    }
  } else if (ref.suiteRunId) {
    const s=openSuite(project,ref.suiteRunId).result;
    model.mode=s.mode;
    model.title=s.models.join(' → ');
    model.scope=[s.host,s.effectiveScope,...s.userFiles.map(f=>f.path)].join(' · ');
    model.usage=s.usage;
    let verified=s.status==='completed' && s.rows.length>0;
    let verification:EvaluationRun['candidate'];
    for (const row of s.rows) {
      const comparisons=row.comparisons??[];
      let status=row.reason??comparisons.find(c=>c.outcome==='regressed')?.outcome??
        comparisons.find(c=>c.outcome==='criterion_failed'||c.outcome==='unconfirmed')?.outcome??
        row.criteria?.find(c=>c.status!=='pass')?.status??row.status;
      const sides:Side[]=[];
      if (row.status==='completed') {
        if (row.stats) {
          const stats=skillCounts(row.stats);
          model.passed+=stats.passed;
          model.total+=stats.total;
          status=stats.failed?'fail':stats.unknown||!stats.total?'unconfirmed':'pass';
          if (s.mode==='harness_pruning' && status==='pass' &&
              (row.stats.some(group=>group.unconfirmed) || !currentSkillComparison(s,row,{candidate:candidateForEvaluation}))) {
            status='unconfirmed';
          }
        } else {
          for (const c of row.criteria??[]) count(c.status==='pass');
          if (status==='completed') status=!row.criteria?.length?'unconfirmed':
            comparisons.some(c=>c.outcome==='improved')?'improved':'pass';
          for (const [i,reference] of (row.trials??[]).entries()) {
            try {
              const {plan,runs}=readEvaluation(reference.evaluationId);
              const run=runs.find(r=>r.runId===reference.runId);
              const trial=run?.trials.find(t=>t.trialId===reference.trialId);
              if (plan.project!==project || plan.target!==row.target || plan.host!==s.host ||
                  run?.status!=='completed'||trial?.status!=='completed'||!artifactsIntact(trial.trialId,trial.artifacts)) throw invalid();
              sides.push(trialSide(trial,s.mode==='model_upgrade'?s.models[i]:trial.specId));
              if (s.mode==='harness_pruning' && s.changeId && s.revision && trial.specId==='candidate') {
                const current=change(s.changeId,s.revision);
                requireVerifiedChange(reference,{project,changeId:s.changeId,revision:s.revision,activationVersion:current.activationVersion});
                verification=reference;
              }
            } catch (error) {
              if (!(error instanceof CoreError)) throw error;
              verified=false;
              if (status==='improved'||status==='pass') status='unconfirmed';
            }
          }
          if (s.mode==='harness_pruning' && (sides.length!==2||!comparisons.length)) verified=false;
        }
      }
      if (row.status!=='completed'||!['pass','improved'].includes(status)) verified=false;
      const single=s.mode==='regression'&&!s.changeId;
      const stats=single?row.stats?.filter(group=>group.side==='baseline'):row.stats;
      add({title:row.title,status,sides,stats,body:comparisons.map(c=>c.criterionId+' · '+c.outcome).join('\n'),evidence:pretty(row)});
    }
    if (s.mode==='harness_pruning' && s.changeId && s.revision) {
      const c=change(s.changeId,s.revision);
      if (c.project!==project) throw invalid();
      add({title:c.path,status:c.status,diff:c.diff,evidence:pretty({revision:c.revision,verification}),
        approval:verified && (verification||s.rows.every(row=>row.caseType==='skill_trigger'))?application(c,verification):undefined});
    }
  } else if (ref.skillEvaluationId) {
    const r=skillRecord(ref.skillEvaluationId);
    if ((r.project??archivedRevision(r.changeId,r.revision).project)!==project) throw invalid();
    model.title='Skill · '+r.target;
    model.scope=[r.host,r.model,'workspace'].filter(Boolean).join(' · ');
    model.stats=r.stats??skillStats(r.cases);
    for(const c of r.cases) {
      count(['correct_trigger','explicit_load','correct_non_trigger'].includes(c.candidate.outcome));
      add({title:c.id,status:c.candidate.outcome,body:c.baseline.outcome+' → '+c.candidate.outcome,evidence:pretty({id:c.id,promptSha256:c.promptSha256,
        split:c.split,baseline:c.baseline.evidence,candidate:c.candidate.evidence})});
    }
  } else if (ref.baseline) {
    if (readEvaluation(ref.baseline.evaluationId).plan.project!==project) throw invalid();
    const e=openExploration(ref.baseline).report;
    model.subject='exploration';
    model.title=e.status;
    const {plan}=readEvaluation(ref.baseline.evaluationId);
    model.scope=[plan.host,plan.model,plan.effectiveScope??'workspace',...plan.userFiles?.map(f=>f.path)??[]].join(' · ');
    for (const [i,round] of e.rounds.entries()) for(const option of round.candidates) {
      const c=change(option.changeId,option.revision);
      if(c.project!==project) throw invalid();
      const selected=e.recommended.some(r=>r.trialId===option.verification?.trialId);
      add({revision:option.revision,parents:option.parents.map(p=>p.revision),round:i+1,title:(i+1)+' → '+option.direction,status:selected?'recommended':option.reason,diff:c.diff,
        body:option.parents.map(p=>p.revision.slice(0,8)).join(' + ')+' → '+option.revision.slice(0,8),
        evidence:pretty({parents:option.parents,verification:option.verification,gaps:round.gaps}),
        approval:selected?application(c,option.verification):undefined});
    }
  } else if (ref.changeId) {
    const c=change(ref.changeId,ref.revision);
    if (c.project!==project) throw invalid();
    add({title:c.path,status:c.status,diff:c.diff,evidence:pretty({revision:c.revision,verification:c.verification}),approval:application(c,c.verification)});
  } else throw invalid();
  if (!model.cards.length) add({title:model.title,status:'unconfirmed',evidence:pretty(ref)});
  if (!render) return {...output,gap:'RENDERER_UNAVAILABLE'};
  const priority=(c:Card)=>/regressed|fail|missed|false_trigger/.test(c.status)?0:/unconfirmed|STALE|UNAVAILABLE/.test(c.status)?1:2;
  model.cards.sort((a,b)=>priority(a)-priority(b));
  const safe=JSON.parse(JSON.stringify(model,(_key,value)=>typeof value==='string'?redact(value):value));
  let html=render(safe);
  for(let max=16384;Buffer.byteLength(html)>2*1024*1024 && max>=128;max/=2) {
    safe.truncated=true;
    for (const card of safe.cards) for (const key of ['body','diff','blind','evidence']) {
      if (card[key]?.length>max) card[key]=Array.from(card[key]).slice(0,max).join('')+'…';
    }
    for (const card of safe.cards) for (const side of card.sides??[]) {
      if (side.body.length>max) side.body=Array.from(side.body).slice(0,max).join('')+'…';
      side.quotes=side.quotes?.filter((quote:string)=>side.body.includes(quote));
    }
    html=render(safe);
  }
  if (Buffer.byteLength(html)>2*1024*1024) throw new CoreError('OUTPUT_LIMIT','Report exceeds two MiB.');
  const reportPath=path.join(root,'reports',reportId+'.html');
  atomicWrite(reportPath,html,0o600);
  return {...output,reportPath};
}
