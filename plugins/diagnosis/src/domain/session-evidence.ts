import {object} from '@wombat/runtime';
import type {investigation} from './inquiry.js';
import type {ExecutionTrace,facets} from './trace.js';

type StepDetail={
  step:ExecutionTrace['steps'][number];
  events:ExecutionTrace['evidenceEvents'];
  relations:ReturnType<typeof facets>;
  spans:Partial<ExecutionTrace['spans'][number]>[];
};

// Only the isolated session sees aliases. Keep hashes, versions, source
// sections, raw event fields and the canonical audit trail intact.
export function sessionEvidence({data,blocks,inspection}:ReturnType<typeof investigation>){
  const steps=[...blocks.keys()].filter(id=>!inspection.blocks.has(id));
  let width=12;
  while(width<64&&new Set(steps.map(id=>id.slice(0,width))).size<steps.length)width+=4;
  const names=new Map(steps.map(id=>[id,'s'+id.slice(0,width)]));
  const offered=new Map<string,string>();
  function encode(id:string){
    const name=names.get(id);
    if(!name)return id;
    offered.set(name,id);
    return name;
  }
  const step=(id:string|undefined)=>id===undefined?undefined:encode(id);
  const {focus,goal}=data;
  const order=focus?.orderedReceipts;
  const narrower=order?.narrowerWrapperSuccess;
  const summary={...data,
    steps:data.steps.map(s=>({...s,id:encode(s.id)})),
    anchors:data.anchors.map(a=>({...a,id:encode(a.id)})),
    outcomeCandidates:data.outcomeCandidates.map(encode),
    harness:data.harness.map(a=>({...a,steps:a.steps.map(encode)})),
    currentOnly:data.currentOnly?.map(c=>({...c,step:encode(c.step)})),
    focus:focus&&{...focus,step:encode(focus.step),
      orderedReceipts:order&&{...order,narrowerWrapperSuccess:narrower&&{...narrower,step:encode(narrower.step)}},
      sameExecutionRecoveries:focus.sameExecutionRecoveries.map(encode),
      sameExecutionSuccesses:focus.sameExecutionSuccesses.map(encode)},
    goal:{...goal,boundary:step(goal.boundary),answer:goal.answer&&{...goal.answer,step:step(goal.answer.step)},
      outcomeEvidence:{...goal.outcomeEvidence,...Object.fromEntries(Object.entries(goal.outcomeEvidence)
        .filter(([,v])=>typeof v==='string').map(([k,v])=>[k,encode(String(v))]))},
      requirements:goal.requirements.map(r=>({...r,steps:r.steps.map(encode)})),
      criteria:goal.criteria.map(c=>({...c,step:encode(c.step)})),
      recovery:goal.recovery.map(r=>({failed:r.failed.map(encode),recovered:r.recovered.map(encode)}))}};

  function evidence(block:Record<string,unknown>){
    if(typeof block.step==='string')block.step=encode(block.step);
    else if(object(block.step)){
      const {step,events,spans,relations}=block as StepDetail;
      step.id=encode(step.id);
      for(const e of events)if(e.step)e.step=encode(e.step);
      for(const s of spans)if(s.step)s.step=encode(s.step);
      for(const links of [relations?.dataAndContext,relations?.controlFlow,relations?.artifactState.links]){
        for(const link of links??[]){link.from=encode(link.from);link.to=encode(link.to);}
      }
      // A single invocation may be copied into the step, call, event,
      // request and span. Keep the original request and all result text.
      const calls=step.calls;
      const commands=events.filter((e:{command?:string})=>e.command);
      if(calls?.length===1&&commands.length===1){
        const event=commands[0],command=event.command;
        if(step.command===command)delete step.command;
        if(calls[0].command===command)delete calls[0].command;
        if(command&&event.request?.message===command){
          event.command=undefined;
          for(const span of spans)if(span.location===event.location&&span.field==='message'&&span.text===command)delete span.text;
        }
      }
    }
    return block;
  }
  const resolve=(id:unknown)=>typeof id==='string'?offered.get(id):undefined;
  function inspect(id:unknown){
    return typeof id==='string'&&inspection.blocks.has(id)?id:resolve(id);
  }
  function request(value:unknown){
    return object(value)&&Object.hasOwn(value,'inspect')?{...value,inspect:inspect(value.inspect)}:value;
  }
  function result(value:unknown){
    if(!object(value)||!Array.isArray(value.diagnoses))return value;
    return {...value,diagnoses:value.diagnoses.map(d=>{
      if(!object(d))return d;
      const row={...d};
      for(const key of ['evidence','counterevidence','candidate_responsible_steps','responsible_steps']){
        if(Array.isArray(row[key]))row[key]=row[key].map(resolve);
      }
      if(object(d.opportunity))row.opportunity={...d.opportunity,step:resolve(d.opportunity.step)};
      if(typeof d.affected_component==='string')row.affected_component=resolve(d.affected_component)??d.affected_component;
      return row;
    })};
  }
  return {summary,evidence,inspect,request,result};
}
