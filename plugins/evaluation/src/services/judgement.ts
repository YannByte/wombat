import type { EvaluationComparison, EvaluationTrial } from '../contracts.js';
import type { Criterion, TrialReference } from './records.js';

export function comparableProfiles(a:EvaluationTrial['actual'],b:EvaluationTrial['actual'],varyModel=false) {
  return !!a && !!b && a.agent===b.agent && (varyModel || a.model===b.model) &&
    a.effort===b.effort && a.serviceTier===b.serviceTier;
}

// Delivery evidence remains on each trial, even if it cannot establish a
// comparison between two loaded Skill versions.
export function skillVersionsBound(before:EvaluationTrial,after:EvaluationTrial) {
  const a=before.trace?.harness,b=after.trace?.harness;
  if (![a,b].some(h=>h?.target.split('/').at(-1)==='SKILL.md')) return true;
  if (!a||!b||a.target!==b.target||b.status!=='observed'||!b.sha256) return false;
  // Adding a project Skill has a frozen empty control. An existing Skill
  // without a matching read remains unconfirmed.
  return a.sha256===null?a.status==='absent':!!a.sha256&&a.status==='observed';
}

export function probeObservations(criteria:Criterion[],before:EvaluationTrial,after:EvaluationTrial) {
  const comparable=skillVersionsBound(before,after)&&comparableProfiles(before.actual,after.actual) && before.status==='completed' && after.status==='completed';
  return criteria.map(item=>{
    const base=before.criteria.find(c=>c.criterionId===item.id)?.status??'unconfirmed';
    const candidate=after.criteria.find(c=>c.criterionId===item.id)?.status??'unconfirmed';
    return {criterionId:item.id,before:base,after:candidate,outcome:outcomeFor(item,base,candidate,comparable)};
  });
}
function outcomeFor(item:Criterion,base:string|undefined,after:string|undefined,comparable:boolean) {
  let outcome:EvaluationComparison['outcome']='unconfirmed';
  if (comparable && (base==='pass'||base==='fail') && (after==='pass'||after==='fail')) {
    if (base==='pass' && after==='fail') outcome='regressed';
    else if (after==='fail') outcome='criterion_failed';
    else if (item.purpose==='preserve') outcome=base==='pass'?'preserved':'restored';
    else outcome=base==='fail'?'improved':'baseline_passed';
  }
  return outcome;
}

export function compare(criteria: Criterion[],
  baseline: { ref: TrialReference; trial: EvaluationTrial }, candidate: { ref: TrialReference; trial: EvaluationTrial },varyModel=false): EvaluationComparison[] {
  const comparable=skillVersionsBound(baseline.trial,candidate.trial)&&comparableProfiles(baseline.trial.actual,candidate.trial.actual,varyModel);
  return criteria.map(item => {
    const base = baseline.trial.criteria.find(value => value.criterionId === item.id)?.status;
    const after = candidate.trial.criteria.find(value => value.criterionId === item.id)?.status;
    const outcome=outcomeFor(item,base,after,comparable && baseline.trial.status==='completed' && candidate.trial.status==='completed');
    return { criterionId: item.id, ...(item.mandatory===false?{mandatory:false}:{}), outcome, candidate: candidate.ref, baseline: baseline.ref };
  });
}
