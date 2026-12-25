import {delivery} from '../domain/prompts.js';
import {digest,hostTask,type HandoffFiles} from '@wombat/runtime';
import {CoreError,type DiagnosisResult,type DiagnosisDetail} from '../contracts.js';
import type {HistorySource} from '@wombat/workspace';
import type {DiagnosisStorage} from '../storage.js';
import {hash,trace,layers,semanticInput,semanticContract,semanticLinks,attachSemanticLinks,type ExecutionTrace} from '../domain/trace.js';
import {eligible,attribute,groupingScopes,groupingInput,groupingContract,verifyGrouping,type Grouping} from '../domain/attribution.js';
import {screeningContract,screeningInput,selection,investigation,hostEvidence,configurationEvidence} from '../domain/inquiry.js';
import {consolidate,reportEvidence} from '../domain/consolidate.js';
import {observe} from '../domain/behavior.js';

export type AttributionFiles=HandoffFiles;
export type Stage={role:'trace'|'diagnoser'}|{role:'triage';others:string[]}|{role:'consolidator';layer:string;others:string[]};
const conflict=()=>new CoreError('CHECK_CONFLICT','The selected task or attribution changed.');
const invalid=()=>new CoreError('INVALID_ARGUMENT','Select a saved execution and use its role contract.');

export async function attributionHandoff(storage:DiagnosisStorage,signal:AbortSignal,
  saved:{project:string;run:DiagnosisResult;sources:string[];snapshot?:import('../domain/explore.js').Snapshot},source:HistorySource,files:AttributionFiles,
  execution:string,stage:Stage,reply?:unknown){
  const {project,run,sources}=saved;
  const batch:ExecutionTrace[]=[];
  // Match CLI batch order regardless of the order in which Native supplied the IDs.
  const requested='others' in stage?[execution,...stage.others]:[execution];
  const selected=new Set(requested);
  if(selected.size!==requested.length||selected.size>32)throw invalid();
  const ids=run.history.tasks.map(t=>t.execution).filter(id=>selected.has(id));
  if(ids.length!==requested.length)throw invalid();
  const conditions=new Set<string>();
  const details:DiagnosisDetail[]=[],inputs:string[]=[];
  // Read each selected session once per handoff. Multiple turns can share a large log.
  const snapshots=new Map<string,Awaited<ReturnType<HistorySource['selected']>>>();
  for(const execution of ids){
    const task=run.history.tasks.find(t=>t.execution===execution);
    const ref=task&&sources.find(s=>hash(s)===task.source);
    if(!task||!ref||task.trial||!task.ended)throw invalid();
    if(!snapshots.has(ref))snapshots.set(ref,await source.selected(project,ref,signal));
    const records=snapshots.get(ref)!.records.filter(r=>hash(r.id)===execution);
    if(!records.length||records.some(r=>r.version!==task.version||r.reference!==ref))throw conflict();
    signal.throwIfAborted();
    const view=trace(records[0],run.history.agent);
    conditions.add(view.conditions);
    batch.push(view);
    if(!eligible(view)){
      if(reply!==undefined||'others' in stage)throw invalid();
      return {reason:'INSUFFICIENT_EVIDENCE',execution,handoff:undefined,review:undefined};
    }
    if(stage.role==='triage')continue;
    const identity={projectSha256:digest(project),diagnosisId:run.diagnosisId,execution,version:task.version,agent:run.history.agent};
    const spans=semanticInput(view);
    if(spans){
      const result=hostTask(storage,files,project,{freshSubagent:true,identity,role:'trace',contract:semanticContract,data:spans,
        evidence:spans.spans.map(s=>s.id),lookup:stage.role!=='trace',accept:value=>{
          const links=semanticLinks(spans,value);
          if(links&&links.links.length+view.links.length<=4096)return {...identity,...links};
        }},stage.role==='trace'?reply:undefined);
      if(stage.role==='trace')return result;
      attachSemanticLinks(view,result.review);
    }else if(stage.role==='trace')throw invalid();
    const hints=configurationEvidence(view,run.details?.filter(d=>d.execution===execution)??[],run.currentConfiguration);
    const pick=run.analysis.shortlist?.picks.find(p=>p.execution===execution);
    const inquiry=investigation(view,hints,saved.snapshot,pick);
    const pack=hostEvidence(inquiry);
    const attribution=hostTask(storage,files,project,{freshSubagent:true,identity,role:'diagnoser',...pack,
      contract:delivery(inquiry.contract),
      evidence:[execution,...view.steps.map(step=>step.id)],lookup:stage.role==='consolidator',accept:value=>{
        const checked=attribute(view,observe(view),value,inquiry.inspection);
        if(!checked||checked.incomplete)return;
        for(const d of checked.output)if(d.hypothesis){
          const action=d.steps.find(s=>s.id===d.evidence[0])?.action;
          d.leads=run.currentConfiguration?.find(c=>c.action===action)?.leads;
        }
        return {...identity,details:checked.output.map(reportEvidence),reviewGaps:checked.gaps,inspections:checked.inspections,
          additions:consolidate(run.diagnosisId,[],[view],checked.output.filter(d=>d.hypothesis))};
      }},stage.role==='diagnoser'?reply:undefined);
    if(stage.role==='diagnoser')return attribution;
    if(!attribution.review)throw conflict();
    details.push(...attribution.review.details);
    inputs.push(attribution.review.outputSha256);
  }
  if(stage.role==='triage')return hostTask(storage,files,project,{freshSubagent:true,role:'triage',
    identity:{diagnosisId:run.diagnosisId,versions:batch.map(v=>[v.execution,v.version])},
    contract:screeningContract,data:screeningInput(batch),evidence:ids,accept:value=>selection(batch,value)},reply);
  if(stage.role!=='consolidator'||!layers.includes(stage.layer))throw invalid();
  const group=details.filter(d=>d.layers.includes(stage.layer));
  if(group.length<2||conditions.size!==1)throw invalid();
  const scopes=groupingScopes(batch);
  return hostTask(storage,files,project,{freshSubagent:true,role:stage.role,identity:{diagnosisId:run.diagnosisId,inputs},
    contract:groupingContract,data:groupingInput(stage.layer,group,scopes),evidence:group.map(d=>d.id),accept:value=>{
      const groups:Grouping[]=[];
      if(verifyGrouping(group,value,stage.layer,groups,scopes)&&groups.every(g=>new Set(group.filter(d=>g.ids.includes(d.id))
        .map(d=>run.history.tasks.find(t=>t.execution===d.execution)?.task??d.execution)).size>=2))return {groups,executions:ids,layer:stage.layer};
    }},reply);
}
