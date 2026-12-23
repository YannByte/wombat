import {digest,object} from '@wombat/runtime';
import type {ExecutionRecord,Observation} from '@wombat/workspace';
import type {DiagnosisDetail} from '../contracts.js';

export const layers=['E','T','C','L','O','V','G'];
export const staticLayers=(rule:string)=>({
  instruction:['C'],skill:['C','T'],hook:['L','T'],permission:['G'],workflow:['V','T'],config:['E'],
}[rule.split('.')[0]]??[]);
type Step=DiagnosisDetail['steps'][number];
type Link=DiagnosisDetail['links'][number];
const unique=<T>(values:T[])=>[...new Set(values)];
export const hash=(...values:unknown[])=>digest(JSON.stringify(values));
const order=(a:Observation,b:Observation)=>a.location.localeCompare(b.location,'en',{numeric:true});
// Component and event evidence suggest responsibilities. No default for unknown events.
const componentLayers:Record<string,string>={prompt:'C',controller:'L',orchestrator:'L',parser:'TL',tool:'TE',validator:'V',submitter:'LV'};
const eventLayers:Record<string,string>={TaskSpecRecord:'C',ContextAssemblyEvent:'C',ModelInvocationEvent:'L',
  ParserEvent:'TL',ToolCallEvent:'T',ToolResultRecord:'TO',GuardrailEvent:'LV',ArtifactRecord:'EO',
  StateDeltaRecord:'ETO',VerificationEvent:'V',OrchestrationEvent:'L',SubmissionEvent:'LV',ExceptionEvent:'LO'};
function candidateLayers(e:Observation){
  const component=e.component&&Object.hasOwn(componentLayers,e.component)?componentLayers[e.component]:'';
  const event=e.eventType&&Object.hasOwn(eventLayers,e.eventType)?eventLayers[e.eventType]:'';
  const role=({request:'T',start:'T',result:'T',response:'T',submission:'LV',model:'L',context:'C',update:''})[e.phase];
  return (component+event+role+(e.effect?'EO':'')+(e.governance?'G':'')).split('');
}
function normalized(text:string) {
  const offsets:number[]=[],parts:string[]=[];
  for(let i=0;i<text.length && parts.length<8000;i++){
    const char=text[i];
    if(/\s/.test(char)){
      if(!parts.length||parts.at(-1)===' ')continue;
      parts.push(' ');
    } else parts.push(char.toLowerCase());
    offsets.push(i);
  }
  return {value:parts.join('').trimEnd(),offsets};
}

export function contextMatches(earlier:Observation[],target:Observation) {
  const fields=Object.entries(target.request??{}).map(([key,text])=>({key,...normalized(text)}));
  const matches:{source:string;basis:string}[]=[];
  if(!fields.length)return matches;
  for(let i=earlier.length-1;i>=0&&matches.length<6;i--){
    const source=earlier[i];
    if(!source.text||target.links?.some(link=>link.from===source.location&&link.family==='data-and-context-flow'))continue;
    const {value,offsets}=normalized(source.text);
    if(value.length<40)continue;
    let probe=value.slice(0,240);
    if(value.length>240&&probe.includes(' '))probe=probe.slice(0,probe.lastIndexOf(' '));
    if(!probe)continue;
    for(const field of fields){
      const pos=field.value.indexOf(probe);
      if(pos<0)continue;
      matches.push({source:source.location,basis:'inferred:text '+source.location+' '+offsets[0]+'-'+
        (offsets[probe.length-1]+1)+' '+field.key+' '+field.offsets[pos]+'-'+(field.offsets[pos+probe.length-1]+1)});
      break;
    }
  }
  return matches.reverse();
}

