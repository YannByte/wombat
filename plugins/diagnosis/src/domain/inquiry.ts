import {sensitiveEvidence} from '@wombat/workspace';
import {stopLine} from './runner.js';
import {explore,type Snapshot} from './explore.js';
import {selectionFields,investigationContract} from './prompts.js';
import {object,digest,type SessionUsage} from '@wombat/runtime';
import type {DiagnosisResult} from '../contracts.js';
import {facets,type ExecutionTrace} from './trace.js';
import {modelInput,observable,taskEvidence,usedAnchors} from './attribution.js';

export {screeningContract} from './prompts.js';
function excerpt(text:string,limit:number){
  return text.length<=limit?text:text.slice(0,limit/2)+'\n[…]\n'+text.slice(-limit/2);
}

// Reserve space for the failing check and its first diagnostic, even when
// thousands of passing cases separate them from the command and the footer.
export function failureExcerpt(text:string,limit:number){
  if(text.length<=limit)return text;
  const lines=text.split(/\r?\n/);
  const check=/(?:^|\s)(?:✖|×|FAIL\b(?!\s+0\b)|FAILED\b|not ok\b|X Verify\b)|\btest at .+:\d+/i;
  const reason=/\b(?:AssertionError|Error(?: \[[^\]\n]{1,80}\])?:|TypeError:|ReferenceError:|SyntaxError:|CoreError|EPERM|EACCES|ENOENT|ERR_[A-Z_]+|error TS\d+|fatal:|expected:|actual:|timed out|Permission denied)/i;
  const hits=new Set<number>();
  const add=(i:number)=>{if(i>=0&&i<lines.length)hits.add(i);};
  add(lines.findIndex(l=>stopLine.test(l)));
  const first=lines.findIndex(l=>/(?:✖|×|^FAIL |^FAILED |not ok |^X Verify )/.test(l));
  add(first<0?lines.findIndex(l=>check.test(l)):first);
  add(lines.findIndex(l=>reason.test(l)));
  if(!hits.size)return excerpt(text,limit);
  add(lines.findIndex(l=>/\b(?:EPERM|EACCES|ENOENT|ERR_ASSERTION|ENVIRONMENT_UNAVAILABLE|AUTHORIZATION_REQUIRED)\b/.test(l)));
  for(let i=0;i<lines.length&&hits.size<14;i++)if(check.test(lines[i])||reason.test(lines[i]))add(i);
  let room=Math.floor(limit*0.72);
  const picked=new Map<number,string>();
  for(const i of hits){
    if(room<48)break;
    const line=lines[i],pos=Math.max(0,line.search(reason)-64);
    const piece=line.slice(pos,pos+Math.min(room-16,Math.floor(limit/3)));
    const cited='L'+(i+1)+' '+piece;
    if([...picked.values()].some(v=>v.endsWith(' '+piece)))continue;
    picked.set(i,cited);
    room-=cited.length+1;
  }
  const middle=[...picked].sort(([a],[b])=>a-b).map(([,s])=>s).join('\n');
  const edge=Math.max(0,Math.floor((limit-middle.length-10)/2));
  return text.slice(0,edge)+'\n[…]\n'+middle+'\n[…]\n'+text.slice(text.length-edge);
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

type ConfigurationEvidence=Pick<NonNullable<DiagnosisResult['currentConfiguration']>[number]['leads'][number],'source'|'basis'|'version'|'line'|'relation'>;
export type Investigation=NonNullable<DiagnosisResult['analysis']['investigations']>[number];

