import {selectionFields,investigationContract} from './prompts.js';
import {object,digest,type SessionUsage} from '@wombat/runtime';
import type {DiagnosisResult} from '../contracts.js';
import {facets,type ExecutionTrace} from './trace.js';
import {modelInput,observable,taskEvidence,usedAnchors} from './attribution.js';

export {screeningContract} from './prompts.js';
function excerpt(text:string,limit:number){
  return text.length<=limit?text:text.slice(0,limit/2)+'\n[…]\n'+text.slice(-limit/2);
}

export function screeningInput(views:ExecutionTrace[]){
  return {executions:views.map(v=>{
    const steps=v.steps.filter(s=>s.calls?.length||s.verdict||s.effect!=='unknown');
    // Reserve space for outcomes in the middle without filtering successful traces.
    const middle=steps.slice(8,-8);
    const informative=middle.filter(s=>s.result==='failure'||s.verdict||s.effect!=='unknown'||s.signal).slice(0,8);
    const sample=new Set([...informative,...middle.slice(0,8-informative.length)]);
    const visible=steps.length<=24?steps:[...steps.slice(0,8),...middle.filter(s=>sample.has(s)),...steps.slice(-8)];
    return {execution:v.execution,outcome:v.outcome,goal:taskEvidence(v),gaps:v.gaps,
      anchors:usedAnchors(v,new Set(visible.map(s=>s.id))),observed:observable(v).size,omitted:steps.length-visible.length,
      steps:visible.map(s=>[excerpt(s.command??s.action,240),s.result,s.signal,s.verdict,s.effect,s.id])};
  })};
}
export function selection(views:ExecutionTrace[],value:unknown){
  if(!object(value)||Object.keys(value).some(k=>!Object.hasOwn(selectionFields,k))||!Array.isArray(value.selected)||!Array.isArray(value.deferred))return;
  const ids=new Set(views.map(v=>v.execution));
  const all=[...value.selected,...value.deferred];
  if(all.length!==ids.size||!all.every(id=>typeof id==='string'&&ids.delete(id)))return;
  return {screened:views.map(v=>v.execution),selected:value.selected as string[]};
}

type ConfigurationEvidence=Pick<NonNullable<DiagnosisResult['currentConfiguration']>[number]['leads'][number],'source'|'basis'|'version'|'line'>;
export type Investigation=NonNullable<DiagnosisResult['analysis']['investigations']>[number];

// Both frontends use the same frozen projection. No caller can request a filesystem path.
export function investigation(view:ExecutionTrace,configuration=new Map<string,ConfigurationEvidence[]>()){
  const input=modelInput(view);
  const blocks=new Map<string,string>();
  const targets=new Map<string,number>();
  const observed=observable(view);
  const steps=input.steps.map((s,i)=>{
    const call=view.calls.find(c=>c.step.id===s.id);
    if(call&&!targets.has(call.objective))targets.set(call.objective,targets.size);
    const events=view.evidenceEvents.filter(e=>e.step===s.id);
    const detail={step:view.steps[i],events,relations:facets(view,s.id),
      currentOnly:configuration.get(s.id)??[],spans:view.spans.filter(p=>p.step===s.id)};
    const raw=JSON.stringify(detail);
    // Keep the invocation and the edges of large logs, with the gap explicit.
    let block=raw;
    if(Buffer.byteLength(raw)>32768){
      const part=(text?:string)=>text&&excerpt(text,2048);
      const events=detail.events.map(e=>({location:e.location,phase:e.phase,name:e.name,exit:e.exit,
        command:part(e.command),text:part(e.text),output:part(e.output)}));
      block=JSON.stringify({step:s.id,gap:'STEP_LIMIT',events});
      if(Buffer.byteLength(block)>32768)block=JSON.stringify({step:s.id,gap:'STEP_LIMIT'});
    }
    blocks.set(s.id,block);
    // A wrapper's log describes transport and may include other operations.
    // Only quote an unambiguous failure here. Keep full receipts in the step.
    const results=events.filter(e=>e.exit!==undefined&&e.exit!==0);
    const outcome=results.length===1?results[0]:undefined;
    return {id:s.id,action:s.action,tool:events.find(e=>e.name)?.name,
      command:s.command&&excerpt(s.command,512),directory:s.directory,result:s.result,exit:s.exit,
      failureOutput:s.result==='failure'&&outcome?.output&&!outcome.nested?excerpt(outcome.output,640):undefined,
      nested:outcome?.nested||undefined,packageName:call?.diagnostic?.packageName,
      signal:s.signal,verdict:s.verdict,criterion:s.criterion,
      status:s.status,observable:observed.has(s.id)||undefined,transport:s.transport,pending:s.pending,forbidden:call?.forbidden||undefined,
      effect:view.steps[i].effect==='unknown'?undefined:view.steps[i].effect,
      target:call?.start?targets.get(call.objective):undefined,requested:call?.explicit||call?.requestedTest||undefined,
      importer:call?.diagnostic?.skillImporter?'Skill':undefined};
  });
  const data={execution:view.execution,goal:input.goal,outcome:input.outcome,steps,anchors:input.anchors,
    layers:input.layers,defects:input.defects,gaps:input.gaps,outcomeCandidates:input.outcomeCandidates};
  // Keep the whole trajectory when it fits. For very long runs, preserve the
  // investigation targets before filling remaining space in chronological order.
  const important=new Set([...input.outcomeCandidates,...input.anchors.map(a=>a.id),
    ...input.goal.requirements.flatMap(r=>r.steps),...input.goal.recovery.flatMap(r=>[...r.failed,...r.recovered])]);
  const priority=(s:typeof steps[number])=>important.has(s.id)?0:
    s.result==='failure'||s.verdict||s.forbidden||s.signal||s.effect?1:2;
  let remaining=108*1024-Buffer.byteLength(JSON.stringify({...data,steps:[]}));
  const retained=new Set<string>();
  for(const step of steps.toSorted((a,b)=>priority(a)-priority(b))){
    const bytes=Buffer.byteLength(JSON.stringify(step))+1;
    if(bytes>remaining)continue;
    remaining-=bytes;
    retained.add(step.id);
  }
  if(retained.size<steps.length){
    data.steps=steps.filter(s=>retained.has(s.id));
    data.gaps=[...data.gaps,'TRAJECTORY_SUMMARY_LIMIT'];
  }
  return {data:{...data,omittedSteps:steps.length-data.steps.length},blocks,contract:investigationContract(view)};
}

