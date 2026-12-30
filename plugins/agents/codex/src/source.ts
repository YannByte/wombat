import {type Row} from '@wombat/agent-support';
import {invalid,requireProject,row,sessionRoot,taskSource,turns} from '@wombat/agent-support';

// Codex can prepend a browser snapshot to the user's own text in the same item.
function userInput(value:string){
  const body=value.replace(/^\s*<in-app-browser-context(?:\s[^>]*)?>[\s\S]*?<\/in-app-browser-context>\s*/,'');
  return body.trim()&&!/^(?:# AGENTS\.md instructions|<[^>]+>)/i.test(body.trimStart())?body:undefined;
}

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
const root=sessionRoot('CODEX_HOME','.codex','sessions');
export const codexSource=taskSource('codex',root,parse);
