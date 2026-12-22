import {digest,hostTask,type HandoffFiles} from '@wombat/runtime';
import {CoreError,type DiagnosisResult,type DiagnosisDetail} from '../contracts.js';
import type {HistorySource} from '@wombat/workspace';
import type {DiagnosisStorage} from '../storage.js';
import {hash,trace,layers,semanticInput,semanticContract,semanticLinks} from '../domain/trace.js';
import {contract,attribute,modelInput,groupingInput,groupingContract,verifyGrouping,type Grouping} from '../domain/attribution.js';
import {observe} from '../domain/behavior.js';

export type AttributionFiles=HandoffFiles;
export type Stage={role:'trace'|'diagnoser'}|{role:'consolidator';layer:string;others:string[]};
const conflict=()=>new CoreError('CHECK_CONFLICT','The selected task or attribution changed.');
const invalid=()=>new CoreError('INVALID_ARGUMENT','Select a saved execution and use its role contract.');

export async function attributionHandoff(storage:DiagnosisStorage,signal:AbortSignal,
  saved:{project:string;run:DiagnosisResult;sources:string[]},source:HistorySource,files:AttributionFiles,
  execution:string,stage:Stage,reply?:unknown){
  const {project,run,sources}=saved;
  const ids=stage.role==='consolidator'?[execution,...stage.others].sort():[execution];
  if(new Set(ids).size!==ids.length||ids.length>32)throw invalid();
  const details:DiagnosisDetail[]=[],inputs:string[]=[];
  for(const execution of ids){
    const task=run.history.tasks.find(t=>t.execution===execution);
    const ref=task&&sources.find(s=>hash(s)===task.source);
    if(!task||!ref||task.trial||!task.ended)throw invalid();
    const records=(await source.selected(project,ref,signal)).records.filter(r=>hash(r.id)===execution);
    if(!records.length||records.some(r=>r.version!==task.version||r.reference!==ref))throw conflict();
    signal.throwIfAborted();
    const view=trace(records[0]);
    const identity={projectSha256:digest(project),diagnosisId:run.diagnosisId,execution,version:task.version,agent:run.history.agent};
    const spans=semanticInput(view);
    if(spans){
      const result=hostTask(storage,files,project,{identity,role:'trace',contract:semanticContract,data:spans,
        evidence:spans.spans.map(s=>s.id),lookup:stage.role!=='trace',accept:value=>{
          const links=semanticLinks(spans,value);
          if(links&&links.links.length+view.links.length<=4096)return {...identity,...links};
        }},stage.role==='trace'?reply:undefined);
      if(stage.role==='trace')return result;
      if(result.review)view.links.push(...result.review.links);
      if(!result.review||result.review.incomplete)view.gaps.push('SEMANTIC_COVERAGE_PARTIAL');
    }else if(stage.role==='trace')throw invalid();
    const attribution=hostTask(storage,files,project,{identity,role:'diagnoser',contract,data:modelInput(view),
      evidence:[execution,...view.steps.map(step=>step.id)],lookup:stage.role==='consolidator',accept:value=>{
        const checked=attribute(view,observe(view),value);
        if(checked&&!checked.incomplete)return {...identity,details:checked.output};
      }},stage.role==='diagnoser'?reply:undefined);
    if(stage.role==='diagnoser')return attribution;
    if(!attribution.review)throw conflict();
    details.push(...attribution.review.details);
    inputs.push(attribution.review.outputSha256);
  }
  if(stage.role!=='consolidator'||!layers.includes(stage.layer))throw invalid();
  const group=details.filter(d=>d.layers.includes(stage.layer));
  if(group.length<2)throw invalid();
  return hostTask(storage,files,project,{role:stage.role,identity:{diagnosisId:run.diagnosisId,inputs},
    contract:groupingContract,data:groupingInput(stage.layer,group),evidence:group.map(d=>d.id),accept:value=>{
      const groups:Grouping[]=[];
      if(verifyGrouping(group,value,stage.layer,groups))return {groups,executions:ids,layer:stage.layer};
    }},reply);
}