// Both frontends use the same frozen projection. No caller can request a filesystem path.
export function investigation(view:ExecutionTrace,configuration=new Map<string,ConfigurationEvidence[]>(),snapshot?:Snapshot,
  target?:NonNullable<DiagnosisResult['analysis']['shortlist']>['picks'][number]){
  if(target?.execution!==view.execution||!view.steps.some(s=>s.id===target?.step))target=undefined;
  const inspection=explore(view,snapshot,target);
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
        command:part(e.command),text:part(e.text),output:e.output&&(s.result==='failure'||call?.progress)?failureExcerpt(e.output,4096):part(e.output)}));
      block=JSON.stringify({step:s.id,gap:'STEP_LIMIT',events});
      if(Buffer.byteLength(block)>32768){
        const failed=detail.events.find(e=>e.output&&e.exit!==undefined&&(e.exit!==0||call?.progress&&e.output.includes('Stopped at ')));
        block=JSON.stringify({step:s.id,gap:'STEP_LIMIT',events:failed?[{location:failed.location,
          phase:failed.phase,exit:failed.exit,output:failureExcerpt(failed.output!,2048)}]:[]});
      }
    }
    blocks.set(s.id,sensitiveEvidence(block)?JSON.stringify({step:s.id,gap:'WITHHELD_EVIDENCE'}):block);
    // A wrapper's log describes transport and may include other operations.
    // Only quote an unambiguous failure here. Keep full receipts in the step.
    const results=events.filter(e=>e.exit!==undefined&&e.exit!==0);
    const outcome=results.length===1?results[0]:undefined;
    return {id:s.id,action:s.action,tool:events.find(e=>e.name)?.name,
      reportedProgress:call?.progress,reportedScriptError:call?.scriptError,commandDurationMs:call?.progress||call?.scriptError?view.steps[i].durationMs:undefined,
      command:s.command&&excerpt(s.command,512),directory:s.directory,result:s.result,exit:s.exit,
      failureOutput:s.result==='failure'&&outcome?.output&&!outcome.nested?failureExcerpt(outcome.output,640):undefined,
      nested:outcome?.nested||undefined,packageName:call?.diagnostic?.packageName,
      signal:s.signal,verdict:s.verdict,criterion:s.criterion,
      status:s.status,observable:observed.has(s.id)||undefined,transport:s.transport,pending:s.pending,forbidden:call?.forbidden||undefined,
      effect:view.steps[i].effect==='unknown'?undefined:view.steps[i].effect,
      target:call?.start?targets.get(call.objective):undefined,requested:call?.explicit||call?.requestedTest||undefined,
      importer:call?.diagnostic?.skillImporter?'Skill':undefined};
  });
  // Surface a bounded index even when the raw event block needs truncation.
  const currentOnly=[...configuration].filter(([,leads])=>leads.length)
    .sort((a,b)=>Number(b[1].some(l=>l.relation==='coverage'))-Number(a[1].some(l=>l.relation==='coverage')))
    .slice(0,8).map(([step,leads])=>({step,leads}));
  const selected=steps.find(s=>s.id===target?.step);
  const objective=view.calls.find(c=>c.step.id===target?.step)?.objective;
  const source=inspection.index.find(a=>a.source===target?.source&&a.steps.includes(target!.step));
  const order=target?.order;
  const narrower=order?.narrowerWrapperSuccess?.step;
  const comparable=order&&source?.version===order.currentVersion&&
    (!narrower||steps.some(s=>s.id===narrower&&s.result==='success'))?order:undefined;
  const focus=target&&selected&&{
    reason:target.reason,step:target.step,matchingSymptomTasks:target.tasks,
    orderedReceipts:comparable,
    currentOnly:source&&{source:source.source,version:source.version,
      section:source.sections.find(s=>!comparable||s.from<=comparable.currentLine&&s.to>=comparable.currentLine)?.id},
    sameExecutionRecoveries:input.goal.recovery.filter(r=>r.failed.includes(target.step)).flatMap(r=>r.recovered).slice(0,8),
    sameExecutionSuccesses:view.calls.filter(c=>objective&&c.objective===objective&&
      c.step.result==='success'&&!c.progress&&!c.scriptError&&c.step.id!==target.step).slice(-4).map(c=>c.step.id),
    unresolved:comparable?['stage prerequisites','later verification scope','time to first diagnostic','historical implementation']:
      selected.reportedScriptError?['failing child versus completed siblings','working directory','current implementation link']:
      ['recovery or counterexample','current safeguard','historical implementation']
  };
  const data={execution:view.execution,focus,harness:inspection.index,harnessPartial:inspection.partial,currentOnly:Buffer.byteLength(JSON.stringify(currentOnly))<=8192?currentOnly:undefined,goal:input.goal,outcome:input.outcome,steps,anchors:input.anchors,
    layers:input.layers,defects:input.defects,gaps:input.gaps,outcomeCandidates:input.outcomeCandidates};
  // Keep the whole trajectory when it fits. For very long runs, preserve the
  // investigation targets before filling remaining space in chronological order.
  const important=new Set([narrower,...focus?.sameExecutionSuccesses??[],input.goal.answer?.step,input.goal.boundary,...currentOnly.map(c=>c.step),...input.outcomeCandidates,...input.anchors.map(a=>a.id),
    ...inspection.index.flatMap(asset=>asset.steps),...input.goal.requirements.flatMap(r=>r.steps),...input.goal.recovery.flatMap(r=>[...r.failed,...r.recovered])]);
  const priority=(s:typeof steps[number])=>s.id===target?.step||s.id===narrower?-1:important.has(s.id)?0:
    s.result==='failure'||s.reportedProgress||s.verdict||s.forbidden||s.signal||s.effect?1:2;
  // Keep the chronology and inspectable IDs. Long successful operations
  // outside the question need no repeated command, directory or transport text.
  const compact=!!focus&&Buffer.byteLength(JSON.stringify(data))>48*1024;
  if(compact){
    for(const s of steps){
      if(priority(s)!==2||s.result!=='success'||s.requested||s.forbidden||s.reportedScriptError)continue;
      s.command=s.command&&excerpt(s.command,80);
      s.directory=undefined;
      s.transport=undefined;
    }
    data.gaps=[...data.gaps,'ROUTINE_STEP_EXCERPTS'];
  }
  let remaining=(focus?56:108)*1024-Buffer.byteLength(JSON.stringify({...data,steps:[]}));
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
  for(const [id,raw] of inspection.blocks)blocks.set(id,raw);
  return {data:{...data,omittedSteps:steps.length-data.steps.length},blocks,inspection,contract:investigationContract(view)};
}

