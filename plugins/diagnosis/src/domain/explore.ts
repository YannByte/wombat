import {matchingPlan} from './runner.js';
import {digest,note,object} from '@wombat/runtime';
import type {HarnessSource} from '@wombat/workspace';
import type {DiagnosisDetail,DiagnosisInspection} from '../contracts.js';
import {hash,type ExecutionTrace} from './trace.js';

export type Snapshot={project:string;sources:HarnessSource[];partial:boolean};
export function validSnapshot(value:unknown,project:string):value is Snapshot{
  return object(value)&&value.project===project&&typeof value.partial==='boolean'&&Array.isArray(value.sources)&&
    value.sources.length<=96&&value.sources.every((f:unknown)=>object(f)&&note(f.source)&&
      !/^(?:\/|[a-z]:)|(?:^|\/)\.\.(?:\/|$)|\\/i.test(f.source)&&typeof f.text==='string'&&digest(f.text)===f.version&&
      ['workflow','guide','instruction','skill','hook'].some(k=>k===f.kind)&&Array.isArray(f.entries)&&
      f.entries.length<=32&&f.entries.every(note));
}

type Section={id:string;from:number;to:number};
type Asset=Omit<HarnessSource,'text'>&{steps:string[];sections:Section[]};
export type Inspection={index:Asset[];blocks:Map<string,string>;partial:boolean};

// Resolve references only against the frozen inventory. Even a malicious command
// can never request a path. Current files do not establish historical use.
export function rankSources(view:ExecutionTrace,snapshot:Snapshot){
  const scripts=new Map<string,Set<string>>();
  const specific=new Map<string,string>();
  const calls=new Map(view.calls.map(c=>[c.step.id,c]));
  for(const step of view.steps){
    if(!step.command||step.directory!==snapshot.project||step.result==='unknown')continue;
    const invocation=calls.get(step.id)?.invocation;
    if(!invocation||invocation.relocated||invocation.unlinked)continue;
    const call=calls.get(step.id);
    const source=call?.scriptError?.source??(call?.progress&&matchingPlan(call.progress,snapshot.sources));
    if(source)specific.set(step.id,source);
    else if(call?.progress&&invocation.scripts.length>1)continue;
    for(const {name,conditional} of invocation.scripts){
      if(conditional&&!call?.progress&&!call?.scriptError)continue;
      const hits=scripts.get(name)??new Set<string>();
      hits.add(step.id);scripts.set(name,hits);
    }
  }
  return snapshot.sources.map(({text,...asset})=>{
    // An actual-use anchor can link a non-command Skill or Hook. Keep the
    // version check separate from command mentions in the current inventory.
    const steps=new Set([...view.anchors].flatMap(([id,a])=>
      a.role==='used'&&a.asset===asset.source&&a.version===asset.version?[id]:[]));
    // A sibling in a composite script is not the failing implementation.
    // Retain a verified use anchor but never substitute a sibling for an excluded file.
    for(const entry of asset.entries)for(const id of scripts.get(entry)??[]){
      if(!specific.has(id)||specific.get(id)===asset.source)steps.add(id);
    }
    if(asset.kind==='workflow'||asset.kind==='hook'){
      for(const step of view.steps){
        if(step.result==='unknown'||step.directory!==snapshot.project||!step.command)continue;
        const entry=/^(?:(?:node|bash|sh|python3?|pwsh)\s+)?(?:\.\/)?([\w./-]+)(?:\s|$)/.exec(step.command)?.[1];
        if((specific.get(step.id)??entry)===asset.source)steps.add(step.id);
      }
    }else{
      for(const m of text.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([a-zA-Z0-9_][\w:.-]*)/g)){
        for(const id of scripts.get(m[1])??[])steps.add(id);
      }
    }
    const related=asset.entries.some(e=>[...scripts.keys()].some(k=>e.split(':')[0]===k.split(':')[0]));
    const rank=steps.size?0:asset.kind==='instruction'?1:related?2:asset.kind==='skill'||asset.kind==='hook'?3:4;
    return {asset,text,steps:[...steps],rank};
  }).sort((a,b)=>a.rank-b.rank||a.asset.source.localeCompare(b.asset.source));
}
export function explore(view:ExecutionTrace,snapshot?:Snapshot,target?:{step:string;source?:string}):Inspection{
  const blocks=new Map<string,string>(),index:Asset[]=[];
  if(!snapshot)return {index,blocks,partial:true};
  let partial=snapshot.partial;
  const ranked=rankSources(view,snapshot);
  // Limit only the delivered index. Local ranking needs all linked steps,
  // including a late failure after many successes at the same entry point.
  const important=new Set(view.calls.filter(c=>c.progress||c.scriptError||c.step.result==='failure').map(c=>c.step.id));
  const priority=(id:string)=>id===target?.step?0:important.has(id)||view.anchors.has(id)?1:2;
  // A stack frame from a copy permits inspection of a namesake, never a
  // historical link or a step eligible for attribution in this workspace.
  const child=target&&view.calls.find(c=>c.step.id===target.step)?.scriptError?.source;
  if(child)for(const row of ranked)if(row.asset.source===child&&row.asset.kind==='workflow')row.rank=0;
  if(target)ranked.sort((a,b)=>Number(b.steps.includes(target.step))-Number(a.steps.includes(target.step))||
    Number(b.asset.source===(target.source??child))-Number(a.asset.source===(target.source??child)));
  let remaining=384*1024;
  for(const {asset,text,steps:linked,rank} of ranked){
    if(index.length>=20||rank===4||remaining<1024){partial=true;continue;}
    const sections:Section[]=[];
    const lines=text.split(/\r?\n/);
    for(let start=0;start<lines.length;){
      const from=start+1;
      let bytes=0;
      while(start<lines.length&&start<from+99){
        const n=Buffer.byteLength(JSON.stringify(lines[start]))+1;
        if(bytes+n>23500)break;
        bytes+=n;start++;
      }
      if(start<from||sections.length>=8){partial=true;break;}
      const id=hash('harness-v1',asset.source,asset.version,from,start);
      const raw=JSON.stringify({id,source:asset.source,version:asset.version,from,lines:lines.slice(from-1,start)});
      if(Buffer.byteLength(raw)>remaining){partial=true;break;}
      remaining-=Buffer.byteLength(raw);
      blocks.set(id,raw);
      sections.push({id,from,to:start});
    }
    if(!sections.length)continue;
    if(linked.length>12)partial=true;
    const steps=linked.length<=12?linked:linked.toSorted((a,b)=>priority(a)-priority(b)).slice(0,12);
    index.push({...asset,steps,sections});
  }
  return {index,blocks,partial};
}

