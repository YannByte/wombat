import type {Observation} from '@wombat/workspace';
import {historySource,type Row} from '@wombat/agent-support';
import {invalid,requireProject,row,sessionRoot,taskSource,textContent,turns} from '@wombat/agent-support';

function parse(rows:Row[],project:string){
  const log=turns();
  let session:string|undefined;
  for (const event of rows) {
    if (event.isMeta || event.isCompactSummary || event.isSidechain || event.type!=='user' && event.type!=='assistant') continue;
    if (typeof event.sessionId!=='string'||!event.sessionId || session && event.sessionId!==session) invalid();
    session=event.sessionId;
    requireProject(event.cwd,project);
    const message=row(event.message);
    const content=message.content;
    if (event.type==='user' &&
        !(Array.isArray(content)&&content.some(item=>row(item).type==='tool_result')))
      log.start(textContent(content));
    const parts=Array.isArray(content)?content.filter(item=>!['thinking','redacted_thinking'].includes(String(row(item).type))):content;
    log.add({type:event.type,uuid:event.uuid,timestamp:event.timestamp,content:parts});
  }
  return log.tasks;
}
const str=(value:unknown)=>typeof value==='string'?value:undefined;

function projectTurn(events:Row[]):Observation[] {
  return events.flatMap((e,i)=> (Array.isArray(e.content)?e.content:[e.content]).map((item,j):Observation=>{
    const p=row(item);
    const location=String(i+1)+'.'+j;
    if(p.type==='tool_use') return {location,phase:'request',call:str(p.id),step:str(e.uuid),name:str(p.name),command:str(row(p.input).command)};
    if(p.type==='tool_result') return {location,phase:'response',call:str(p.tool_use_id),output:typeof p.content==='string'?p.content:JSON.stringify(p.content),
      transport:typeof p.is_error==='boolean'?p.is_error?'failure':'success':undefined};
    return {location,phase:e.type==='user'?'context':'submission',text:str(p.text??item)};
  }));
}

const root=sessionRoot('CLAUDE_CONFIG_DIR','.claude','projects');
export const claudeSource={
  ...taskSource('claude-code',root,parse),
  history:historySource(root,parse,projectTurn,rows=>rows.find(e=>e.sessionId)?.sessionId),
};