export function hostEvidence(pack:ReturnType<typeof investigation>){
  const materials:Record<string,string>={};
  let bytes=0;
  const visible=new Set([...pack.inspection.blocks.keys(),...pack.data.steps.map(s=>s.id)]);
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

// Only repair representation errors once. A mismatch of identity, missing
// evidence, repeated read or contradictory attribution is a terminal outcome.
export function inquiryLimit(reason:string|undefined){
  return reason==='TOKEN_LIMIT'||reason==='TURN_LIMIT'||reason==='USAGE_UNKNOWN'||reason==='EVIDENCE_LIMIT';
}

function correction(log:Investigation,usage:SessionUsage,maxTurns:number,limit?:number){
  const reason=log.stop;
  if(!reason||inquiryLimit(reason)||reason==='DEADLINE')return;
  log.firstRejection??=reason;
  if(log.corrections||log.turns>=maxTurns||
    !['INVALID_JSON','INVALID_ENVELOPE','INVALID_FORMAT','INVALID_STEP_REFERENCE','INVALID_INSPECTION',
      'INVALID_OPPORTUNITY'].includes(reason))return;
  if(limit!==undefined&&(usage.status!=='observed'||usage.total===undefined||usage.total>=limit))return;
  log.corrections=1;
  delete log.stop;
  return reason;
}

// The provider counts the whole thread on each turn, including cached
// context. Estimate room at the latest marginal cost. Only measured use
// stops dispatch, and the final reply can cross the configured threshold.
export function remainingTurns(maxTurns:number,turns:number,total?:number,previous=0,limit?:number){
  const left=maxTurns-turns;
  if(limit===undefined||total===undefined||total<=previous)return left;
  return Math.min(left,Math.max(1,Math.floor((limit-total)/(total-previous))));
}

export function inquiryLoop(blocks:Map<string,string>,log:Investigation,maxTurns:number,limit?:number){
  let previous=0;
  function remaining(usage:SessionUsage){
    const turns=remainingTurns(maxTurns,log.turns,usage.total,previous,limit);
    previous=usage.total??0;
    return turns;
  }
  function repair(usage:SessionUsage){
    const validationError=correction(log,usage,maxTurns,limit);
    if(validationError)return {validationError,remainingTurns:remaining(usage)};
  }
  function advance(value:unknown,usage:SessionUsage){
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
    return {evidence:JSON.parse(raw),remainingTurns:remaining(usage)};
  }
  return Object.assign(advance,{repair});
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
