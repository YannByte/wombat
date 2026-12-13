import {CoreError,type ComparisonRef,type EvaluationRun,type EvaluationTrial} from '@wombat/protocol/contracts';

export function taskScore(trial:EvaluationTrial) {
  if (!trial.criteria.length || trial.criteria.some(c=>c.status==='unconfirmed')) return;
  return Number(trial.criteria.every(c=>c.status==='pass'));
}

export type CasePurpose='improve'|'preserve'|'observe';
export type CaseOutcome='improved'|'regressed'|'unchanged'|'incomparable'|'unconfirmed';
// A comparison is one vote per repetition. A large set of dimensions must
// not outweigh a second execution of the same Case.
export function blindOutcome(result:EvaluationRun['blind']) {
  if (!result || result.gap || !result.seal || !result.results.length) return 'unconfirmed' as const;
  const score=result.results.reduce((n,row)=>n+(row.favored==='candidate'?1:row.favored==='baseline'?-1:0),0);
  return score>0?'win' as const:score<0?'loss' as const:'tie' as const;
}

export type Sample={
  preference?:ReturnType<typeof blindOutcome>;
  caseId:string;revision:string;purpose:CasePurpose;repetition:number;repetitions:number;
  metric:'task_pass'|'activation';threshold:number;before?:number;after?:number;
  failure?:boolean;regression?:boolean;gap?:string;incomparable?:boolean;
};
const mean=(values:number[])=>values.reduce((sum,value)=>sum+value,0)/values.length;
const invalid=()=>new CoreError('INVALID_ARGUMENT','Conflicting case or repetition in a paired evaluation.');

function summarizeCase(samples:Sample[]) {
  const {caseId,revision,purpose,metric,repetitions:planned,threshold}=samples[0];
  const numbers=new Set<number>();
  const before:number[]=[],after:number[]=[],gaps:string[]=[],failures:number[]=[],regressions:number[]=[];
  let incomparable=false;
  for (const item of samples) {
    const n=item.repetition;
    if (item.revision!==revision || item.purpose!==purpose || item.metric!==metric ||
        item.repetitions!==planned || item.threshold!==threshold || !Number.isInteger(n) ||
        n<1 || n>planned || numbers.has(n) || !Number.isFinite(threshold) || threshold<0 || threshold>1)
      throw invalid();
    numbers.add(n);
    if (item.failure) failures.push(n);
    if (item.regression) regressions.push(n);
    if (item.incomparable) incomparable=true;
    if (item.gap || item.incomparable || item.before===undefined || item.after===undefined) {
      gaps.push(n+':'+(item.gap??(item.incomparable?'INCOMPARABLE':'MISSING_EVIDENCE')));
      continue;
    }
    if ([item.before,item.after].some(value=>!Number.isFinite(value)||value<0||value>1)) throw invalid();
    before.push(item.before);
    after.push(item.after);
  }
  for(let n=1;n<=planned;n++) if (!numbers.has(n)) gaps.push(n+':MISSING_PAIR');
  const valid=before.length;
  const rates=valid?{baseline:mean(before),candidate:mean(after),minimum:Math.min(...after),
    delta:mean(after)-mean(before)}:undefined;
  let outcome:CaseOutcome='unconfirmed';
  if (incomparable) outcome='incomparable';
  else if (rates && valid===planned) {
    const {delta}=rates;
    outcome=delta===0 || Math.abs(delta)+Number.EPSILON<threshold?'unchanged':delta>0?'improved':'regressed';
  }
  const count=(value:Sample['preference'])=>samples.filter(s=>s.preference===value && !s.incomparable && !s.gap).length;
  const wins=count('win'), ties=count('tie'), losses=count('loss');
  const unconfirmed=planned-wins-ties-losses;
  const preference=samples.some(s=>s.preference!==undefined)?{wins,ties,losses,unconfirmed,
    outcome:unconfirmed?'unconfirmed' as const:wins===losses?'unchanged' as const:wins>losses?'improved' as const:'regressed' as const}:undefined;
  return {caseId,revision,purpose,metric,planned,valid,outcome,...rates,gaps,failures,regressions,...preference?{preference}:{}};
}

// Average complete cases, never pooled attempts. Keep unlike metrics and observational cases separate.
export function summarizePairs(samples:Sample[]) {
  const groups=new Map<string,Sample[]>();
  for (const item of samples) {
    const group=groups.get(item.caseId)??[];
    group.push(item);
    groups.set(item.caseId,group);
  }
  const cases=Array.from(groups.values(),summarizeCase);
  const totals=[];
  for (const purpose of ['improve','preserve','observe'] as const) {
    for (const metric of ['task_pass','activation'] as const) {
      const selected=cases.filter(item=>item.purpose===purpose&&item.metric===metric);
      if (!selected.length) continue;
      const counts={improved:0,regressed:0,unchanged:0,incomparable:0,unconfirmed:0};
      let planned=0,valid=0;
      for (const item of selected) {
        counts[item.outcome]++;
        planned+=item.planned;
        valid+=item.valid;
      }
      const complete=selected.filter(item=>item.valid===item.planned);
      totals.push({purpose,metric,planned,valid,counts,completeCases:complete.length,
        ...(complete.length?{delta:mean(complete.map(item=>item.delta!))}:{})});
    }
  }
  return {cases,totals};
}

// All requested repetitions must be present, with a single vote per deliverable pair.
export function preferenceOf(pairs:ComparisonRef[]) {
  if (!pairs.length || pairs.some(pair=>pair.preference==='unconfirmed')) return 'unconfirmed';
  const votes=pairs.reduce((total,pair)=>total+(pair.preference==='left'?1:pair.preference==='right'?-1:0),0);
  return votes>0?'left':votes<0?'right':'tie';
}
