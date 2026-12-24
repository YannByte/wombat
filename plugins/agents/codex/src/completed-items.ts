import {diagnostic} from './history-result.js';
import {fileURLToPath} from 'node:url';
import {digest} from '@wombat/runtime';
import {row,type Row} from '@wombat/agent-support';
import type {Observation} from '@wombat/workspace';

const str=(x:unknown)=>typeof x==='string'?x:undefined;
const instant=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<8640000000000000?x:undefined;
const location=(r:Row)=>Number(r.nativeLine);
const supported=new Set(['UserMessage','AgentMessage','CommandExecution','FileChange','McpToolCall']);

export function completedItems(rows:Row[],thread:string,skip:(reason:string)=>void){
  const turns=new Map<string,Row[]>();
  for(const event of rows){
    if(event.type!=='event_msg')continue;
    const payload=row(event.payload),item=row(payload.item);
    if(payload.type!=='item_completed'||!supported.has(String(item.type)))continue;
    if(payload.thread_id!==thread||typeof payload.turn_id!=='string'||!payload.turn_id){skip('ITEM_SCOPE_UNKNOWN');continue;}
    const group=turns.get(payload.turn_id)??[];
    group.push(event);
    turns.set(payload.turn_id,group);
  }
  return turns;
}

export function scriptAnchor(directory:string,command:string,stdout:string,exit?:number):Observation['anchor']{
  // Only the lifecycle body printed at launch is versioned, never the whole current manifest.
  const run=/^npm (?:run ([a-z0-9:_-]{1,100})|(test|start|stop|restart))$/.exec(command);
  const banner=/^\r?\n?> ([^\s]{1,160}) ([a-z0-9:_-]{1,100})\r?\n> ([^\r\n]{1,512})\r?\n/.exec(stdout);
  if(!run||!banner||(run[1]??run[2])!==banner[2])return;
  const body=banner[3];
  const placeholder=body==='exit 1'||body==='echo "Error: no test specified" && exit 1';
  if(exit===undefined||placeholder&&exit!==1||!/@[0-9]+[.][0-9]+[.][0-9]+$/.test(banner[1]))return;
  return {asset:digest(JSON.stringify([directory,banner[1].split('@').slice(0,-1)])),
    version:digest(body),location:'scripts.'+banner[2],role:'used',layers:['T','V'],
    effect:placeholder&&banner[2]==='test'?'suite_not_started':undefined,
    mechanism:placeholder&&banner[2]==='test'?'Test entry exits without running tests':undefined};
}

// Codex can prepend a browser snapshot to the user's own text in the same item.
export function userInput(value:string){
  const body=value.replace(/^\s*<in-app-browser-context(?:\s[^>]*)?>[\s\S]*?<\/in-app-browser-context>\s*/,'');
  return body.trim()&&!/^(?:# AGENTS\.md instructions|<[^>]+>)/i.test(body.trimStart())?body:undefined;
}

function directoryOf(value:unknown){
  const cwd=str(value);
  if(cwd?.startsWith('file:')){
    try{return fileURLToPath(cwd);}catch{return;}
  }
  return cwd;
}
function commandOf(value:unknown){
  if(!Array.isArray(value)||!value.length||value.some(v=>typeof v!=='string'))return;
  if(value.length===3&&/(?:^|\/)(?:bash|sh|zsh|fish|dash)$/.test(value[0])&&/^-(?:lc|c)$/.test(value[1]))return value[2] as string;
  return value.map((v:string)=>/^[\w./:@%+=,-]+$/.test(v)?v:JSON.stringify(v)).join(' ');
}

// The item binds the command to its own exit, not to a surrounding JS cell.
// Rows may arrive after the turn closes. Associate by thread and turn, never adjacency.
export function projectItems(items:Row[],gaps:Set<string>){
  const unique=new Map<string,Row>(),conflicts=new Set<string>();
  for(const event of items){
    const item=row(row(event.payload).item);
    const id=str(item.id);
    if(!id){gaps.add('ITEM_ID_UNKNOWN');continue;}
    const prior=unique.get(id);
    if(prior){
      if(JSON.stringify(row(prior.payload).item)!==JSON.stringify(item)){
        conflicts.add(id);gaps.add('CONFLICTING_ITEM');
      }
    }else unique.set(id,event);
  }
  const events:Observation[]=[];
  for(const [id,event] of unique){
    if(conflicts.has(id))continue;
    const p=row(event.payload),item=row(p.item),thread=str(p.thread_id);
    const at=String(location(event)),start=instant(p.started_at_ms),end=instant(p.completed_at_ms);
    const base={thread,location:at,time:end};
    if(item.type==='UserMessage'||item.type==='AgentMessage'){
      const text=Array.isArray(item.content)?item.content.map(row).filter(c=>c.type==='Text'||c.type==='text')
        .map(c=>str(c.text)).filter(Boolean).join('\n'):undefined;
      if(!text)continue;
      const user=item.type==='UserMessage';
      const body=user?userInput(text):text;
      if(body)events.push({...base,phase:user?'context':item.phase==='final_answer'?'submission':'update',text:body});
    }else if(item.type==='CommandExecution'){
      const command=commandOf(item.command),directory=directoryOf(item.cwd);
      const exit=typeof item.exit_code==='number'&&Number.isSafeInteger(item.exit_code)?item.exit_code:undefined;
      const status=item.status;
      const valid=command&&exit!==undefined&&(status==='completed'&&exit===0||status==='failed'&&exit!==0);
      const output=str(item.aggregated_output);
      const duration=row(item.duration);
      const ms=Number(duration.secs)*1000+Math.floor(Number(duration.nanos)/1e6);
      const durationMs=Number.isSafeInteger(ms)&&ms>=0?ms:start!==undefined&&end!==undefined&&end>=start?end-start:undefined;
      const terminal=exit===undefined?(status==='declined'?'blocked':status==='cancelled'?'cancelled':status==='timed_out'?'timeout':undefined):undefined;
      if(!valid&&!terminal)gaps.add('COMMAND_RESULT_UNCONFIRMED');
      if(!directory)gaps.add('DIRECTORY_UNCONFIRMED');
      const call={thread,call:id,name:'exec_command'};
      events.push({...call,phase:'request',location:at,time:start,eventType:'ToolCallEvent',command,directory,
        request:command&&command.length<=8000?{message:command}:undefined});
      events.push({...call,phase:'result',location:at+':result',time:end,eventType:'ToolResultRecord',terminal,
        output,exit:valid?exit:undefined,durationMs,
        anchor:valid&&directory&&command&&output?scriptAnchor(directory,command,output,exit):undefined,
        diagnostic:valid&&exit!==0?diagnostic(output??''):undefined});
    }else if(item.type==='FileChange'){
      const files=Object.keys(row(item.changes));
      events.push({...base,phase:'update',name:'apply_patch',eventType:'StateDeltaRecord',
        text:JSON.stringify({status:item.status,files,stdout:item.stdout,stderr:item.stderr}),
        effect:files.length&&item.status==='completed'?{target:digest(JSON.stringify(files.sort())),scope:'file change',status:'observed'}:undefined});
    }else if(item.type==='McpToolCall'){
      // Transport completion alone does not establish a domain effect or command exit.
      events.push({...base,phase:'update',eventType:'ToolResultRecord',name:str(item.tool),
        text:JSON.stringify({server:item.server,status:item.status,arguments:item.arguments}),output:JSON.stringify(item.result)});
    }
  }
  return events;
}
