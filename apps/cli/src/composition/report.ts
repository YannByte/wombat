import { t } from '@wombat/protocol/locale';
import type { ImprovementService } from '@wombat/improvement';
import {
  CoreError, type OperationInput, type ChangeResult, type EvaluationRun, type EvaluationTrial, type ReportResult,
} from '@wombat/protocol';
import {type ReportFiles} from './storage.js';

import { outcomes, skillStats, type EvaluationEvidence } from '@wombat/evaluation';
import {canOfferApplication,type WorkspaceService} from '@wombat/workspace';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

type Request=Extract<OperationInput,{action:'report_render'}>;
import type { ReportRendererPort, ReviewReportModel } from '@wombat/protocol';
export type { ReportRendererPort, ReviewReportModel } from '@wombat/protocol';
type Card=ReviewReportModel['cards'][number];
type Side=NonNullable<Card['sides']>[number];
const invalid=()=>new CoreError('INVALID_ARGUMENT','Select one record from this project.');
const redact=(s:string)=>s.replace(/((?:token|authorization|password|api[_-]?key)\s*["']?\s*[:=]\s*)[^\n,]+/ig,'$1[redacted]')
  .replace(/(?:sk-|gh[pousr]_)[\w-]{10,}/g,'[redacted]');
const pretty=(value:unknown)=>JSON.stringify(value,null,2)??'';

function trialSide(evaluation:Pick<EvaluationEvidence,'reviewText'>,t:EvaluationTrial,label:string,criterionId?:string):Side {
  const checks=t.criteria.filter(c=>!criterionId||c.criterionId===criterionId);
  const paths=new Set(checks.flatMap(c=>c.artifactPath?[c.artifactPath]:[]));
  const lines=checks.map(c=>c.criterionId+' · '+c.status);
  for (const name of paths) {
    const text=evaluation.reviewText(t.trialId,t.artifacts,name);
    if (text) lines.push(name+'\n'+text);
  }
  return {label,body:lines.join('\n\n'),quotes:checks.flatMap(c=>c.quote?[c.quote]:[])};
}

function application(c:ChangeResult,verification?:EvaluationRun['candidate']) {
  if (!canOfferApplication(c,verification)) return;
  const args=['wombat','apply',c.changeId,'--revision',c.revision,'--activation-version',String(c.activationVersion)];
  if (verification) args.push('--evaluation',verification.evaluationId,'--run',verification.runId,'--assessment',verification.assessmentId);
  if (args.every(token=>/^[a-zA-Z0-9_.-]+$/.test(token))) return args.join(' ');
}

export function report(io:ReportFiles,request:Request,
    workspaceService:Pick<WorkspaceService,'assets'|'archivedRevision'|'candidateForEvaluation'|'reviewChange'>,
    evaluation:Pick<EvaluationEvidence,'reviewText'|'reviewSuite'|'openSuite'|'readPlan'|'readRun'|'skillRecord'>,
    improvement:Pick<ImprovementService,'openExploration'|'requireQualifiedChange'>, render?:ReportRendererPort):ReportResult {
  const {archivedRevision,candidateForEvaluation,reviewChange:change}=workspaceService;
  const {reviewSuite,openSuite,readPlan,readRun,skillRecord}=evaluation;
  const {openExploration,requireQualifiedChange}=improvement;
  function verifiedApplication(c:ChangeResult,reference:NonNullable<EvaluationRun['candidate']>) {
    try {
      requireQualifiedChange(reference,c);
      return application(c,reference);
    } catch (error) {
      if (!(error instanceof CoreError)) throw error;
      return undefined;
    }
  }
  const {action,...ref}=request;
  if ([ref.evaluationId,ref.changeId,ref.suiteRunId,ref.skillEvaluationId,ref.baseline].filter(Boolean).length!==1) throw invalid();
  if (ref.revision&&!ref.changeId||ref.runId&&!ref.evaluationId) throw invalid();
  const {project,root}=io.open(request.project);
  const reportId=randomUUID(),createdAt=new Date().toISOString();
  const output:ReportResult={...ref,project,kind:'report',reportId,createdAt};
  const model:ReviewReportModel={title:'Wombat',createdAt,scope:'',cards:[],passed:0,total:0,truncated:false};
  const count=(ok:boolean)=>{model.total++; if(ok) model.passed++;};
  const add=(card:Card)=>{
    model.cards.push(card);
  };
  if (ref.evaluationId) {
    const result=readRun(ref.evaluationId,ref.runId);
    const {plan,run}=result;
    output.runId=run?.runId;
    const {passed,conclusive}=outcomes(result);
    model.passed=passed;
    model.total=conclusive;
    if (plan.project!==project) throw invalid();
    if(ref.revision || ref.changeId) throw invalid();
    if (ref.runId && !run) throw invalid();
    model.subject='task';
    model.title=plan.target;
    model.scope=[plan.agent,plan.model,plan.effectiveScope??'workspace',...plan.userFiles?.map(f=>f.path)??[]].join(' · ');
    model.usage=run?.usage;
    const trials=run?.trials.filter(t=>!run.trials.some(other=>other.previousTrialId===t.trialId))??[];
    if (plan.baseline) {
      const base=readRun(plan.baseline.evaluationId,plan.baseline.runId);
      if (base.plan.project!==project) throw invalid();
      const t=base.run?.trials.find(t=>t.trialId===plan.baseline?.trialId);
      if(t) trials.unshift(t);
    }
    for(const criterion of plan.criteria) {
      const rows=trials.map(t=>({side:t.specId,criterion:t.criteria.find(r=>r.criterionId===criterion.id),artifacts:t.artifacts}));
      const status=run?.comparisons.find(c=>c.criterionId===criterion.id)?.outcome??rows.at(-1)?.criterion?.status??plan.capabilityGap??'unconfirmed';
      add({title:criterion.purpose+' · '+criterion.id,status,
        sides:trials.map(t=>trialSide(evaluation,t,t.specId,criterion.id)),evidence:pretty({criterion,rows})});
    }
    if (run?.blind) add({title:t('report.blind'),blindReview:true,status:run.blind.gap??'reviewed',evidence:pretty(run.blind.results.map(({favored,...rest})=>rest)),blind:pretty(run.blind.results)});
    if (plan.changeId) {
      const c=change(project,plan.changeId,plan.revision);
      if (c.project!==project) throw invalid();
      add({title:c.path,status:c.status,diff:c.diff,evidence:pretty(run?.candidate),
        applyCommand:run?.candidate && plan.activationVersion===c.activationVersion?verifiedApplication(c,run.candidate):undefined});
    }
  } else if (ref.suiteRunId) {
    const s=openSuite(project,ref.suiteRunId).result;
    model.mode=s.mode;
    model.title=s.models.join(' → ');
    model.scope=[s.agent,s.effectiveScope,...s.userFiles.map(f=>f.path)].join(' · ');
    model.usage=s.usage;
    const review=reviewSuite(s,{candidate:candidateForEvaluation,assets:workspaceService.assets});
    Object.assign(model,review.counts);
    if (s.summary && s.rows.some(row=>row.repetitions>1)) {
      for (const item of s.summary.cases) {
        const row=s.rows.find(row=>row.caseId===item.caseId)!;
        add({title:row.title,status:item.outcome,body:item.valid+'/'+item.planned+' · '+item.metric+
          (item.delta===undefined?'':' · '+item.baseline+' → '+item.candidate),evidence:pretty(item)});
      }
    }
    for (const {row,sides:trials,status,comparisons} of review.rows) {
      const sides=trials.map(({trial,label})=>trialSide(evaluation,trial,label));
      const single=s.mode==='regression'&&!s.changeId;
      const stats=single?row.stats?.filter(group=>group.side==='baseline'):row.stats;
      add({title:row.title+(row.repetitions>1?' · '+row.repetition+'/'+row.repetitions:''),status,sides,stats,body:comparisons.map(c=>c.criterionId+' · '+c.outcome).join('\n'),evidence:pretty(row)});
    }
    if (s.mode==='harness_pruning' && s.changeId && s.revision) {
      const c=change(project,s.changeId,s.revision);
      const verification=review.references.at(-1);
      const eligible=review.eligible && review.references.every(ref=>verifiedApplication(c,ref)!==undefined);
      if (c.project!==project) throw invalid();
      add({title:c.path,status:c.status,diff:c.diff,evidence:pretty({revision:c.revision,verification}),
        applyCommand:eligible?application(c,verification):undefined});
    }
  } else if (ref.skillEvaluationId) {
    const r=skillRecord(ref.skillEvaluationId);
    if ((r.project??archivedRevision(r.changeId,r.revision).project)!==project) throw invalid();
    model.title='Skill · '+r.target;
    model.scope=[r.agent,r.model,'workspace'].filter(Boolean).join(' · ');
    model.stats=r.stats??skillStats(r.cases);
    for(const c of r.cases) {
      if (c.candidate.outcome!=='unconfirmed') count(['correct_trigger','explicit_load','correct_non_trigger'].includes(c.candidate.outcome));
      add({title:c.id,status:c.candidate.outcome,body:c.baseline.outcome+' → '+c.candidate.outcome,evidence:pretty({id:c.id,promptSha256:c.promptSha256,
        split:c.split,baseline:c.baseline.evidence,candidate:c.candidate.evidence})});
    }
  } else if (ref.baseline) {
    if (readPlan(ref.baseline.evaluationId).project!==project) throw invalid();
    const e=openExploration(ref.baseline).report;
    model.subject='exploration';
    model.title=e.status;
    if (e.selection) add({title:t('report.delivery'),status:e.selection.selected?'selected':'unconfirmed',
      body:e.selection.reason,evidence:pretty(e.selection)});
    const plan=readPlan(ref.baseline.evaluationId);
    model.scope=[plan.agent,plan.model,plan.effectiveScope??'workspace',...plan.userFiles?.map(f=>f.path)??[]].join(' · ');
    for (const [i,round] of e.batches.entries()) for(const option of round.attempts) {
      if (!('revision' in option)) continue;
      const c=change(project,option.changeId,option.revision);
      if(c.project!==project) throw invalid();
      const selected=!!option.probe && e.selection?.selected?.trialId===option.probe.trialId;
      const excluded=e.selection?.excluded?.find(row=>row.trial.trialId===option.probe?.trialId);
      add({revision:option.revision,parents:option.parents.map(p=>p.revision),round:i+1,title:(i+1)+' → '+option.role,status:selected?'selected':excluded?.reason??option.reason,diff:c.diff,
        body:option.parents.map(p=>p.revision.slice(0,8)).join(' + ')+' → '+option.revision.slice(0,8),
        evidence:pretty({metadata:option.metadata,parents:option.parents,probe:option.probe,verification:option.verification,selection:e.selection,gaps:round.gaps})});
    }
  } else if (ref.changeId) {
    const c=change(project,ref.changeId,ref.revision);
    if (c.project!==project) throw invalid();
    add({title:c.path,status:c.status,diff:c.diff,evidence:pretty({revision:c.revision,verification:c.verification}),applyCommand:application(c,c.verification)});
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
  const reportPath=io.saveReport(project,reportId,html);
  return {...output,reportPath};
}
