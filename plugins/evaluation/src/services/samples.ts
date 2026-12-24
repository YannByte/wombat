import {compare,comparableProfiles} from './judgement.js';
import {skillStats} from './skill.js';
import type {EvaluationRun,EvaluationTrial,EvaluationPlan,SuiteResult,SuiteRow,SkillEvaluation} from '../contracts.js';

export function taskScore(trial:EvaluationTrial) {
  const required=trial.criteria.filter(c=>c.mandatory!==false);
  if (!required.length || required.some(c=>c.status==='unconfirmed')) return;
  return Number(required.every(c=>c.status==='pass'));
}

// A comparison is one vote per repetition. A large set of dimensions must
// not outweigh a second execution of the same Case.
export function blindOutcome(result:EvaluationRun['blind']) {
  if (!result || result.gap || !result.seal || !result.results.length) return 'unconfirmed' as const;
  const score=result.results.reduce((n,row)=>n+(row.favored==='candidate'?1:row.favored==='baseline'?-1:0),0);
  return score>0?'win' as const:score<0?'loss' as const:'tie' as const;
}
export function taskPair(s:SuiteResult,row:SuiteRow,criteria:EvaluationPlan['criteria'],trials:EvaluationTrial[],
    conditions:string[],preference?:ReturnType<typeof blindOutcome>) {
  delete row.comparisons;
  if (trials.length===2) {
    const incomparable=new Set(conditions).size!==1 || !comparableProfiles(trials[0].actual,trials[1].actual,s.models.length===2);
    row.pair={preference,before:taskScore(trials[0]),after:taskScore(trials[1]),incomparable,
      failure:trials[1].criteria.some(c=>c.mandatory!==false && c.status==='fail'),regression:false};
    if (incomparable) row.pair.gap='CONDITIONS_CHANGED';
    else {
      row.comparisons=compare(criteria,{ref:row.trials![0],trial:trials[0]},{ref:row.trials![1],trial:trials[1]},s.models.length===2);
      row.pair.regression=row.comparisons.some(c=>c.mandatory!==false && c.outcome==='regressed');
      if (row.comparisons.some(c=>c.mandatory!==false && c.outcome==='unconfirmed')) row.pair.gap='UNCONFIRMED_CRITERION';
    }
  }
}

export function skillPair(s:SuiteResult,row:SuiteRow,results:SkillEvaluation[]) {
  const {changeId}=s;
  const cases=results[0].cases.map((c,i)=>({...c,candidate:results[1]?.cases[i].baseline??c.candidate}));
  row.prompts=cases.map(({id,prompt})=>({id,prompt}));
  row.stats=skillStats(cases);
  if (changeId || s.models.length===2) {
    const pass=(value:string)=>['correct_trigger','correct_non_trigger','explicit_load'].includes(value);
    const complete=results.every(r=>r.completed&&!r.staticOnly&&r.cases.length===row.plannedChecks);
    const changed=results.some(r=>r.agentVersion!==results[0].agentVersion);
    const gap=!complete||cases.some(c=>[c.baseline.outcome,c.candidate.outcome].includes('unconfirmed'));
    const score=(side:'baseline'|'candidate')=>cases.filter(c=>pass(c[side].outcome)).length/cases.length;
    row.pair={before:gap?undefined:score('baseline'),after:gap?undefined:score('candidate'),
      failure:cases.some(c=>!pass(c.candidate.outcome)&&c.candidate.outcome!=='unconfirmed'),
      regression:cases.some(c=>pass(c.baseline.outcome)&&!pass(c.candidate.outcome)&&c.candidate.outcome!=='unconfirmed'),
      incomparable:changed,gap:changed?'AGENT_DRIFT':gap?'PROBE_UNCONFIRMED':undefined};
  }
  return cases;
}
