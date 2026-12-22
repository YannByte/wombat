import type {DiagnosisResult} from '../src/contracts.js';

export const scenarios=['empty','partial','recovered','unresolved','mixed'] as const;
export type Scenario=typeof scenarios[number];
export function example(name:Scenario):DiagnosisResult {
  const partial=name==='partial';
  const affected=name==='mixed'?2:name==='empty'||partial?0:1;
  const recovered=name==='recovered'||name==='mixed'?1:0;
  const count=affected||Number(partial);
  return {
    kind:'diagnosis',diagnosisId:'demo',checkId:'sample',taxonomy:'v1',program:'sample',scope:[{agent:'codex',window:true}],
    partial,gaps:[],total:Number(!!affected),returned:Number(!!affected),truncated:false,additionalCritical:0,
    affectedTasks:affected,coverage:[],analysis:{status:'not_requested',attempts:[],sessions:0,uncovered:[]},
    history:{status:partial?'partial':affected?'observed':'empty',agent:'codex',completed:count,excerpts:0,
      tasks:Array.from({length:count},(_,i)=>({execution:String(i).repeat(64),source:'a'.repeat(64),version:'b'.repeat(64),
        outcome:'unknown',steps:2,unconfirmedFailures:Number(partial),gaps:[]})),outcomes:[],excluded:[]},
    issues:affected?[{id:'example',title:'npm test failed.',verificationAction:'npm test',severity:affected===recovered?'medium':'high',
      basis:'Observed verification results',affected,retries:recovered,comparable:affected,
      recovered,unresolved:affected-recovered,diagnoses:['example'],inconclusive:0,
      counterexamples:[],flaws:[],gaps:[],next:['diagnosis_show','diagnosis_draft']}]:[],
  };
}
