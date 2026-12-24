import {compare,comparableProfiles,skillVersionsBound} from './judgement.js';
import {fingerprint,digest} from '@wombat/runtime';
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
  delete row.pair;
  if (trials.length===2) {
    const bound=skillVersionsBound(trials[0],trials[1]);
    // Execution supplies one key per plan. Reassessment supplies one per trial.
    const incomparable=!bound||conditions.length<s.models.length||new Set(conditions).size!==1||
      !comparableProfiles(trials[0].actual,trials[1].actual,s.models.length===2);
    row.pair={preference,before:taskScore(trials[0]),after:taskScore(trials[1]),incomparable,
      failure:trials[1].criteria.some(c=>c.mandatory!==false && c.status==='fail'),regression:false};
    if (incomparable) {
      row.pair.gap=bound?'CONDITIONS_CHANGED':'SKILL_PAIR_UNCONFIRMED';
      delete row.pair.before;
      delete row.pair.after;
      delete row.pair.preference;
    }
    else {
      row.comparisons=compare(criteria,{ref:row.trials![0],trial:trials[0]},{ref:row.trials![1],trial:trials[1]},s.models.length===2);
      row.pair.regression=row.comparisons.some(c=>c.mandatory!==false && c.outcome==='regressed');
      if (row.comparisons.some(c=>c.mandatory!==false && c.outcome==='unconfirmed')) row.pair.gap='UNCONFIRMED_CRITERION';
    }
  }
}

// Pair by frozen probe identity, never by position. Delivery criteria belong
// to task rows and must not be inferred from these activation observations.
export function skillPair(s:SuiteResult,row:SuiteRow,results:SkillEvaluation[]) {
  delete row.pair;
  const [first,second]=results;
  const other=new Map(second?.cases.map(c=>[c.id,c]));
  const sameInputs=(r:SkillEvaluation)=>fingerprint(r.inputs.toSorted((a,b)=>a.path.localeCompare(b.path)));
  const sameProbe=(c:SkillEvaluation['cases'][number])=>{
    const b=other.get(c.id);
    return !!b&&b.kind===c.kind&&b.split===c.split&&b.promptSha256===c.promptSha256&&b.prompt===c.prompt;
  };
  const changed=results.length!==s.models.length||results.some((r,i)=>
    r.project!==s.project||r.target!==row.target||r.agent!==s.agent||!r.agentVersion||r.agentVersion!==first.agentVersion||
    r.model!==s.models[i]||r.effort!==s.effort||r.speed!==s.speed||sameInputs(r)!==sameInputs(first)||
    r.changeId!==(s.changeId??row.caseId)||r.revision!==(s.revision??row.revision)||
    r.cases.some(c=>digest(c.prompt)!==c.promptSha256)||new Set(r.cases.map(c=>c.id)).size!==r.cases.length)||
    !!second&&(first.baseline.sha256!==second.baseline.sha256||!first.cases.every(sameProbe));
  const cases=(first?.cases??[]).map(c=>({...c,candidate:s.models.length===2?
    (sameProbe(c)?other.get(c.id)?.baseline:undefined)??{evidence:'unavailable' as const,outcome:'unconfirmed' as const}:c.candidate}));
  row.prompts=cases.map(({id,prompt})=>({id,prompt}));
  row.stats=skillStats(cases);
  if (s.changeId || s.models.length===2) {
    const pass=(value:string)=>['correct_trigger','correct_non_trigger','explicit_load'].includes(value);
    const complete=!!cases.length&&results.every(r=>r.completed&&!r.staticOnly&&r.cases.length===row.plannedChecks);
    const bound=!!first&&first.baseline.sha256!==null&&first.baseline.native==='present'&&
      (second?.baseline??first.candidate).native==='present'&&(second?.baseline??first.candidate).sha256!==null;
    const paired=!changed&&complete&&bound;
    const gap=!paired||cases.some(c=>[c.baseline.outcome,c.candidate.outcome].includes('unconfirmed'));
    const score=(side:'baseline'|'candidate')=>cases.filter(c=>pass(c[side].outcome)).length/cases.length;
    row.pair={before:gap?undefined:score('baseline'),after:gap?undefined:score('candidate'),
      failure:cases.some(c=>!pass(c.candidate.outcome)&&c.candidate.outcome!=='unconfirmed'),
      regression:paired&&cases.some(c=>pass(c.baseline.outcome)&&!pass(c.candidate.outcome)&&c.candidate.outcome!=='unconfirmed'),
      incomparable:changed||!bound,gap:changed?'CONDITIONS_CHANGED':!bound?'SKILL_PAIR_UNCONFIRMED':gap?'PROBE_UNCONFIRMED':undefined};
  }
  return cases;
}
