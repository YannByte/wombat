import {completedItems,projectItems,scriptAnchor,userInput} from './completed-items.js';
import {historyResult,receipt} from './history-result.js';
import type {Observation,ExecutionRecord} from '@wombat/workspace';
import {historySource,type Row} from '@wombat/agent-support';
import {parse as parseScript} from 'acorn';
import {invalid,requireProject,row,sessionRoot,taskSource,turns} from '@wombat/agent-support';

function userText(p:Row){
  if(p.role!=='user'||p.type!=='message'||!Array.isArray(p.content))return;
  const text=p.content.flatMap(part=>{
    const item=row(part);
    if(item.type!=='input_text'||typeof item.text!=='string')return [];
    const value=userInput(item.text.trim());
    return value?[value]:[];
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

// Parse syntax, never evaluate archived source. Accept one direct wrapper
// with literal, flat options. Extra statements and computed data stay unknown.
function delegated(input:unknown) {
  if(typeof input!=='string'||input.length>32768)return;
  try {
    const {body}=parseScript(input,{ecmaVersion:'latest',sourceType:'module'});
    const statement=body[0];
    if(body.length!==1||statement.type!=='ExpressionStatement')return;
    const outer=statement.expression;
    if(outer.type!=='CallExpression'||outer.callee.type!=='Identifier'||outer.callee.name!=='text'||
      outer.arguments.length!==1||outer.arguments[0].type!=='AwaitExpression')return;
    const call=outer.arguments[0].argument;
    if(call.type!=='CallExpression'||call.callee.type!=='MemberExpression'||call.callee.computed||
      call.callee.object.type!=='Identifier'||call.callee.object.name!=='tools'||
      call.callee.property.type!=='Identifier'||call.arguments.length!==1||
      call.arguments[0].type!=='ObjectExpression')return;
    const name=call.callee.property.name;
    if(name!=='exec_command'&&name!=='write_stdin')return;
    const args:Row=Object.create(null);
    for(const prop of call.arguments[0].properties){
      if(prop.type!=='Property'||prop.computed||prop.kind!=='init'||prop.method||prop.shorthand)return;
      const key=prop.key.type==='Identifier'?prop.key.name:prop.key.type==='Literal'?prop.key.value:null;
      if(typeof key!=='string'||key==='__proto__'||key==='command'||Object.hasOwn(args,key))return;
      const v=prop.value;
      if(v.type==='Literal'&&(v.value===null||typeof v.value==='boolean'||typeof v.value==='string'||
        typeof v.value==='number'&&Number.isFinite(v.value)))args[key]=v.value;
      else if(v.type==='TemplateLiteral'&&!v.expressions.length&&v.quasis[0].value.cooked!=null)
        args[key]=v.quasis[0].value.cooked;
      else if(v.type==='UnaryExpression'&&v.operator==='-'&&v.argument.type==='Literal'&&typeof v.argument.value==='number')
        args[key]=-v.argument.value;
      else return;
    }
    if(name==='exec_command'&&typeof args.cmd==='string'&&args.cmd.trim()&&
        (args.workdir===undefined||typeof args.workdir==='string'))return {name,args};
    if(name==='write_stdin'&&Number.isSafeInteger(args.session_id)&&(args.chars===undefined||args.chars===''))return {name,args};
  } catch(error) {
    if(!(error instanceof SyntaxError||error instanceof RangeError))throw error;
  }
}

function projectTurn(events:Row[],offset=0):Observation[] {
  const ignored=duplicates(events);
  // A poll is a continuation only when the native session identifier has a unique owner.
  const running=new Map<string,string|null>(),polls=new Map<string,{owner:string;key:string}>();
  const commands=new Map<string,string>();
  const opaque=new Set<string>();
  const multipart=new Map<string,string>();
  function decode(thread:string|undefined,call:string|undefined,value:unknown){
    // A file reader may be displaying a saved tool response. Its stdout is not a new invocation.
    const command=commands.get(JSON.stringify([thread,call]));
    const display=!!command&&/^\s*(?:[\w./-]+\/)?(?:cat|echo|printf|head|tail|less|sed|rg|grep|jq)(?:\s|$)/.test(command);
    return historyResult(value,display);
  }
  const observations=events.flatMap((event,index):Observation[]=>{
    const p=row(event.payload),kind=String(p.type);
    const time=Date.parse(String(event.timestamp));
    const base={location:String(index+offset+1),time:Number.isFinite(time)?time:undefined,
      call:str(p.call_id),thread:str(p.thread_id),step:str(p.step_id)};
    if(event.type==='event_msg'){
      if(kind==='task_started'||kind==='task_complete'||kind==='turn_aborted')return [{...base,phase:'update'}];
      if(kind==='user_message'){
        const text=userInput(str(p.message)??'');
        return text?[{...base,phase:'context',text}]:[];
      }
      if(kind==='agent_message') return [{...base,phase:p.phase==='commentary'?'update':'submission',text:str(p.message)}];
      if(kind==='mcp_tool_call_begin')return [{...base,phase:'start',name:str(p.tool)}];
      if(kind==='mcp_tool_call_end')return [{...base,phase:'result',...historyResult(row(p.result).Ok??p.result)}];
      if(kind==='exec_command_begin'||kind==='patch_apply_begin'){
        const command=Array.isArray(p.command)?p.command.includes('-lc')||p.command.includes('-c')?str(p.command.at(-1)):p.command.join(' '):str(p.command);
        if(command&&base.call)commands.set(JSON.stringify([base.thread,base.call]),command);
        return [{...base,phase:'start',command,directory:str(p.cwd)}];
      }
      if(kind==='exec_command_end'||kind==='patch_apply_end') {
        const duration=row(p.duration);
        const ms=Number(duration.secs)*1000+Math.floor(Number(duration.nanos)/1e6);
        const result=decode(base.thread,base.call,p);
        return [{...base,phase:'result',...result,
          durationMs:result.durationMs??(Number.isSafeInteger(ms)&&ms>=0?ms:undefined)}];
      }
    }
    if(event.type==='turn_context')return [{...base,phase:'update',directory:str(p.cwd)}];
    if(event.type!=='response_item') return [];
    const goal=!ignored.has(event)&&userText(p);
    if(goal)return [{...base,phase:'context',text:goal}];
    if(kind==='message'&&p.role==='assistant'&&(p.phase==='final_answer'||p.phase==='commentary')){
      const text=Array.isArray(p.content)?p.content.map(row).filter(part=>part.type==='output_text')
        .map(part=>str(part.text)).filter(Boolean).join('\n'):undefined;
      return [{...base,phase:p.phase==='final_answer'?'submission':'update',text:text||undefined}];
    }
    if(kind==='function_call'||kind==='custom_tool_call') {
      const wrapper=kind==='custom_tool_call'&&p.name==='exec';
      const inner=wrapper?delegated(p.input):undefined;
      const name=inner?.name??str(p.name);
      const keyId=JSON.stringify([base.thread,base.call]);
      if(wrapper&&!inner||multipart.has(keyId))opaque.add(keyId);
      let args=inner?.args??row(p.arguments);
      if(!wrapper&&typeof p.arguments==='string') try {args=row(JSON.parse(p.arguments));} catch { /* Incomplete arguments stay unknown. */ }
      if(name==='write_stdin'&&base.call&&Number.isSafeInteger(args.session_id)&&(args.chars===undefined||args.chars==='')){
        const key=JSON.stringify([base.thread,String(args.session_id)]);
        const owner=running.get(key);
        if(owner){
          multipart.set(keyId,wrapper?'custom_tool_call_output':'function_call_output');
          polls.set(JSON.stringify([base.thread,base.call]),{owner,key});
          return [{...base,call:owner,phase:'update'}];
        }
      }
      const command=str(args.cmd??args.command);
      if(name==='exec_command'&&command&&base.call)multipart.set(keyId,wrapper?'custom_tool_call_output':'function_call_output');
      if(command&&base.call)commands.set(JSON.stringify([base.thread,base.call]),command);
      // The actual tool request is observable. The model's hidden input is not.
      const message=name==='exec_command'?command:name==='send_input'?str(args.message):undefined;
      // Preserve the literal input for inspection even when no unique child command can be established.
      const text=kind==='custom_tool_call'?str(p.input):str(p.arguments);
      return [{...base,phase:'request',eventType:'ToolCallEvent',name,command,directory:str(args.workdir),text,
        ...message&&message.length<=8000?{request:{message}}:{}}];
    }
    if(kind==='function_call_output'||kind==='custom_tool_call_output'){
      const poll=polls.get(JSON.stringify([base.thread,base.call]));
      const call=poll?.owner??base.call;
      const keyId=JSON.stringify([base.thread,base.call]);
      if(opaque.has(keyId)||Array.isArray(p.output)&&p.output.some(v=>row(v).type==='input_text')&&multipart.get(keyId)!==kind){
        // An opaque receipt is inspectable, but contributes no command result or exit code.
        return [{...base,phase:'response',output:str(p.output)??JSON.stringify(p.output)}];
      }
      const result=decode(base.thread,call,p.output);
      if(call&&result.acknowledgement){
        const session=str(p.output)?.match(/Process running with session ID (\d+)/)?.[1]??row(receipt(p.output)).session_id;
        if(session!=null&&/^\d+$/.test(String(session))){
          const key=JSON.stringify([base.thread,String(session)]);
          running.set(key,running.has(key)&&running.get(key)!==call?null:call);
        }
      }else if(poll)running.delete(poll.key);
      return [{...base,call,phase:'response',...result}];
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
    // A successful wrapper and its child failure describe two different levels.
    const inner=group.filter(e=>e.nested);
    if(inner.length&&inner.every(e=>e.transport==='success')&&requests.length<=1&&starts.length<=1){
      for(const e of group)if(!e.nested&&e.exit===0){e.transport='success';delete e.exit;}
    }
    if(starts.length!==1||ends.length!==1||requests.length!==1)continue;
    const [start]=starts,[end]=ends;
    if(!start.directory||!start.command||Number(start.location)>=Number(end.location)||
        requests.some(e=>e.name!=='exec_command'||e.command!==start.command||Number(e.location)>=Number(start.location))||
        group.some(e=>e.exit!==undefined&&e.exit!==end.exit))continue;
    const payload=row(events[Number(end.location)-offset-1].payload);
    if(payload.type!=='exec_command_end'||typeof payload.stdout!=='string'||!Number.isSafeInteger(end.exit))continue;
    if(!end.nested&&(payload.cwd===undefined||payload.cwd===start.directory))
      end.anchor=scriptAnchor(start.directory,start.command,payload.stdout,end.exit);
  }
  return observations;
}
function isDelegated(header:Row){
  const source=row(header.source);
  return !!(header.wombat_trial||header.trial_id||header.source==='wombat'||source.subagent||source.subAgent);
}
function completed(rows:Row[],project:string,skip:(reason:string)=>void) {
  const header=row(rows[0].payload);
  const records:Omit<ExecutionRecord,'version'|'reference'>[]=[];
  if(isDelegated(header)) {
    skip('TRIAL_OR_SUBAGENT');return records;
  }
  if(typeof header.id!=='string') invalid();
  requireProject(header.cwd,project);
  const items=completedItems(rows,header.id,skip);
  const goals=new Map<string,string>();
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
    const turn=rows.slice(first,index+1);
    const turnId=task??end;
    const root=str(p.root_turn_id)??turnId;
    const native=turnId&&items.get(turnId);
    const gaps=new Set(['REQUEST_COVERAGE_UNKNOWN','ACCEPTANCE_UNKNOWN']);
    let events:Observation[];
    if(native&&native.length){
      events=projectItems(native,gaps);
      // A native execution covers its wrapper, polls and mirrored raw output.
      const hasCommand=native.some(e=>row(row(e.payload).item).type==='CommandExecution');
      const hasUser=events.some(e=>e.phase==='context'),hasAnswer=events.some(e=>e.phase==='submission');
      if(!hasCommand||!hasUser||!hasAnswer){
        for(const e of projectTurn(turn,first)){
          if(e.phase==='context'?!hasUser:e.phase==='submission'?!hasAnswer:!hasCommand&&!!e.call){
            const nativeLine=turn[Number(e.location)-first-1]?.nativeLine;
            events.push({...e,location:String(nativeLine??e.location)});
          }
        }
      }
      events.push({phase:'update',location:String(rows[first].nativeLine),name:'task_started'},
        {phase:'update',location:String(event.nativeLine),name:String(p.type)});
      events.sort((a,b)=>a.location.localeCompare(b.location,'en',{numeric:true}));
    }else events=projectTurn(turn,first);
    // Last invocation usage is not the cumulative session total. Deduplicate mirrored records.
    const samples=new Map<string,number>();
    for(const event of turn){
      const payload=row(event.payload);
      if(event.type!=='event_msg'||payload.type!=='token_count')continue;
      const info=row(payload.info),tokens=row(info.last_token_usage).total_tokens;
      if(Number.isSafeInteger(tokens)&&Number(tokens)>=0)
        samples.set(JSON.stringify(info.total_token_usage??event),Number(tokens));
    }
    const total=[...samples.values()].reduce((a,b)=>a+b,0);
    const request=events.find(e=>e.phase==='context')?.text;
    if(turnId&&request)goals.set(turnId,request);
    const goal=request??(root&&goals.get(root));
    if(!goal&&!events.some(e=>e.command||e.effect)){skip('GOAL_UNKNOWN');continue;}
    if(!goal)gaps.add('GOAL_UNKNOWN');
    else if(!request)gaps.add('CONTINUED_TASK');
    records.push({id:JSON.stringify([header.id,task??end??first]),taskId:JSON.stringify([header.id,str(p.root_turn_id)??task??end??first]),
      conditions:str(header.cli_version),goal:goal??'',events,ended,turnTokens:samples.size&&Number.isSafeInteger(total)?total:undefined,
      outcome:p.type==='task_complete'?'completed':'aborted',gaps:[...gaps]});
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
    if(isDelegated(header))return [];
    return parse(rows,project);
  },projectTurn,rows=>row(rows[0].payload).id,completed,undefined,undefined,(event,line,project)=>{
    const p=row(event.payload);
    if(line===1){
      if(event.type!=='session_meta')invalid();
      requireProject(p.cwd,project);
      return isDelegated(p)?'stop':true;
    }
    if(event.type==='session_meta')invalid();
    if(event.type==='turn_context')return true;
    if(event.type==='event_msg'){
      if(p.type==='item_completed')return ['CommandExecution','UserMessage','AgentMessage','McpToolCall','FileChange'].includes(String(row(p.item).type));
      return ['task_started','task_complete','turn_aborted','user_message','agent_message','token_count','exec_command_begin',
        'exec_command_end','patch_apply_begin','patch_apply_end','mcp_tool_call_begin','mcp_tool_call_end'].includes(String(p.type));
    }
    return event.type==='response_item'&&['message','function_call','function_call_output','custom_tool_call','custom_tool_call_output'].includes(String(p.type));
  },{archive:sessionRoot('CODEX_HOME','.codex','archived_sessions'),zstd:true}),
};
