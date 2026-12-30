import {type Row} from '@wombat/agent-support';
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
const root=sessionRoot('CLAUDE_CONFIG_DIR','.claude','projects');
export const claudeSource=taskSource('claude-code',root,parse);
