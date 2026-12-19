import {CoreError,type SuiteResult} from '@wombat/protocol/contracts';
import type {Evaluator,Sample} from '../ports/evaluator.js';

function reject():never {
  throw new CoreError('CHANGE_UNVERIFIED','The comparison does not cover the frozen Cases and evidence.');
}

export function summarizeSuite(method:Pick<Evaluator,'summarize'>,suite:Pick<SuiteResult,'rows'|'reduction'>) {
  const samples:Sample[]=suite.rows.map(row=>({
    caseId:row.caseId,revision:row.revision,purpose:row.purpose,repetition:row.repetition,
    repetitions:row.repetitions,threshold:row.threshold,metric:row.caseType==='task'?'task_pass':'activation',
    ...(row.status==='completed'?row.pair:{gap:row.reason??row.status}),
  }));
  const groups=new Map<string,Sample[]>();
  for (const item of samples) {
    const group=groups.get(item.caseId)??[];
    if (group.some(s=>s.repetition===item.repetition || s.revision!==item.revision || s.repetitions!==item.repetitions ||
        s.metric!==item.metric || s.purpose!==item.purpose || s.threshold!==item.threshold) ||
        item.repetition<1 || item.repetition>item.repetitions) reject();
    group.push(item);
    groups.set(item.caseId,group);
  }
  const result=structuredClone(method.summarize(structuredClone(samples),suite.reduction));
  if (result.reduction!==suite.reduction || result.cases.length!==groups.size) reject();
  for (const row of result.cases) {
    const group=groups.get(row.caseId)??reject();
    groups.delete(row.caseId);
    const first=group[0];
    const valid=group.filter(s=>!s.gap && !s.incomparable && s.before!==undefined && s.after!==undefined);
    const missing=first.repetitions-valid.length;
    const incomparable=group.some(s=>s.incomparable);
    const complete=!missing && !incomparable;
    const expected=complete && row.delta!==undefined
      ?row.delta===0 || Math.abs(row.delta)+Number.EPSILON<first.threshold?'unchanged':row.delta>0?'improved':'regressed'
      :incomparable?'incomparable':'unconfirmed';
    if (row.outcome!==expected || row.revision!==first.revision || row.metric!==first.metric || row.purpose!==first.purpose ||
        row.planned!==first.repetitions || row.valid!==valid.length || row.gaps.length!==missing ||
        group.some(s=>!!s.failure!==row.failures.includes(s.repetition) || !!s.regression!==row.regressions.includes(s.repetition)) ||
        valid.length && (row.baseline===undefined || row.candidate===undefined || row.delta!==row.candidate-row.baseline ||
          row.minimum!==Math.min(...valid.map(s=>s.after!))) ||
        !valid.length && (row.delta!==undefined || row.candidate!==undefined || row.baseline!==undefined)) reject();
  }
  const keys=new Set(result.cases.map(c=>c.purpose+'/'+c.metric));
  for (const total of result.totals) {
    const cases=result.cases.filter(c=>c.purpose===total.purpose && c.metric===total.metric);
    if (!keys.delete(total.purpose+'/'+total.metric) || total.planned!==cases.reduce((n,c)=>n+c.planned,0) ||
        total.valid!==cases.reduce((n,c)=>n+c.valid,0) || total.completeCases!==cases.filter(c=>c.valid===c.planned).length ||
        Object.entries(total.counts).some(([key,n])=>n!==cases.filter(c=>c.outcome===key).length)) reject();
  }
  if (keys.size) reject();
  return result;
}
