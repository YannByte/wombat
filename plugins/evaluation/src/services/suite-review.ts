import {CoreError,type EvaluationRun,type EvaluationTrial,type SuiteResult,type SkillEvaluation} from '@wombat/protocol/contracts';
import type {EvaluationStorage} from '../storage.js';
import {artifactsIntact} from './task-files.js';
import {readEvaluation} from './records.js';
import {currentSkillComparison} from './suites.js';

function skillCounts(stats:NonNullable<SkillEvaluation['stats']>) {
  let passed=0,failed=0,unknown=0;
  for (const row of stats) if (row.side==='candidate') {
    passed+=row.hits+row.explicitLoads+row.correctNegatives;
    failed+=row.misses+row.falseTriggers;
    unknown+=row.unconfirmed;
  }
  return {passed,failed,unknown,total:passed+failed};
}

export function reviewSuite(storage:EvaluationStorage,s:SuiteResult,assets:Parameters<typeof currentSkillComparison>[3]) {
  const counts={total:0,passed:0};
  const count=(ok:boolean)=>{counts.total++; if (ok) counts.passed++;};
  let verified=s.status==='completed' && s.rows.length>0 && !s.rows.some(row=>row.purpose==='observe'||
    row.pair?.incomparable||row.pair?.gap||row.pair?.failure||row.pair?.regression);
  const references:NonNullable<EvaluationRun['candidate']>[]=[];
  const rows=[];
  for (const row of s.rows) {
    const comparisons=row.comparisons?.filter(c=>c.mandatory!==false)??[];
    const required=row.criteria?.filter(c=>c.mandatory!==false)??[];
    let status=row.reason??comparisons.find(c=>c.outcome==='regressed')?.outcome??
      comparisons.find(c=>c.outcome==='criterion_failed'||c.outcome==='unconfirmed')?.outcome??
      required.find(c=>c.status!=='pass')?.status??row.status;
    const sides:{trial:EvaluationTrial;label:string}[]=[];
    if (row.status==='completed') {
      if (row.stats) {
        const stats=skillCounts(row.stats);
        counts.passed+=stats.passed;
        counts.total+=stats.total;
        status=stats.failed?'fail':stats.unknown||!stats.total?'unconfirmed':'pass';
        if (s.mode==='harness_pruning' && status==='pass' &&
            (row.stats.some(group=>group.unconfirmed) || !currentSkillComparison(storage,s,row,assets))) {
          status='unconfirmed';
        }
      } else {
        for (const c of required) if (c.status==='pass'||c.status==='fail') count(c.status==='pass');
        if (status==='completed') status=!required.length?'unconfirmed':
          comparisons.some(c=>c.outcome==='improved')?'improved':'pass';
        for (const [i,reference] of (row.trials??[]).entries()) {
          try {
            const {plan,runs}=readEvaluation(storage,reference.evaluationId);
            const run=runs.find(r=>r.runId===reference.runId);
            const trial=run?.trials.find(t=>t.trialId===reference.trialId);
            if (plan.project!==s.project || plan.target!==row.target || plan.agent!==s.agent ||
                run?.status!=='completed'||trial?.status!=='completed'||!artifactsIntact(storage.files,trial)) throw new CoreError("CHANGE_UNVERIFIED","Incomplete suite evidence.");
            sides.push({trial,label:s.mode==='model_upgrade'?s.models[i]:trial.specId});
            if (s.mode==='harness_pruning' && s.changeId && s.revision && trial.specId==='candidate') {
              if (plan.changeId!==s.changeId || plan.revision!==s.revision) throw new CoreError('CHANGE_UNVERIFIED','Suite revision changed.');
              references.push(reference);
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
    rows.push({row,sides,status,comparisons:row.comparisons??[]});
  }
  const eligible=verified && s.mode==='harness_pruning' && (references.length>0 || s.rows.every(row=>row.caseType==='skill_trigger'));
  return {rows,counts,references,eligible};
}
