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
  for(const step of view.steps){
    if(!step.command||step.directory!==snapshot.project||step.result==='unknown')continue;
    for(const m of step.command.slice(0,4096).matchAll(/(?:^|[;&|]\s*)(?:corepack\s+)?(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([a-zA-Z0-9_][\w:.-]*)(?=\s|[;&|]|$)/g)){
      if(['run','exec','dlx','install','add','remove'].includes(m[1]))continue;
      const hits=scripts.get(m[1])??new Set<string>();
      hits.add(step.id);scripts.set(m[1],hits);
    }
  }
  return snapshot.sources.map(({text,...asset})=>{
    // An actual-use anchor can link a non-command Skill or Hook. Keep the
    // version check separate from command mentions in the current inventory.
    const steps=new Set([...view.anchors].flatMap(([id,a])=>
      a.role==='used'&&a.asset===asset.source&&a.version===asset.version?[id]:[]));
    for(const entry of asset.entries)for(const id of scripts.get(entry)??[])steps.add(id);
    if(asset.kind==='workflow'||asset.kind==='hook'){
      for(const step of view.steps){
        if(step.result==='unknown'||step.directory!==snapshot.project||!step.command)continue;
        const entry=/^(?:(?:node|bash|sh|python3?|pwsh)\s+)?(?:\.\/)?([\w./-]+)(?:\s|$)/.exec(step.command)?.[1];
        if(entry===asset.source)steps.add(step.id);
      }
    }else{
      for(const m of text.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([a-zA-Z0-9_][\w:.-]*)/g)){
        for(const id of scripts.get(m[1])??[])steps.add(id);
      }
    }
    const related=asset.entries.some(e=>[...scripts.keys()].some(k=>e.split(':')[0]===k.split(':')[0]));
    const rank=steps.size?0:asset.kind==='instruction'?1:related?2:asset.kind==='skill'||asset.kind==='hook'?3:4;
    return {asset,text,steps:[...steps].slice(0,12),rank};
  }).sort((a,b)=>a.rank-b.rank||a.asset.source.localeCompare(b.asset.source));
}
export function explore(view:ExecutionTrace,snapshot?:Snapshot):Inspection{
  const blocks=new Map<string,string>(),index:Asset[]=[];
  if(!snapshot)return {index,blocks,partial:true};
  let partial=snapshot.partial;
  const ranked=rankSources(view,snapshot);
  let remaining=384*1024;
  for(const {asset,text,steps,rank} of ranked){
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
    if(sections.length)index.push({...asset,steps,sections});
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