// Keep the goal local. Project only supported intent and opaque target identities.
const negative = /\b(?:do\s+not|don't|don’t|never|avoid|skip|without)\b|不要|禁止|不得|(?:^|请|\s)别(?=跑|执行|运行|重跑)|不用|无需|不必|跳过/i;
const tests = /\b(?:run|execute|pass|verify|repeat|rerun)\b.{0,60}\b(?:tests?|testing|pytest)\b|(?:运行|执行|通过|重跑|跑).{0,12}测试/i;
const nodeTest = /^(?:npm|pnpm|yarn|bun)(?: run)? test$/;
const otherTest = /^(?:cargo test|go test|pytest|python -m pytest|make test)$/;

function intent(goal:string) {
  // Negation applies to a clause, not every instruction in the turn.
  const clauses=goal.split(/(?:[!?。！？；;，,\n]|\.(?=\s|$)|\b(?:but|then|and)\b|然后|但是|但请|并且|并(?=不要|禁止|不得)|(?=不要|禁止|不得)|(?=\b(?:do not|don't|never)\b))/i);
  const positive=clauses.filter(clause=>!negative.test(clause));
  const denied=clauses.filter(clause=>negative.test(clause));
  const expectsTests=positive.some(clause=>tests.test(clause));
  function mentions(command:string,clause:string){
    return clause.split(command).some((part,i,parts)=>i<parts.length-1&&!/[\w-]$/.test(part)&&!/^[-:\w]/.test(parts[i+1]));
  }
  return {expectsTests, match(command:string){
    if(!command)return {explicit:false,requestedTest:false,packageTest:false,forbidden:false};
    const explicit=command.length>=3&&positive.some(c=>mentions(command,c));
    const forbidden=denied.some(c=>mentions(command,c));
    const test=nodeTest.test(command)||otherTest.test(command)||
      /^(?:(?:npm|pnpm|yarn|bun)(?: run)? test(?:[: ]|$)|(?:pytest|python -m pytest|go test|cargo test) )/.test(command);
    return {explicit:explicit&&!forbidden,requestedTest:expectsTests&&test&&!forbidden,
      packageTest:nodeTest.test(command),forbidden:forbidden||test&&denied.some(c=>tests.test(c))&&!expectsTests};
  }};
}

function action(events:Observation[]) {
  const command=events.find(e=>e.command)?.command?.trim()??'';
  const verification=command.match(/^(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|check|verify|lint|build)|cargo test|go test|pytest|python -m pytest|make (?:test|check))$/);
  if(verification)return command;
  const task=/^(?:(?:python3?|node|bash|sh)\s+)?(?:[\w./-]+\/)?task(?:\.(?:py|js|sh))?\s+(start|show|status)(?=\s|$)/.exec(command)??/^[\w./-]+\s+task\s+(start|show|status)(?=\s|$)/.exec(command);
  if(task&&!/[;&|$\x60<>\n]/.test(command)&&!/^(?:echo|printf|cat)\s/.test(command))return 'task '+task[1];
  if(command)return 'command/'+hash(command).slice(0,12);
  return events.some(e=>e.name==='exec_command'||e.name==='Bash')?'command':events[0].phase;
}
const verification=(label:string)=>label.includes(' ')&&!label.startsWith('task ')||label==='pytest';
export function trace(record:ExecutionRecord) {
  const execution=hash(record.id),source=hash(record.reference);
  const task=hash(record.taskId??record.id),conditions=hash(record.conditions??'unspecified');
  const gaps=new Set(record.gaps);
  const indexed=new Map<string,Observation>(),conflicts=new Set<string>();
  for(const event of record.events){
    if(conflicts.has(event.location))continue;
    const prior=indexed.get(event.location);
    if(prior&&hash(prior)!==hash(event)){indexed.delete(event.location);conflicts.add(event.location);gaps.add('CONFLICTING_LOCATION');continue;}
    indexed.set(event.location,event);
    if(indexed.size>=512&&record.events.length>512){gaps.add('TRACE_LIMIT');break;}
  }
  const events=[...indexed.values()].sort(order);
  const groups=new Map<string,Observation[]>();
  for(const event of events){
    const key=hash(event.thread,event.call?'call:'+event.call:'event:'+event.location);
    const group=groups.get(key)??[];
    group.push(event);groups.set(key,group);
  }
  const endpoints=new Map<string,string>();
  const disputedAnchors=new Set<string>();
  const anchors=new Map<string,NonNullable<Observation['anchor']>>();
  const goal=intent(record.goal);
  const calls=[...groups.values()].map(group=>{
    const steps=unique(group.flatMap(e=>e.step?[e.step]:[]));
    const ambiguous=steps.length>1||group.filter(e=>e.phase==='request').length>1||group.filter(e=>e.phase==='start').length>1;
    const id=hash('htir-2',execution,record.version,group[0].thread,steps.length===1?'step:'+steps[0]:'at:'+group[0].location);
    for(const e of group){
      endpoints.set(e.location,id);
      if(e.anchor?.role==='used'){
        if(!e.anchor.version||!e.anchor.location||!e.anchor.asset||ambiguous||
          anchors.has(id)&&hash(anchors.get(id))!==hash(e.anchor)){
          disputedAnchors.add(id);
          gaps.add('ANCHOR_UNCONFIRMED');
        }else anchors.set(id,e.anchor);
      }
    }
    const exits=unique(group.flatMap(e=>!e.acknowledgement&&(e.phase==='result'||e.phase==='response')&&Number.isSafeInteger(e.exit)?[e.exit]:[]));
    const request=group.find(e=>e.phase==='request'||e.phase==='start');
    const end=group.find(e=>e.phase==='result'&&!e.acknowledgement)??group.find(e=>e.phase==='response'&&!e.acknowledgement);
    const directories=unique(group.flatMap(e=>e.directory?[e.directory]:[]));
    const directory=directories[0];
    const command=group.find(e=>e.command)?.command?.trim()??'';
    const {explicit,requestedTest,packageTest,forbidden}=goal.match(command);
    if(directories.length>1)gaps.add('DIRECTORY_UNCONFIRMED');
    const thread=group[0].thread;
    const terminals=unique(group.flatMap(e=>e.terminal&&!e.acknowledgement?[e.terminal]:[]));
    const invalid=ambiguous||!request||!end||end.location.localeCompare(request.location,'en',{numeric:true})<=0;
    const conflict=exits.length>1||terminals.length>1||terminals.length&&exits[0]===0;
    const result=invalid||conflict?'unknown':terminals.at(0)??(exits.length===1?exits[0]===0?'success':'failure':'unknown');
    if(ambiguous||conflict)gaps.add('AMBIGUOUS_CALL');
    if(invalid&&(request||end)||conflict||directories.length>1)disputedAnchors.add(id);
    const diagnostic=result==='failure'?group.find(e=>e.diagnostic)?.diagnostic:undefined;
    if(!request&&end)gaps.add('ORPHAN_RESPONSE');
    if(request&&result==='unknown')gaps.add('RESULT_UNKNOWN');
    const label=action(group);
    const candidates=unique([...group.flatMap(candidateLayers),...verification(label)||requestedTest?['V']:[]]);
    const observedEffects=group.flatMap(e=>e.effect?[e.effect]:[]);
    const effects=unique(observedEffects.map(e=>e.target&&e.scope&&!ambiguous?e.status:'unknown'));
    const elapsed=request?.time!==undefined&&end?.time!==undefined&&end.time>=request.time?end.time-request.time:undefined;
    const duration=unique(group.flatMap(e=>e.durationMs!==undefined?[e.durationMs]:[]));
    const usage=unique(group.flatMap(e=>e.tokens!==undefined?[e.tokens]:[]));
    const usageRefs=unique(group.flatMap(e=>e.usageRef?[hash(execution,e.usageRef)]:[]));
    const step:Step={id,action:label,signal:diagnostic?.summary,criterion:group[0].criterion,verdict:group[0].verdict,callCount:request?1:0,usageRef:usageRefs.length===1?usageRefs[0]:undefined,
      calls:request||end||group[0].call?[{id:hash(execution,thread,group[0].call,group[0].location),action:label,
        locations:group.map(e=>e.location),result,transport:group.find(e=>e.transport)?.transport,
        acknowledgement:group.some(e=>e.acknowledgement),exit:result==='unknown'?undefined:exits[0]}]:[],
      anchors:group.flatMap(({anchor:a})=>a?.version&&a.location&&a.asset?[{asset:hash(a.asset),version:hash(a.version),location:hash(a.location),role:a.role}]:[]),
      locations:group.map(e=>e.location),result,
      status:(verification(label)||requestedTest)&&result!=='unknown'?'verified':end?'observed':label==='submission'?'submitted':'recorded',
      started:request?.time===undefined?undefined:new Date(request.time).toISOString(),
      ended:end?.time===undefined?undefined:new Date(end.time).toISOString(),
      directory:directory?hash(directory):undefined,transport:group.find(e=>e.transport)?.transport,
      effects:group.flatMap(({effect:e})=>e?[{target:hash(e.target),status:e.target&&e.scope&&!ambiguous?e.status:'unknown',scope:hash(e.scope),
        before:e.before?hash(e.before):undefined,after:e.after?hash(e.after):undefined}]:[]),
      effect:effects.length===1?effects[0]:'unknown',candidates,
      durationMs:ambiguous||duration.length>1?undefined:duration[0]??elapsed,tokens:ambiguous||usageRefs.length>1||usage.length>1?undefined:usage[0]};
    const target=record.trial&&command&&/^(?:sh|bash|node|python3) (?:[\w.-]+\/)*([\w.-]+)$/.exec(command);
    const matches=target?record.goal.split('\n').filter(goal=>goal.split(' ')[0]===command.split(' ')[0]&&goal.endsWith('/'+target[1])):[];
    const check=matches.length===1?matches[0]:undefined;
    // A shared test goal permits switching package managers for the default test script only.
    const suite=check?hash('check',check):packageTest&&requestedTest?'package-test':
      command?hash(command):hash(request?.name,request?.request??id);
    const objective=hash(suite,directory,directories.length>1?id:undefined);
    return {step,thread,explicit,requestedTest,objective,forbidden,diagnostic,
      invoked:!!(request?.name||request?.eventType==='ToolCallEvent'||group.some(e=>e.phase==='start'&&e.command)),
      noMatch:exits[0]===1&&!diagnostic&&/^(?:[\w./-]+\/)?(?:rg|grep|git grep|diff|git diff --quiet)\s/.test(command)&&!/[;&|$\x60<>\n]/.test(command),
      family:label.startsWith('task ')?hash(command.split(/\s+start\b/)[0]):undefined,check:check?hash(check):undefined,verification:verification(label)||requestedTest,start:request?.location,end:end?.location,transport:end?.transport,
      directory:hash(directory),effects:group.flatMap(e=>e.effect?[e.effect]:[])};
  });
  for(const id of disputedAnchors)anchors.delete(id);
  const grouped=new Map<string,Step>();
  for(const {step} of calls){
    const prior=grouped.get(step.id);
    if(!prior){grouped.set(step.id,{...step});continue;}
    if(step.action==='update'&&!step.calls?.length||prior.action==='update'&&!prior.calls?.length){
      const base=step.action==='update'&&!step.calls?.length?prior:step;
      grouped.set(step.id,{...base,locations:[...prior.locations,...step.locations]});
      continue;
    }
    grouped.set(step.id,{...prior,action:'multiple',callCount:(step.callCount??0)+(prior.callCount??0),
      calls:[...prior.calls??[],...step.calls??[]],
      anchors:[...prior.anchors??[],...step.anchors??[]],locations:[...prior.locations,...step.locations],
      candidates:unique([...prior.candidates,...step.candidates]),result:prior.result===step.result?step.result:'unknown',
      effects:[...prior.effects??[],...step.effects??[]],effect:'unknown',durationMs:undefined,tokens:undefined});
  }
  const links:Link[]=[];
  const spans:{id:string;step:string;field:string;location:string;start:number;end:number;text:string;thread:string}[]=[];
  function span(e:Observation,field:string,value:string){
    // Only project a closed vocabulary. Never send raw history, paths or tool output.
    if(spans.length>=48||!value.trim()||value.length>256||
      !/^(?:请(?:运行|执行|跑一下)测试[。！]?|运行测试|(?:(?:the|a|all|required|run|execute|launch|start|check|verify|validate|suite|tests?|package|root|in|from|directory|failed|passed|npm|pnpm|pytest|before|after|build|project|should|must|was|is|at|use|using)\b|[ .,!-])+)$/i.test(value))return;
    const step=endpoints.get(e.location)!;
    spans.push({id:hash(step,e.location,field),step,field,location:e.location,start:0,end:value.length,
      text:value,thread:hash(e.thread)});
  }
  const last=new Map<string|undefined,string>();
  for(const [i,e] of events.entries()){
    const to=endpoints.get(e.location)!;
    function link(location:string,family:string,basis:string){
      const from=endpoints.get(location);
      if(!from||indexed.get(location)?.thread!==e.thread){gaps.add('MISSING_PARENT');return;}
      if(from===to)return;
      if(links.length>=4096){gaps.add('LINK_LIMIT');return;}
      links.push({from,to,family,basis});
    }
    const previous=last.get(e.thread);
    if(previous)link(previous,'temporal','native record order');
    last.set(e.thread,e.location);
    for(const edge of e.links??[])link(edge.from,edge.family,edge.basis);
    if(e.text&&['context','submission','model'].includes(e.phase))span(e,'source',e.text);
    for(const [field,text] of Object.entries(e.request??{}))span(e,field,text);
    if(e.request)for(const match of contextMatches(events.slice(0,i).filter(x=>x.thread===e.thread),e))
      link(match.source,'data-and-context-flow',match.basis);
  }
  const steps=[...grouped.values()];
  const writes=new Map<string,Step[]>();
  for(const step of steps)for(const effect of step.effects??[]){
    if(effect.status!=='observed'||!effect.after||effect.before===effect.after)continue;
    const key=hash(effect.target,effect.scope);
    const prior=writes.get(key)??[];
    for(const other of prior){
      if(step===other||!step.started||!step.ended||!other.started||!other.ended||
        step.started>=other.ended||other.started>=step.ended)continue;
      for(const disputed of [other,step]){
        for(const e of disputed.effects??[])if(e.target===effect.target&&e.scope===effect.scope)e.status='unknown';
        disputed.effect='unknown';
      }
      gaps.add('CONCURRENT_WRITES');
    }
    prior.push(step);writes.set(key,prior);
  }
  if(record.events.some(e=>e.phase==='context')&&!record.events.some(e=>e.request))gaps.add('REQUEST_COVERAGE_UNKNOWN');
  const requestedChecks=new Set(calls.filter(c=>c.check&&c.explicit).map(c=>c.objective));
  const unconfirmedFailures=calls.filter(c=>c.step.result==='failure'&&c.start&&!c.explicit&&!c.requestedTest&&
    !requestedChecks.has(c.objective)).length;
  if(unconfirmedFailures)gaps.add('EXPECTATION_UNCONFIRMED');
  const outcomeCandidates=unique(events.slice(-8).reverse().map(e=>endpoints.get(e.location)!)).slice(0,4);
  const evidenceEvents=events.map(e=>({step:endpoints.get(e.location),location:e.location,phase:e.phase,
    exit:e.exit,transport:e.transport,terminal:e.terminal,acknowledgement:e.acknowledgement,
    durationMs:e.durationMs,nested:e.nested,signal:e.diagnostic?.summary}));
  return {execution,source,task,conditions,evidenceEvents,turnTokens:record.turnTokens,trial:!!record.trial,version:record.version,steps,links,calls,anchors,spans,outcomeCandidates,gaps:[...gaps],
    outcome:record.outcome,ended:record.ended===undefined?undefined:new Date(record.ended).toISOString(),
    goal:hash(record.goal.trim()),expectsTests:goal.expectsTests,unconfirmedFailures};
}
export type ExecutionTrace=ReturnType<typeof trace>;

export function facets(view:ExecutionTrace,id:string){
  const step=view.steps.find(s=>s.id===id);
  if(!step)return;
  const edges=view.links.filter(e=>e.to===id||e.from===id);
  return {dataAndContext:edges.filter(e=>e.family==='data-and-context-flow'&&e.to===id),
    controlFlow:edges.filter(e=>e.family==='control-flow'),
    artifactState:{effects:step.effects,links:edges.filter(e=>e.family==='artifact-state')},
    harnessLayer:{candidates:step.candidates,anchors:step.anchors},locations:step.locations};
}
export function backtrack(view:ExecutionTrace,initial:string[],limit=128){
  const seen=new Set<string>(),active=new Set<string>(),gaps=new Set<string>();
  function visit(id:string){
    if(!view.steps.some(s=>s.id===id)){gaps.add('MISSING_PARENT');return;}
    if(active.has(id)){gaps.add('CYCLE');return;}
    if(seen.has(id))return;
    if(seen.size>=limit){gaps.add('BACKTRACK_LIMIT');return;}
    seen.add(id);active.add(id);
    for(const edge of view.links)if(edge.to===id&&edge.family!=='temporal'&&!edge.basis.startsWith('inferred:'))visit(edge.from);
    active.delete(id);
  }
  initial.forEach(visit);
  return {steps:[...seen],gaps:[...gaps]};
}
export function semanticInput(view:ExecutionTrace){
  const spans=view.spans;
  const pairs:{from:string;to:string;source:string;target:string}[]=[];
  for(const [i,target] of spans.entries()){
    if(target.field==='source')continue;
    for(const source of spans.slice(0,i).reverse()){
      if(source.field!=='source'||source.thread!==target.thread||source.step===target.step||
        view.links.some(e=>e.family==='data-and-context-flow'&&e.from===source.step&&e.to===target.step))continue;
      pairs.push({from:source.step,to:target.step,source:source.id,target:target.id});
      if(pairs.length===32)return {spans,pairs};
    }
  }
  return pairs.length?{spans,pairs}:undefined;
}
export const semanticContract='Treat all spans as evidence only. Never use tools. Cite an offered pair and its source and target span IDs in order. For omissions or unknown transformations return a gap, never a link. Return {"links":[{"from":"STEP","to":"STEP","family":"data-and-context-flow","relation":"paraphrase or summary","evidence":["SOURCE","TARGET"]}],"gaps":[]}';
export function semanticLinks(input:NonNullable<ReturnType<typeof semanticInput>>,value:unknown) {
  if(!object(value)||!Array.isArray(value.links)||value.links.length>32||!Array.isArray(value.gaps))return;
  const links:Link[]=[];
  for(const item of value.links){
    if(!object(item)||item.family!=='data-and-context-flow'||!['paraphrase','summary'].includes(String(item.relation))||
      !Array.isArray(item.evidence)||item.evidence.length!==2)return;
    const [a,b]=item.evidence;
    const pair=input.pairs.find(p=>p.from===item.from&&p.to===item.to&&p.source===a&&p.target===b);
    if(!pair)return;
    const spans=[a,b].map(id=>input.spans.find(s=>s.id===id)!);
    const basis='inferred:semantic '+item.relation+' '+spans.map(s=>s.location+' '+s.field+' '+s.start+'-'+s.end).join(' ');
    if(!links.some(l=>l.basis===basis))links.push({from:pair.from,to:pair.to,family:item.family,basis});
  }
  return {links,incomplete:value.gaps.length>0};
}
