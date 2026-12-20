import {randomUUID} from 'node:crypto';
import type {Command,EvaluationPlan} from '@wombat/protocol/contracts';
import type {EvaluationStorage} from '../storage.js';
import {baselineKey,type EvaluationPorts} from './task-plan.js';
import {assessmentFor} from './assessment.js';
import {skillRecord} from './case-source.js';
import {invalid,readEvaluation} from './records.js';
import {blindOutcome,skillPair,taskPair} from './samples.js';
import {summarizeSuite} from './summary.js';
import {suiteState} from './suites.js';
import {saveSuite} from './suite-record.js';

// A derived comparison has its own identity and no execution budget or live child leases.
export function recompute(storage:EvaluationStorage,method:Pick<NonNullable<EvaluationPorts['evaluator']>,'summarize'>,
    methodSha256:string,request:Extract<Command,{action:'suite_summarize'}>) {
  const source=suiteState(storage,{action:'suite_status',project:request.project,suiteRunId:request.suiteRunId});
  if (source.status!=='completed' && source.status!=='stopped' || !source.summary || source.sourceSuiteRunId)
    throw invalid('Select a finished paired suite.');
  const seen=new Set<string>();
  const rows=source.rows.map(row=>{
    const {children,...copy}=row;
    if (row.status!=='completed') return copy;
    if (row.caseType==='skill_trigger') {
      if (row.skillEvaluationIds?.length!==source.models.length) throw invalid('Missing Skill evidence.');
      const results=row.skillEvaluationIds.map((id,index)=>{
        const result=skillRecord(storage,id);
        if (seen.has(id) || result.project!==source.project || result.target!==row.target ||
            result.agent!==source.agent || result.model!==source.models[index] || result.cases.length!==row.plannedChecks ||
            result.revision!==(source.revision??row.revision) || result.changeId!==(source.changeId??row.caseId))
          throw invalid('Unexpected Skill evidence.');
        seen.add(id);
        return result;
      });
      skillPair(source,copy,results);
      return copy;
    }
    if (row.trials?.length!==2) throw invalid('Expected two trial references per pair.');
    const conditions:string[]=[];
    let criteria:EvaluationPlan['criteria']=[];
    let preference:ReturnType<typeof blindOutcome>|undefined;
    const trials=row.trials.map((ref,index)=>{
      const {plan,runs}=readEvaluation(storage,ref.evaluationId);
      const run=runs.find(r=>r.runId===ref.runId);
      const trial=run?.trials.find(t=>t.trialId===ref.trialId);
      if (!run || !trial || seen.has(ref.trialId) || plan.parentRun?.id!==source.suiteRunId ||
          plan.project!==source.project || plan.agent!==source.agent || plan.revision!==source.revision ||
          plan.fixture?.caseId!==row.caseId || plan.fixture.revision!==row.revision || plan.interactionSha256!==source.interactionSha256 ||
          plan.model!==source.models[source.models.length===2?index:0] ||
          children?.[source.models.length===2?index:0]?.evaluationId!==ref.evaluationId ||
          trial.specId!==(source.changeId && index?'candidate':'baseline'))
        throw invalid('Unexpected trial in the archived pair.');
      seen.add(ref.trialId);
      const assessed=assessmentFor(storage,plan,run,trial,ref);
      if (assessed.scoringSha256!==plan.scoringSha256) throw invalid('Scoring conditions changed.');
      conditions.push(baselineKey({...plan,model:source.models[0]}));
      criteria=plan.criteria;
      if (plan.mode==='compare' && plan.blind) preference=blindOutcome(run.blind);
      return {...trial,criteria:assessed.criteria};
    });
    taskPair(source,copy,criteria,trials,conditions,preference);
    return copy;
  });
  const reduction=request.reduction;
  const summary=summarizeSuite(method,{rows,reduction});
  return saveSuite(storage,{...source,rows,summary,reduction,methodSha256,sourceSuiteRunId:source.suiteRunId,
    suiteRunId:randomUUID(),runState:undefined,segmentId:undefined,executionScopeSha256:undefined,
    sessions:0,maxSessions:0,estimatedSessions:0,elapsedMs:0,timeoutMs:0});
}