// Check the citation independently of the interpretation supplied by the reviewer.
function citation(value:Record<string,unknown>,inspection?:Inspection,reads?:string[]){
  const {asset,line,quote}=value;
  if(!inspection||!note(asset)||typeof line!=='number'||!Number.isSafeInteger(line)||
     !note(quote)||quote.trim().length<8||quote.length>180||reads&&!reads.includes(asset))return;
  const file=inspection.index.find(f=>f.sections.some(s=>s.id===asset&&s.from<=line&&s.to>=line));
  const raw=inspection.blocks.get(asset);
  if(!file||!raw)return;
  const section=JSON.parse(raw);
  if(!section.lines[line-section.from]?.includes(quote))return;
  return {file,ref:{asset,source:file.source,version:file.version,line,quote}};
}

export function checkInspections(value:unknown,inspection?:Inspection,reads?:string[]){
  const checked:DiagnosisInspection[]=[];
  if(value===undefined)return checked;
  if(!Array.isArray(value)||value.length>3)return;
  for(const row of value){
    if(!object(row)||Object.keys(row).some(k=>!['asset','line','quote','conclusion'].includes(k))||!note(row.conclusion))return;
    const hit=citation(row,inspection,reads);
    if(!hit||checked.some(i=>i.asset===hit.ref.asset))return;
    checked.push({...hit.ref,conclusion:row.conclusion});
  }
  return checked;
}

export function proposal(value:unknown,inspection:Inspection|undefined,cited:string[],reads?:string[]):DiagnosisDetail['opportunity']{
  if(!object(value)||Object.keys(value).some(k=>!['asset','step','line','quote','change','protect'].includes(k)))return;
  const {step,change,protect}=value;
  const hit=citation(value,inspection,reads);
  if(!hit||!note(step)||!cited.includes(step)||!hit.file.steps.includes(step)||!note(change)||!note(protect))return;
  return {...hit.ref,step,change,protect};
}
