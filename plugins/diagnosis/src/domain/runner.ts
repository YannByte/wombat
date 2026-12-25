import {shellInvocations,packageEntry} from '@wombat/workspace';
import type {Observation,HarnessSource} from '@wombat/workspace';

type Stop={manager:string;completed:string[];stopped:string};
export const stopLine=/^(?:Error: )?Stopped at ([^;]{1,96}); completed: (.{1,1024})$/;
function parseStop(line:string):Stop|undefined{
  const match=stopLine.exec(line);
  if(!match)return;
  const last=packageEntry(match[1]);
  if(!last?.exact)return;
  const {manager,name:stopped}=last;
  const completed:string[]=[];
  if(match[2]!=='none')for(const name of match[2].split(', ')){
    const previous=packageEntry(name);
    if(!previous?.exact||previous.manager!==manager||previous.name===stopped||completed.includes(previous.name)||completed.length>=12)return;
    completed.push(previous.name);
  }
  if(completed.join(', ').length>270)return;
  return {manager,completed,stopped};
}

export function runnerCommands(command:string){
  if(!/\b(?:npm|pnpm|yarn|bun)\b/.test(command))return;
  const view=shellInvocations(command,{history:true});
  if(!view)return;
  const scripts=view.commands.flatMap(c=>c.script&&!c.uncertain&&!c.background?
    [{...c.script,conditional:c.conditional}]:[]);
  // A file reader can print an unrelated receipt even when a conditional
  // runner never started. Keep the log observable, but withhold attribution.
  const unlinked=view.guarded||view.commands.some(c=>c.unmatchedRead);
  return {scripts,relocated:view.relocated,unlinked,guarded:view.guarded};
}

// A command can display a previous receipt. Only consider a runner invocation
// and its own paired terminal output. Never infer or overwrite a process exit.
export function runnerEvidence(invocation:ReturnType<typeof runnerCommands>,events:Observation[]){
  const scripts=invocation?.scripts;
  if(!scripts?.length)return;
  const summaries=new Set<string>();
  let corroborated=false;
  const failures=new Map<string,{source:string;code:string}>();
  for(const e of events){
    if(!e.output||e.acknowledgement||e.nested||e.exit===undefined||e.phase!=='result'&&e.phase!=='response')continue;
    let log=e.output;
    if(log.startsWith('{')&&log.length<=131072){
      let row:unknown;
      try{row=JSON.parse(log);}catch{continue;}
      if(!row||typeof row!=='object'||!('output' in row)||typeof row.output!=='string'||
        !('exit_code' in row)||row.exit_code!==e.exit)continue;
      log=row.output;
    }
    if(!log.includes('Stopped at ')&&!log.includes('Error: E'))continue;
    // Preserve the footer of large logs. Do not join multiple runs.
    if(log.length>131072){
      const boundary=log.indexOf('\n',log.length-131072);
      if(boundary<0||log.indexOf('Stopped at ')!==log.lastIndexOf('Stopped at '))continue;
      log=log.slice(boundary+1);
    }
    log=log.replace(/\x1b\[[\d;]*m/g,'');
    const lines=log.split(/\r?\n/).filter(line=>stopLine.test(line));
    if(lines.length>1)return;
    if(lines.length){
      // A branch is only a possible writer. Require the same terminal receipt
      // to identify the failed child independently, without linking a file.
      const causes=[...log.matchAll(/^[ \t]*\[cause\]: Error: ([^;\r\n]{1,96}) failed \([1-9]\d*\)\r?$/gm)];
      corroborated=!summaries.size&&causes.length===1&&causes[0][1]===stopLine.exec(lines[0])?.[1];
      if(invocation?.guarded&&!corroborated)return;
      summaries.add(lines[0]);
    }
    if(e.exit!==0&&!invocation?.unlinked){
      const fault=scriptFailure(log);
      if(fault)failures.set(JSON.stringify(fault),fault);
    }
  }
  if(summaries.size>1||failures.size>1)return;
  const stop=summaries.size?parseStop([...summaries][0]):undefined;
  const progress=stop&&scripts.some(s=>s.manager===stop.manager)?stop:undefined;
  const scriptError=failures.values().next().value;
  if(progress||scriptError)return {progress,scriptError,corroborated:!!progress&&corroborated};
}

// A script banner alone says nothing about the outcome. Check the failing
// frame as well, and use the relative name only against the frozen inventory.
function scriptFailure(log:string){
  const errors=[...log.matchAll(/^Error: (E[A-Z_]{3,32}):/gm)];
  if(errors.length!==1)return;
  const [error]=errors;
  // stdout and stderr may be delivered in separate chunks. Require one
  // matching script name in both streams, regardless of their order.
  const frames=log.slice(error.index,error.index+4096).split(/\r?\n/).slice(1,16);
  const frame=frames.find(line=>/^\s+at .*\/[^/]+\.[cm]?[jt]s:\d+:\d+\)?$/.test(line));
  if(!frame)return;
  const file=frame.replace(/:\d+:\d+\)?$/,'');
  const candidates=new Set<string>();
  for(const [,source] of log.matchAll(/^> node (?:\.\/)?([\w./-]+\.[cm]?[jt]s)(?:\s|$)/gm)){
    if(source.length>320||source.startsWith('/')||source.split('/').includes('..'))continue;
    if(file.endsWith('/'+source))candidates.add(source);
  }
  if(candidates.size===1)return {source:[...candidates][0],code:error[1]};
}

// Added checks can separate past stages. Match only a unique literal order,
// and only for retrieval. The current declaration cannot prove historical use.
export function matchingPlan(stop:Stop,sources:HarnessSource[]){
  return planLocation(stop,sources)?.source;
}

export function planLocation(stop:Stop,sources:HarnessSource[]){
  if(stop.completed.length<2)return;
  const order=[...stop.completed,stop.stopped];
  let match:{source:string;version:string;line:number;quote:string;last:boolean}|undefined;
  for(const file of sources){
    if(file.kind!=='workflow'||!file.entries.length)continue;
    for(const [index,line] of file.text.split(/\r?\n/).entries()){
      const list=/^\s*(?:[\w-]+:|(?:const|let|var) \w+ =)\s*\[([^\]]{1,512})\][,;]?\s*$/.exec(line)?.[1];
      if(!list)continue;
      const names=list.split(',').map(s=>/^\s*(['"])([\w:.-]+)\1\s*$/.exec(s)?.[2]);
      if(names.includes(undefined)||new Set(names).size!==names.length)continue;
      let next=0;
      for(const name of names)if(name===order[next])next++;
      if(next!==order.length)continue;
      if(match)return;
      match={source:file.source,version:file.version,line:index+1,quote:line.trim(),last:names.at(-1)===stop.stopped};
    }
  }
  return match;
}
