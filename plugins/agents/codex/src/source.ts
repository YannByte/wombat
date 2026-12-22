import {digest} from '@wombat/runtime';
import type {Observation,ExecutionRecord} from '@wombat/workspace';
import {historySource,type Row} from '@wombat/agent-support';
import {invalid,requireProject,row,sessionRoot,taskSource,turns} from '@wombat/agent-support';

function userText(p:Row){
  if(p.role!=='user'||p.type!=='message'||!Array.isArray(p.content))return;
  const text=p.content.flatMap(part=>{
    const item=row(part);
    if(item.type!=='input_text'||typeof item.text!=='string')return [];
    const value=item.text.trim();
    // Context injected by the client must never become a user goal.
    return !value||/^(?:# AGENTS\.md instructions|<[^>]+>)/i.test(value)?[]:[value];
  }).join('\n');
  return text||undefined;
}
// Dual-channel recordings can switch format between turns. Match only one copy
// of each prompt within its native turn, preserving subsequent instructions.
function duplicates(rows:Row[]){
  const ignored=new Set<Row>();
  let prompts=new Map<string,Row[]>(),messages=new Map<string,number>();
  for(const event of rows){
    const p=row(event.payload);
    if(event.type==='event_msg'&&['task_started','task_complete','turn_aborted'].includes(String(p.type))){
      prompts.clear();messages.clear();
    }
    if(event.type==='event_msg'&&p.type==='user_message'&&typeof p.message==='string'){
      const key=p.message.trim(),prior=prompts.get(key)?.shift();
      if(prior)ignored.add(prior);
      else messages.set(key,(messages.get(key)??0)+1);
    }
    const key=event.type==='response_item'&&userText(p);
    if(!key)continue;
    const count=messages.get(key)??0;
    if(count){ignored.add(event);messages.set(key,count-1);}
    else {const list=prompts.get(key)??[];list.push(event);prompts.set(key,list);}
  }
  return ignored;
}
function parse(rows:Row[],project:string){
  if (rows[0]?.type!=='session_meta') invalid();
  const header=row(rows[0].payload);
  if (!header.id) invalid();
  requireProject(header.cwd,project);
  const log=turns();
  const ignored=duplicates(rows);
  for (const event of rows.slice(1)) {
    const payload=row(event.payload);
    if (event.type==='session_meta') invalid();
    if (event.type==='turn_context') {
      if (payload.cwd) requireProject(payload.cwd,project);
      continue;
    }
    if (event.type==='event_msg' && payload.type==='task_started') log.end();
    if (event.type==='event_msg' && payload.type==='user_message') log.start(payload.message);
    if(!ignored.has(event)&&event.type==='response_item'){
      const prompt=userText(payload);
      if(prompt){log.start(prompt);log.add(event);}
    }
    if (event.type==='response_item' && (payload.role==='assistant'||[
      'function_call','function_call_output','custom_tool_call','custom_tool_call_output','web_search_call',
    ].includes(String(payload.type)))) log.add(event);
    if (event.type==='event_msg' && [
      'user_message','agent_message','exec_command_begin','exec_command_end','patch_apply_begin',
      'patch_apply_end','mcp_tool_call_begin','mcp_tool_call_end','task_complete','turn_aborted',
    ].includes(String(payload.type))) log.add(event);
    if (event.type==='event_msg' && (payload.type==='task_complete'||payload.type==='turn_aborted')) log.end();
  }
  return log.tasks;
}
const str=(value:unknown)=>typeof value==='string'?value:undefined;

function projectTurn(events:Row[],offset=0):Observation[] {
  const ignored=duplicates(events);
  const observations=events.flatMap((event,index):Observation[]=>{
    const p=row(event.payload),kind=String(p.type);
    const time=Date.parse(String(event.timestamp));
    const base={location:String(index+offset+1),time:Number.isFinite(time)?time:undefined,
      call:str(p.call_id),thread:str(p.thread_id),step:str(p.step_id)};
    if(event.type==='event_msg'){
      if(kind==='task_started'||kind==='task_complete'||kind==='turn_aborted')return [{...base,phase:'update'}];
      if(kind==='user_message') return [{...base,phase:'context',text:str(p.message)}];
      if(kind==='agent_message') return [{...base,phase:'submission',text:str(p.message)}];
      if(kind==='exec_command_begin'||kind==='patch_apply_begin')
        return [{...base,phase:'start',command:Array.isArray(p.command)?p.command.includes('-lc')||p.command.includes('-c')?str(p.command.at(-1)):p.command.join(' '):str(p.command),directory:str(p.cwd)}];
      if(kind==='exec_command_end'||kind==='patch_apply_end') {
        const duration=row(p.duration);
        const ms=Number(duration.secs)*1000+Math.floor(Number(duration.nanos)/1e6);
        return [{...base,phase:'result',exit:typeof p.exit_code==='number'?p.exit_code:undefined,
          durationMs:Number.isSafeInteger(ms)&&ms>=0?ms:undefined}];
      }
    }
    if(event.type==='turn_context')return [{...base,phase:'update',directory:str(p.cwd)}];
    if(event.type!=='response_item') return [];
    const goal=!ignored.has(event)&&userText(p);
    if(goal)return [{...base,phase:'context',text:goal}];
    if(kind==='message'&&p.role==='assistant'&&p.phase==='final_answer')return [{...base,phase:'submission'}];
    if(kind==='function_call'||kind==='custom_tool_call') {
      let args=row(p.arguments);
      if(typeof p.arguments==='string') try {args=row(JSON.parse(p.arguments));} catch { /* Incomplete arguments stay unknown. */ }
      const command=str(args.cmd??args.command);
      // The actual tool request is observable. The model's hidden input is not.
      const message=p.name==='exec_command'?command:p.name==='send_input'?str(args.message):undefined;
      return [{...base,phase:'request',name:str(p.name),command,directory:str(args.workdir),
        ...message&&message.length<=8000?{request:{message}}:{}}];
    }
    if(kind==='function_call_output'||kind==='custom_tool_call_output'){
      const output=str(p.output);
      const ack=!!output&&/^Chunk ID: [^\n]+\nWall time: [^\n]+\nProcess running with session ID /.test(output);
      const match=output?.match(/^(?:Chunk ID: [^\n]+\nWall time: [^\n]+\nProcess exited with code |Exit code: )(-?\d+)\n/);
      return [{...base,phase:'response',acknowledgement:ack,exit:match?Number(match[1]):undefined}];
    }
    return [];
  });
  // Match within one turn and thread only. A start without an invocation is not a model request.
  const calls=new Map<string,Observation[]>();
  for(const e of observations){
    if(!e.call)continue;
    const key=JSON.stringify([e.thread,e.call]);
    const group=calls.get(key)??[];
    group.push(e);calls.set(key,group);
  }
  for(const group of calls.values()){
    const starts=group.filter(e=>e.phase==='start'),ends=group.filter(e=>e.phase==='result');
    const requests=group.filter(e=>e.phase==='request');
    if(starts.length!==1||ends.length!==1||requests.length!==1)continue;
    const [start]=starts,[end]=ends;
    if(!start.directory||!start.command||Number(start.location)>=Number(end.location)||
        requests.some(e=>e.name!=='exec_command'||e.command!==start.command||Number(e.location)>=Number(start.location))||
        group.some(e=>e.exit!==undefined&&e.exit!==end.exit))continue;
    const payload=row(events[Number(end.location)-offset-1].payload);
    if(payload.type!=='exec_command_end'||typeof payload.stdout!=='string'||!Number.isSafeInteger(end.exit))continue;
    // Only the lifecycle body printed at launch is versioned, never the whole current manifest.
    const run=/^npm (?:run )?(test(?::[a-z0-9_-]+)?)$/.exec(start.command);
    const banner=/^\r?\n?> ([^\s]{1,160}) (test(?::[a-z0-9_-]+)?)\r?\n> ([^\r\n]{1,512})\r?\n/.exec(payload.stdout);
    if(!run||!banner||run[1]!==banner[2]||payload.cwd!==undefined&&payload.cwd!==start.directory)continue;
    const body=banner[3];
    const placeholder=body==='exit 1'||body==='echo "Error: no test specified" && exit 1';
    if(!placeholder||end.exit!==1||!/@[0-9]+[.][0-9]+[.][0-9]+$/.test(banner[1]))continue;
    end.anchor={asset:digest(JSON.stringify([start.directory,banner[1].split('@').slice(0,-1)])),
      version:digest(body),location:'scripts.'+run[1],role:'used',layers:['T','V'],
      mechanism:'Test entry exits without running tests'};
  }
  return observations;
}
function completed(rows:Row[],project:string,skip:(reason:string)=>void) {
  const header=row(rows[0].payload);
  const records:Omit<ExecutionRecord,'version'|'reference'>[]=[];
  if(header.wombat_trial||header.trial_id||header.source==='wombat'||row(header.source).subagent) {
    skip('TRIAL_OR_SUBAGENT');return records;
  }
  if(typeof header.id!=='string') invalid();
  requireProject(header.cwd,project);
  let start=-1,task:string|undefined;
  for(const [index,event] of rows.entries()){
    const p=row(event.payload);
    if(event.type!=='event_msg') continue;
    if(p.type==='task_started'){
      if(start>=0) skip('INCOMPLETE');
      start=index;task=str(p.turn_id??p.task_id);
    }
    if(p.type!=='task_complete'&&p.type!=='turn_aborted') continue;
    const end=str(p.turn_id??p.task_id);
    const ended=typeof event.timestamp==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(event.timestamp)?Date.parse(event.timestamp):NaN;
    const first=start;
    start=-1;
    if(first<0||task&&end&&task!==end||!Number.isFinite(ended)) {skip('BOUNDARIES_UNCONFIRMED');continue;}
    const events=projectTurn(rows.slice(first,index+1),first);
    const goal=events.find(e=>e.phase==='context')?.text;
    if(!goal){skip('GOAL_UNKNOWN');continue;}
    records.push({id:JSON.stringify([header.id,task??end??first]),taskId:JSON.stringify([header.id,str(p.root_turn_id)??task??end??first]),
      conditions:str(header.cli_version),goal,events,ended,
      outcome:p.type==='task_complete'?'completed':'aborted',gaps:['REQUEST_COVERAGE_UNKNOWN','ACCEPTANCE_UNKNOWN']});
  }
  if(start>=0) skip('ACTIVE');
  else if(!records.length)skip('BOUNDARIES_UNCONFIRMED');
  return records;
}

const root=sessionRoot('CODEX_HOME','.codex','sessions');
export const codexSource={
  ...taskSource('codex',root,parse),
  history:historySource(root,(rows,project)=>{
    const header=row(rows[0]?.payload);
    if(header.wombat_trial||header.trial_id||header.source==='wombat'||row(header.source).subagent)return [];
    return parse(rows,project);
  },projectTurn,rows=>row(rows[0].payload).id,completed),
};
