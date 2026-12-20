import {CoreError,type SuiteResult} from '@wombat/protocol/contracts';
import type {Evaluator,Sample} from '../ports/evaluator.js';

type Summary=NonNullable<SuiteResult['summary']>;
type Input=Pick<SuiteResult,'rows'|'reduction'>;
type Pair=Sample & {before:number;after:number};
const ratio=(v:number)=>Number.isFinite(v) && v>=0 && v<=1;
const mean=(values:number[])=>values.reduce((sum,value)=>sum+value,0)/values.length;

function reject():never {
  throw new CoreError('CHANGE_UNVERIFIED','The comparison does not cover the frozen Cases and evidence.');
}

function samplesFor(suite:Input):Sample[] {
  return suite.rows.map(row=>({
    caseId:row.caseId,revision:row.revision,purpose:row.purpose,repetition:row.repetition,
    repetitions:row.repetitions,threshold:row.threshold,metric:row.metric,
    ...(row.status==='completed'?row.pair:{gap:row.reason??row.status}),
  }));
}

function matches<T>(actual:T[],expected:T[]) {
  const remaining=new Set(expected);
  return Array.isArray(actual) && actual.length===expected.length && actual.every(value=>remaining.delete(value));
}

function verifyCase(row:Summary['cases'][number],group:Sample[],rule:Summary['reduction']) {
  const first=group[0];
  const byNumber=new Map(group.map(s=>[s.repetition,s]));
  if (byNumber.size!==group.length || ![1,3,5].includes(first.repetitions) || !ratio(first.threshold) ||
      row.planned!==first.repetitions || row.revision!==first.revision || row.metric!==first.metric ||
      row.purpose!==first.purpose || group.some(s=>s.revision!==row.revision || s.repetitions!==row.planned ||
        s.metric!==row.metric || s.purpose!==row.purpose || s.threshold!==first.threshold ||
        !Number.isInteger(s.repetition) || s.repetition<1 || s.repetition>row.planned ||
        s.before!==undefined && !ratio(s.before) || s.after!==undefined && !ratio(s.after))) reject();

  const gaps:string[]=[];
  for (let n=1;n<=row.planned;n++) {
    const s=byNumber.get(n);
    if (!s) gaps.push(n+':MISSING_PAIR');
    else if (s.gap || s.incomparable || s.before===undefined || s.after===undefined)
      gaps.push(n+':'+(s.gap??(s.incomparable?'INCOMPARABLE':'MISSING_EVIDENCE')));
  }
  if (!matches(row.gaps,gaps) || !matches(row.failures,group.filter(s=>s.failure).map(s=>s.repetition)) ||
      !matches(row.regressions,group.filter(s=>s.regression).map(s=>s.repetition))) reject();

  const paired=group.filter((s):s is Pair=>!s.gap && !s.incomparable && s.before!==undefined && s.after!==undefined);
  const rate=(side:'before'|'after')=>rule==='all'?Number(paired.every(s=>s[side]===1)):mean(paired.map(s=>s[side]));
  const baseline=paired.length?rate('before'):undefined;
  const candidate=paired.length?rate('after'):undefined;
  const delta=candidate!==undefined && baseline!==undefined?candidate-baseline:undefined;
  const outcome=group.some(s=>s.incomparable)?'incomparable':gaps.length || delta===undefined?'unconfirmed':
    delta===0 || Math.abs(delta)+Number.EPSILON<first.threshold?'unchanged':delta>0?'improved':'regressed';
  if (row.valid!==paired.length || row.baseline!==baseline || row.candidate!==candidate || row.delta!==delta ||
      row.minimum!==(paired.length?Math.min(...paired.map(s=>s.after)):undefined) || row.outcome!==outcome) reject();

  if (group.some(s=>s.preference!==undefined)) {
    const count=(value:Sample['preference'])=>group.filter(s=>!s.incomparable && !s.gap && s.preference===value).length;
    const wins=count('win'),losses=count('loss'),ties=count('tie'),unconfirmed=row.planned-wins-losses-ties;
    const preference=row.preference;
    if (!preference || preference.wins!==wins || preference.losses!==losses || preference.ties!==ties ||
        preference.unconfirmed!==unconfirmed || preference.outcome!==(unconfirmed?'unconfirmed':
          wins===losses?'unchanged':wins>losses?'improved':'regressed')) reject();
  } else if (row.preference!==undefined) reject();
}

export function verifySummary(suite:Input,result:Summary) {
  if (!result || result.reduction!==suite.reduction || !['mean','all'].includes(result.reduction) ||
      !Array.isArray(result.cases) || !Array.isArray(result.totals)) reject();
  const groups=new Map<string,Sample[]>();
  for (const item of samplesFor(suite)) {
    const group=groups.get(item.caseId)??[];
    group.push(item);
    groups.set(item.caseId,group);
  }
  const buckets=new Map<string,Summary['cases']>();
  for (const row of result.cases) {
    if (!row) reject();
    verifyCase(row,groups.get(row.caseId)??reject(),suite.reduction);
    groups.delete(row.caseId);
    const key=row.purpose+'/'+row.metric;
    const bucket=buckets.get(key)??[];
    bucket.push(row);
    buckets.set(key,bucket);
  }
  if (groups.size) reject();
  for (const total of result.totals) {
    if (!total || !total.counts) reject();
    const key=total.purpose+'/'+total.metric;
    const cases=buckets.get(key)??reject();
    buckets.delete(key);
    const complete=cases.filter(c=>c.valid===c.planned);
    const counts={improved:0,regressed:0,unchanged:0,incomparable:0,unconfirmed:0};
    for (const row of cases) counts[row.outcome]++;
    if (total.planned!==cases.reduce((n,c)=>n+c.planned,0) || total.valid!==cases.reduce((n,c)=>n+c.valid,0) ||
        total.completeCases!==complete.length || total.delta!==(complete.length?mean(complete.map(c=>c.delta!)):undefined) ||
        Object.keys(total.counts).length!==Object.keys(counts).length ||
        (Object.keys(counts) as (keyof typeof counts)[]).some(key=>total.counts[key]!==counts[key])) reject();
  }
  if (buckets.size) reject();
}

export function summarizeSuite(method:Pick<Evaluator,'summarize'>,suite:Input) {
  const result=structuredClone(method.summarize(samplesFor(suite),suite.reduction));
  verifySummary(suite,result);
  return result;
}