export function hostEvidence(pack:ReturnType<typeof investigation>){
  const materials:Record<string,string>={};
  let bytes=0;
  const visible=new Set(pack.data.steps.map(s=>s.id));
  const ordered=[...pack.blocks].sort(([a],[b])=>Number(visible.has(b))-Number(visible.has(a)));
  const evidence=ordered.map(([step,raw],i)=>{
    const size=Buffer.byteLength(raw);
    // These are separate local files. Only their index goes in the 1 MiB handoff.
    if(bytes+size>16*1024*1024)return {step,gap:'STEP_LIMIT'};
    bytes+=size;
    const name='step-'+i+'.json';
    materials[name]=Buffer.from(raw).toString('base64');
    return {step,file:'evidence/'+name,sha256:digest(raw)};
  });
  return {materials,data:{...pack.data,evidence}};
}

export function inquiryLoop(blocks:Map<string,string>,log:Investigation,maxTurns:number,limit?:number){
  return (value:unknown,usage:SessionUsage)=>{
    log.turns++;
    if(!object(value)||!Object.hasOwn(value,'inspect'))return;
    const id=value.inspect;
    if(typeof id!=='string'||Object.keys(value).length!==1||!blocks.has(id))log.stop='INVALID_EVIDENCE';
    else if(log.reads.includes(id))log.stop='REPEATED_READ';
    else if(log.turns>=maxTurns)log.stop='TURN_LIMIT';
    else if(limit!==undefined&&(usage.status!=='observed'||usage.total===undefined))log.stop='USAGE_UNKNOWN';
    else if(limit!==undefined&&usage.total!>=limit)log.stop='TOKEN_LIMIT';
    if(log.stop||typeof id!=='string')return;
    const raw=blocks.get(id)!;
    const bytes=Buffer.byteLength(raw);
    if(log.bytes+bytes>128*1024){log.stop='EVIDENCE_LIMIT';return;}
    log.bytes+=bytes;
    log.reads.push(id);
    return {evidence:JSON.parse(raw),remainingTurns:maxTurns-log.turns};
  };
}

export function configurationEvidence(view:ExecutionTrace,details:NonNullable<DiagnosisResult['details']>,
  current:DiagnosisResult['currentConfiguration']){
  const result=new Map<string,ConfigurationEvidence[]>();
  for(const step of view.steps){
    const match=current?.find(c=>c.action===step.action);
    if(match)result.set(step.id,match.leads);
  }
  for(const d of details)if(d.leads)for(const step of d.evidence)result.set(step,d.leads);
  return result;
}
