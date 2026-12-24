import {CoreError,type SuiteResult,type SuiteRow,type EvaluationResult} from './contracts.js';
import {fingerprint} from '@wombat/runtime';

function counts(planned:number,executed:number,passed:number,failed:number) {
  const conclusive=passed+failed;
  return {planned,executed,passed,failed,conclusive,unconfirmed:executed-conclusive,
    passRate:conclusive && executed===planned?passed/conclusive:null,complete:planned>0 && conclusive===planned};
}

function criteriaCounts(planned:number,criteria:SuiteRow['criteria']) {
  const required=criteria?.filter(c=>c.mandatory!==false)??[];
  return counts(planned,required.length,required.filter(c=>c.status==='pass').length,
    required.filter(c=>c.status==='fail').length);
}

function rowCounts(row:SuiteRow) {
  const {plannedChecks:planned,status}=row;
  if (status!=='completed') return counts(planned,0,0,0);
  if (!row.stats) return criteriaCounts(planned,row.criteria);
  let passed=0,failed=0;
  for (const group of row.stats) if (group.side==='candidate') {
    passed+=group.hits+group.explicitLoads+group.correctNegatives;
    failed+=group.misses+group.falseTriggers;
  }
  return counts(planned,planned,passed,failed);
}

// A failed execution is useful for troubleshooting, but supplies no failing verdict.
export function rowOutcome(row:SuiteRow) {
  if (row.status!=='completed'||row.pair?.incomparable) return 'unconfirmed';
  const stats=rowCounts(row);
  const comparisons=row.comparisons?.filter(c=>c.mandatory!==false)??[];
  if (stats.failed||row.pair?.failure||row.pair?.regression||
      comparisons.some(c=>c.outcome==='regressed'||c.outcome==='criterion_failed')) return 'fail';
  if (!stats.complete||row.pair?.gap||
      comparisons.some(c=>c.outcome==='unconfirmed')) return 'unconfirmed';
  return 'pass';
}

const blocked=(reason?:string)=>['ENVIRONMENT_UNAVAILABLE','ISOLATION_UNCONFIRMED','ISOLATED_EXECUTION_UNAVAILABLE'].includes(reason??'');

// Derive the same outcome for archived runs whose scheduler marked failed rows completed.
export function executionStatus(result:SuiteResult|EvaluationResult) {
  if (result.kind==='suite') {
    if (result.reason==='EVALUATION_TIMEOUT') return result.rows.some(row=>row.status==='completed')?'partial':'failed';
    if (result.status==='planned'||result.status==='running'||result.status==='interrupted') return result.status;
    const incomplete=result.rows.filter(row=>row.status!=='completed');
    if (incomplete.length && incomplete.length<result.rows.length) return 'partial';
    if (incomplete.length && incomplete.every(row=>blocked(row.reason??result.reason))) return 'blocked';
    if (incomplete.length || !result.rows.length) return 'failed';
    return result.status;
  }
  const {plan,run}=result;
  if (plan.status==='blocked') return 'blocked';
  if (!run) return 'planned';
  if (run.status==='failed' && run.trials.some(t=>t.status==='completed')) return 'partial';
  if (run.status==='failed' && blocked(run.reason)) return 'blocked';
  return run.status;
}

export function outcomes(result:SuiteResult|EvaluationResult) {
  const execution=executionStatus(result);
  const verdict=(failed:boolean,complete:boolean)=>execution!=='completed'?'inconclusive':
    failed?'failed':complete?'passed':'inconclusive';
  if (result.kind==='suite') {
    let planned=0,executed=0,passed=0,failed=0;
    for (const row of result.rows) {
      const stats=rowCounts(row);
      planned+=stats.planned;
      executed+=stats.executed;
      passed+=stats.passed;
      failed+=stats.failed;
    }
    const unit=result.rows.every(r=>r.caseType==='task')?'criterion':
      result.rows.every(r=>r.caseType==='skill_trigger')?'probe':'criterion_or_probe';
    const stats=counts(planned,executed,passed,failed);
    const rows=result.rows.map(rowOutcome);
    // Count each affected round once, including Skill trigger comparisons without criteria.
    const criticalRegressions=result.rows.filter(row=>row.status==='completed'&&!row.pair?.incomparable&&(row.pair?.regression||
      row.comparisons?.some(c=>c.mandatory!==false&&c.outcome==='regressed'))).length;
    return {unit,execution,...stats,criticalRegressions,verdict:verdict(rows.includes('fail'),stats.complete && !rows.includes('unconfirmed'))};
  }
  const {plan,run}=result;
  const side=plan.mode==='baseline'?'baseline':'candidate';
  const trial=run?.trials.findLast(t=>t.specId===side);
  const required=plan.criteria.filter(c=>c.mandatory!==false);
  const criteria=trial?.status==='completed'?trial.criteria.filter(c=>required.some(rule=>rule.id===c.criterionId)):undefined;
  const stats=criteriaCounts(required.length,criteria);
  const comparisons=run?.comparisons.filter(c=>c.mandatory!==false)??[];
  const failed=stats.failed>0 || comparisons.some(c=>c.outcome==='regressed'||c.outcome==='criterion_failed');
  const complete=stats.complete && !comparisons.some(c=>c.outcome==='unconfirmed') && !run?.blind?.gap;
  const criticalRegressions=run?comparisons.filter(c=>c.outcome==='regressed').length:undefined;
  return {unit:'criterion',side,execution,...stats,criticalRegressions,passRate:execution==='completed'?stats.passRate:null,verdict:verdict(failed,complete)};
}

export function suiteRows(suite:SuiteResult,failedOnly:boolean) {
  return suite.rows.flatMap(row=>{
    const outcome=rowOutcome(row);
    const failed=row.status==='failed'||row.reason==='EVALUATION_TIMEOUT'||outcome==='fail';
    return failedOnly&&!failed?[]:[{caseId:row.caseId,title:row.title,revision:row.revision,repetition:row.repetition,
      status:row.status,outcome,failed,reason:row.reason??row.pair?.gap,environmentError:row.environmentError,trials:row.trials,criteria:row.criteria,usage:row.usage}];
  });
}

function conditions(s:SuiteResult) {
  return fingerprint({project:s.project,assembly:s.assemblySha256,trialTimeoutMs:s.trialTimeoutMs??30000,agent:s.agent,models:s.models,mode:s.mode,
    effort:s.effort,speed:s.speed,reviewer:[s.reviewerAgent,s.reviewerModel,s.reviewerEffort,s.reviewerSpeed],
    scope:s.effectiveScope,files:s.userFiles,revision:s.revision,
    rows:s.rows.map(({caseId,revision,target,repetition,purpose,threshold,scopeSha256})=>
      ({caseId,revision,target,repetition,purpose,threshold,scopeSha256}))});
}

export function suiteDiff(left:SuiteResult,right:SuiteResult) {
  const incomplete=(s:SuiteResult)=>s.status!=='completed'||!s.rows.length||s.rows.some(row=>
    row.pair?.gap||row.pair?.incomparable||!rowCounts(row).complete||rowOutcome(row)==='unconfirmed');
  if (incomplete(left)||incomplete(right)||conditions(left)!==conditions(right))
    throw new CoreError('INCOMPARABLE_RUNS','Incompatible runs.');
  return left.rows.map((row,index)=>({caseId:row.caseId,repetition:row.repetition,
    before:rowOutcome(row),after:rowOutcome(right.rows[index])}));
}
