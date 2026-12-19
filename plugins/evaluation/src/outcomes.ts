import {CoreError,type SuiteResult,type SuiteRow,type EvaluationResult} from '@wombat/protocol/contracts';
import {fingerprint} from '@wombat/runtime';

function counts(planned:number,executed:number,passed:number,failed:number) {
  const conclusive=passed+failed;
  return {planned,executed,passed,failed,conclusive,unconfirmed:executed-conclusive,
    passRate:conclusive?passed/conclusive:null,complete:planned>0 && conclusive===planned};
}

function criteriaCounts(planned:number,executed:boolean,criteria:SuiteRow['criteria']) {
  const required=criteria?.filter(c=>c.mandatory!==false)??[];
  return counts(planned,executed?planned:0,required.filter(c=>c.status==='pass').length,
    required.filter(c=>c.status==='fail').length);
}

function rowCounts(row:SuiteRow) {
  const {plannedChecks:planned,status}=row;
  if (status!=='completed') return counts(planned,status==='failed'?planned:0,0,0);
  if (!row.stats) return criteriaCounts(planned,true,row.criteria);
  let passed=0,failed=0;
  for (const group of row.stats) if (group.side==='candidate') {
    passed+=group.hits+group.explicitLoads+group.correctNegatives;
    failed+=group.misses+group.falseTriggers;
  }
  return counts(planned,planned,passed,failed);
}

// A failed execution is useful for troubleshooting, but supplies no failing verdict.
export function rowOutcome(row:SuiteRow) {
  if (row.status!=='completed') return 'unconfirmed';
  const stats=rowCounts(row);
  const comparisons=row.comparisons?.filter(c=>c.mandatory!==false)??[];
  if (stats.failed||row.pair?.failure||row.pair?.regression||
      comparisons.some(c=>c.outcome==='regressed'||c.outcome==='criterion_failed')) return 'fail';
  if (!stats.complete||row.pair?.gap||row.pair?.incomparable||
      comparisons.some(c=>c.outcome==='unconfirmed')) return 'unconfirmed';
  return 'pass';
}

export function outcomes(result:SuiteResult|EvaluationResult) {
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
    return {unit,...counts(planned,executed,passed,failed)};
  }
  const {plan,run}=result;
  const side=plan.mode==='baseline'?'baseline':'candidate';
  const trial=run?.trials.findLast(t=>t.specId===side);
  const required=plan.criteria.filter(c=>c.mandatory!==false);
  const criteria=trial?.criteria.filter(c=>required.some(rule=>rule.id===c.criterionId));
  return {unit:'criterion',side,...criteriaCounts(required.length,!!trial,criteria)};
}

export function suiteRows(suite:SuiteResult,failedOnly:boolean) {
  return suite.rows.flatMap(row=>{
    const outcome=rowOutcome(row);
    const failed=row.status==='failed'||outcome==='fail';
    return failedOnly&&!failed?[]:[{caseId:row.caseId,title:row.title,revision:row.revision,repetition:row.repetition,
      status:row.status,outcome,failed,reason:row.reason??row.pair?.gap,trials:row.trials,criteria:row.criteria}];
  });
}

function conditions(s:SuiteResult) {
  return fingerprint({project:s.project,assembly:s.assemblySha256,agent:s.agent,models:s.models,mode:s.mode,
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
