import {type Row} from '@wombat/agent-support';
import {decodeSession} from './frames.js';
import {invalid,requireProject,row,sessionRoot,taskSource,textContent,turns} from '@wombat/agent-support';

function parse(rows:Row[],project:string){
  const [header,...events]=rows;
  if (header?.type!=='session'||!header.id||header.isSeeded) invalid();
  requireProject(header.cwd,project);
  const log=turns();
  let prior:number|undefined;
  for (const event of events) {
    if (typeof event.seq!=='number'||!Number.isSafeInteger(event.seq)||prior!==undefined && prior+1!==event.seq) invalid();
    prior=event.seq;
    const data=row(event.data);
    const stamp={type:event.type,seq:event.seq,time:event.time};
    switch (event.type) {
      case 'turn/start': log.end(); break;
      case 'user/message':
        if (row(data.source).kind==='user') {
          log.start(textContent(data.content));
          log.add({...stamp,content:data.content});
        }
        break;
      case 'assistant/message':
      case 'tool/result': {
        const message=row(data.message);
        const content=Array.isArray(message.content)?message.content.filter(item=>
          !['thinking','reasoning','redacted_thinking'].includes(String(row(item).type))):message.content;
        log.add({...stamp,content,callId:row(message.source).callId});
        break;
      }
      case 'tool/call': log.add({...stamp,data}); break;
    }
  }
  return log.tasks;
}
const root=sessionRoot('DSH_HOME','.dsh','sessions');
export const dshSource=taskSource('dsh',root,parse,decodeSession);
