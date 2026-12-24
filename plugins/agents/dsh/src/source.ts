import type {ExecutionRecord,Observation} from '@wombat/workspace';
import {historySource,type Row} from '@wombat/agent-support';
import {decodeSession} from './frames.js';
import {invalid,requireProject,row,sessionRoot,taskSource,textContent,turns} from '@wombat/agent-support';

function parse(rows:Row[],project:string,history=false){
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
      case 'job/settled': if(history&&data.kind==='bash')log.add({...stamp,data});break;
      case 'turn/end': if(history)log.end();break;
      case 'tool/call': log.add({...stamp,data}); break;
    }
  }
  return log.tasks;
}
const str=(value:unknown)=>typeof value==='string'?value:undefined;

function projectTurn(events:Row[]):Observation[] {
  return events.map(e=>{
    const data=row(e.data);
    const location=String(e.seq);
    if(e.type==='tool/call'){
      let args=row(data.arguments);
      try {if(typeof data.arguments==='string')args=row(JSON.parse(data.arguments));} catch { /* Partial request. */ }
      return {location,phase:'request',call:str(data.callId),name:str(data.name),command:str(args.command)};
    }
    if(e.type==='job/settled'){
      const exit=data.status==='completed'&&typeof data.detail==='string'&&/^exit code: (-?\d+)$/.exec(data.detail);
      return {location,phase:'result',call:str(row(data.toolCall).callId),output:str(data.detail),exit:exit?Number(exit[1]):undefined};
    }
    if(e.type==='tool/result')return {location,phase:'response',call:str(e.callId),output:typeof e.content==='string'?e.content:JSON.stringify(e.content)};
    return {location,phase:e.type==='assistant/message'?'submission':'context',text:textContent(e.content)};
  });
}

function completed(rows:Row[],project:string,skip:(reason:string)=>void){
  const records:Omit<ExecutionRecord,'version'|'reference'>[]=[];
  const header=rows[0];
  if(header.trial_id||header.wombat_trial){skip('TRIAL_OR_SUBAGENT');return records;}
  let start=-1;
  for(const [index,event] of rows.entries()){
    if(event.type==='turn/start'){
      if(start>=0)skip('INCOMPLETE');
      start=index;
    }
    if(event.type!=='turn/end')continue;
    const first=start;
    start=-1;
    const {turn,reason}=row(event.data);
    const ended=typeof event.time==='string'?Date.parse(event.time):NaN;
    if(first<0||!Number.isSafeInteger(turn)||row(rows[first].data).turn!==turn||
      !Number.isFinite(ended)||!['completed','interrupted'].includes(String(row(reason).kind))){
      skip('BOUNDARIES_UNCONFIRMED');continue;
    }
    const turns=parse([header,...rows.slice(first,index+1)],project,true);
    if(!turns.length){skip('GOAL_UNKNOWN');continue;}
    records.push({id:JSON.stringify([header.id,turn]),goal:turns[0].prompt,ended,
      events:projectTurn(turns.flatMap(t=>t.events)),outcome:row(reason).kind==='completed'?'completed':'aborted',
      gaps:['ACCEPTANCE_UNKNOWN','REQUEST_COVERAGE_UNKNOWN']});
  }
  if(start>=0)skip('ACTIVE');
  return records;
}

const root=sessionRoot('DSH_HOME','.dsh','sessions');
export const dshSource={
  ...taskSource('dsh',root,parse,decodeSession),
  history:historySource(root,(rows,project)=>rows[0]?.trial_id||rows[0]?.wombat_trial?[]:parse(rows,project,true),projectTurn,rows=>rows[0].id,completed,decodeSession),
};
