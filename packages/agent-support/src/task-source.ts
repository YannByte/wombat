import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {createZstdDecompress} from 'node:zlib';
import {constants,realpathSync,statSync} from 'node:fs';
import {open,opendir} from 'node:fs/promises';
import path from 'node:path';
import {homedir} from 'node:os';
import {isUtf8} from 'node:buffer';
import {object,within,digest} from '@wombat/runtime/utilities';
import {CoreError} from '@wombat/runtime/contracts';
import type {Agent,TaskSource,HistorySource,ExecutionRecord,Observation} from '@wombat/workspace';

export type Row=Record<string,unknown>;
type Turn={prompt:string;events:Row[]};
export const row=(value:unknown):Row=>object(value)?value:{};
export function textContent(value:unknown) {
  if (typeof value==='string') return value;
  if (!Array.isArray(value)) return '';
  return value.flatMap(part=>object(part)&&part.type==='text'&&typeof part.text==='string'?[part.text]:[]).join('\n');
}
export function invalid():never {
  throw new CoreError('INVALID_ARGUMENT','Select one readable native session for this workspace and an explicit #turn for multi-turn logs.');
}
export function requireProject(cwd:unknown,project:string) {
  if (typeof cwd!=='string'||!path.isAbsolute(cwd)||realpathSync(cwd)!==project) invalid();
}
export function turns() {
  const tasks:Turn[]=[];
  let active:Turn|undefined;
  return {
    tasks,
    start(prompt:unknown) {
      if (typeof prompt!=='string'||!prompt.trim()) invalid();
      active={prompt,events:[]};
      tasks.push(active);
    },
    end(){active=undefined;},
    add(event:Row) { active?.events.push(event); },
  };
}

// An explicit file under a native session root. Never search history or infer the current session.
export function taskSource(agent:Agent,root:()=>string,parse:(rows:Row[],project:string)=>Turn[],
    decode?:(bytes:Buffer,max:number)=>Buffer):TaskSource {
  return {async resolve(project,reference,signal) {
    try {
      const {rows,match,max}=await nativeRows(root,reference,signal,decode);
      const tasks=parse(rows,project);
      if (!match[2] && tasks.length!==1) invalid();
      const turn=Number(match[2]??1);
      const chosen=tasks[turn-1];
      if (!chosen || chosen.prompt.length>8192) invalid();
      signal.throwIfAborted();
      const trace=Buffer.from(JSON.stringify({agent,turn,events:chosen.events}));
      if (trace.length>max) invalid();
      return {agent,project,reference,prompt:chosen.prompt,trace,gaps:['NATIVE_COVERAGE_UNCONFIRMED']};
    } catch (error) {
      if (signal.aborted) throw new CoreError('CANCELLED','Native task read cancelled.');
      if (error instanceof CoreError) throw error;
      invalid();
    }
  }};
}

export const sessionRoot=(variable:string,folder:string,area:string)=>()=>
  path.join(process.env[variable]||path.join(homedir(),folder),area);

// Large append-only JSONL sources can discard unrelated rows before they accumulate.
// The adapter owns host-specific filtering. Filesystem and size checks stay here.
type StreamOptions={archive?:()=>string;zstd?:boolean};
type RowFilter=(item:Row,line:number,project:string)=>boolean|'stop';
async function readLines(handle:Awaited<ReturnType<typeof open>>,size:number,mtimeMs:number,signal:AbortSignal,
    select:RowFilter,project:string,compressed:boolean,max:number,charge?:(bytes:number)=>void){
  const rows:Row[]=[];
  const prefix=compressed?undefined:createHash('sha256');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let tail='',line=0;
  function consume(text:string){
    line++;
    if(!text.trim())return true;
    if(text.length>16*1024*1024)invalid();
    const item:unknown=JSON.parse(text);
    if(!object(item))invalid();
    const keep=select(item,line,project);
    if(keep)rows.push({...item,nativeLine:line});
    return keep!=='stop';
  }
  async function* chunks(){
    for(let pos=0;pos<size;){
      signal.throwIfAborted();
      const length=Math.min(pos===0?16384:256*1024,size-pos);
      const {buffer,bytesRead}=await handle.read(Buffer.allocUnsafe(length),0,length,pos);
      if(!bytesRead)invalid();
      pos+=bytesRead;
      yield buffer.subarray(0,bytesRead);
    }
  }
  // Limit the expanded bytes. Do not inflate unrelated projects past their headers.
  async function* expanded(){
    const input=Readable.from(chunks());
    const decoder=createZstdDecompress({chunkSize:64*1024});
    input.on('error',error=>decoder.destroy(error));
    try {yield* input.pipe(decoder);}
    finally {
      // Header rejection or a read limit may stop the consumer before EOF.
      input.destroy();
      decoder.destroy();
    }
  }
  const source=compressed?expanded():chunks();
  let bytes=0;
  for await(const data of source){
    signal.throwIfAborted();
    prefix?.update(data);
    bytes+=data.length;
    charge?.(data.length);
    if(bytes>max)invalid();
    const parts=(tail+decoder.decode(data,{stream:true})).split('\n');
    tail=parts.pop()!;
    if(tail.length>16*1024*1024)invalid();
    for(const part of parts)if(!consume(part))return rows;
  }
  tail+=decoder.decode();
  if(tail)consume(tail);
  // A live session may append a new turn while earlier turns are being read.
  // Recheck exactly the frozen prefix before accepting an append. Never mix
  // versions or read beyond the initial boundary.
  const end=await handle.stat();
  if(prefix&&end.size>size){
    const check=createHash('sha256');
    for await(const chunk of chunks()){
      charge?.(chunk.length);
      check.update(chunk);
    }
    if(!check.digest().equals(prefix.digest())||(await handle.stat()).size<size)invalid();
  }else if(end.size!==size||end.mtimeMs!==mtimeMs)invalid();
  return rows;
}

async function nativeRows(root:()=>string,reference:string,signal:AbortSignal,decode?:(bytes:Buffer,max:number)=>Buffer,
    filter?:RowFilter,project?:string,charge?:(bytes:number)=>void,options?:StreamOptions) {
  signal.throwIfAborted();
  const match=/^([^#\x00-\x1f]+\.jsonl(?:\.zstd?)?)(?:#([1-9]\d*))?$/.exec(reference);
  if (!match || !decode && match[1].endsWith('.zstd')) invalid();
  const compressed=match[1].endsWith('.zst');
  if(compressed&&(!options?.zstd||!filter))invalid();
  const base=realpathSync(root());
  if (match[1].split(/[\\/]/).includes('..')) invalid();
  const file=path.resolve(base,match[1]);
  if (!within(base,file)||realpathSync(file)!==file) invalid();
  const stream=filter&&(compressed||!match[2])&&!decode?filter:undefined;
  const max=(stream?768:96)*1024*1024;
  const handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  let content:Buffer;
  try {
    const stat=await handle.stat();
    if (stat.nlink!==1||!stat.isFile()||!stat.size||stat.size>max||realpathSync(file)!==file||statSync(file).ino!==stat.ino) invalid();
    if(stream&&project){
      const rows=await readLines(handle,stat.size,stat.mtimeMs,signal,stream,project,compressed,max,charge);
      return {rows,match,max,file,base};
    }
    content=Buffer.alloc(stat.size);
    for (let pos=0;pos<stat.size;) {
      signal.throwIfAborted();
      const {bytesRead}=await handle.read(content,pos,stat.size-pos,pos);
      if (!bytesRead) invalid();
      pos+=bytesRead;
    }
    const end=await handle.stat();
    if (end.size!==stat.size||end.mtimeMs!==stat.mtimeMs) invalid();
  } finally { await handle.close(); }
  if (file.endsWith('.zstd') && decode) content=decode(content,max);
  if (!isUtf8(content)) invalid();
  const rows=content.toString().split(/\r?\n/).filter(Boolean).map(line=>{
    const item:unknown=JSON.parse(line);
    if (!object(item)) invalid();
    return item;
  });
  return {rows,match,max,file,base};
}

type Projection=Omit<ExecutionRecord,'version'|'reference'>;
export function historySource(root:()=>string,parse:(rows:Row[],project:string)=>Turn[],
    projectTurn:(events:Row[])=>Observation[],sessionId:(rows:Row[])=>unknown,
    complete?:(rows:Row[],project:string,skip:(reason:string)=>void)=>Projection[],
    decode?:(bytes:Buffer,max:number)=>Buffer,
    discover?:(relative:string,directory:boolean)=>boolean,filter?:RowFilter,options?:StreamOptions):HistorySource {
  async function read(project:string,ref:string,signal:AbortSignal,skip:(reason:string)=>void,bulk=false,charge?:(bytes:number)=>void) {
    const archive=options?.archive;
    const prefix='archived_sessions/';
    const archived=archive&&ref.startsWith(prefix);
    const {rows,match,file,base}=await nativeRows(archived?archive:root,archived?ref.slice(prefix.length):ref,
      signal,decode,filter,project,charge,options);
    const reference=(archived?prefix:'')+path.relative(base,file);
    const tasks=parse(rows,project);
    const excerpts:Projection[]=[];
    if (!match[2] && complete) {
      for(const task of complete(rows,project,skip))excerpts.push(task);
    }
    if (!bulk && !excerpts.length) {
      const turn=Number(match[2]??1);
      if (!match[2] && tasks.length!==1 || !tasks[turn-1]) invalid();
      const {prompt,events}=tasks[turn-1];
      excerpts.push({id:digest(JSON.stringify([sessionId(rows)??reference,turn])),goal:prompt,events:projectTurn(events),
        outcome:'unknown',gaps:['NATIVE_COVERAGE_UNCONFIRMED']});
    }
    return excerpts.map(item=>{
      const version=digest(JSON.stringify(['projection-1',item]));
      const events=item.events.slice(0,filter?4096:512);
      return {...item,events,version,gaps:item.events.length>events.length?[...item.gaps,'TRACE_LIMIT']:item.gaps,
        reference:reference+(match[2]?'#'+match[2]:'')};
    });
  }
  return {
    supportsWindow:!!complete,
    async selected(project,ref,signal) {
      const excluded:Record<string,number>={};
      try {
        const records=await read(project,ref,signal,reason=>{excluded[reason]=(excluded[reason]??0)+1;});
        return {records,excluded};
      }
      catch {if(signal.aborted) throw new CoreError('CANCELLED','History read cancelled.'); invalid();}
    },
    async window(project,from,until,signal) {
      const records:ExecutionRecord[]=[],excluded:Record<string,number>={};
      const skip=(reason:string)=>{excluded[reason]=(excluded[reason]??0)+1;};
      signal.throwIfAborted();
      if(!complete)return {records,excluded:{BOUNDARIES_UNCONFIRMED:1},unavailable:true};
      let remaining=20000,bytes=0;
      const byteLimit=(options?.zstd?3072:filter?1024:512)*1024*1024;
      function charge(n:number){
        bytes+=n;
        if(bytes>byteLimit){limit('BYTE_LIMIT');invalid();}
      }
      const deadline=performance.now()+(options?.zstd?120000:60000);
      function limit(reason:string){
        excluded.DISCOVERY_LIMIT=1;
        excluded[reason]=1;
      }
      async function walk(directory:string,depth:number,archiveBase?:string) {
        if(depth>12){skip('DEPTH_LIMIT');return;}
        const stream=await opendir(directory);
        for await(const entry of stream) {
          signal.throwIfAborted();
          if(excluded.DISCOVERY_LIMIT)return;
          if(--remaining<0)return limit('ENTRY_LIMIT');
          if(records.length>=2048)return limit('TASK_LIMIT');
          if(bytes>=byteLimit)return limit('BYTE_LIMIT');
          if(performance.now()>=deadline)return limit('TIME_LIMIT');
          const file=path.join(directory,entry.name);
          if(discover&&!discover(path.relative(realpathSync(root()),file).split(path.sep).join('/'),entry.isDirectory()))continue;
          if(entry.isSymbolicLink()){skip('LINK');continue;}
          if(entry.isDirectory()) {
            try {if(realpathSync(file)===file) await walk(file,depth+1,archiveBase);}
            catch {signal.throwIfAborted();skip('UNREADABLE');}
          } else if(entry.isFile() && (/\.jsonl(?:\.zstd)?$/.test(entry.name)||options?.zstd&&entry.name.endsWith('.jsonl.zst'))) {
            try {
              if(!filter)charge(statSync(file).size);
              const ref=archiveBase?'archived_sessions/'+path.relative(archiveBase,file):file;
              for(const item of await read(project,ref,signal,skip,true,charge)) {
                if(item.ended===undefined) skip('END_UNKNOWN');
                else if(item.ended<from||item.ended>=until) skip('OUTSIDE_WINDOW');
                else if(records.length>=2048)return limit('TASK_LIMIT');
                else records.push(item);
              }
            } catch {signal.throwIfAborted();if(!excluded.DISCOVERY_LIMIT)skip('UNVERIFIED_SOURCE_OR_PROJECT');}
          }
        }
      }
      try {await walk(realpathSync(root()),0);}
      catch {
        if(signal.aborted) throw new CoreError('CANCELLED','History read cancelled.');
        skip('SOURCE_UNAVAILABLE');return {records,excluded,unavailable:true};
      }
      if(options?.archive&&!excluded.DISCOVERY_LIMIT){
        try {
          const base=realpathSync(options.archive());
          await walk(base,0,base);
        }catch(error){
          if(signal.aborted)throw new CoreError('CANCELLED','History read cancelled.');
          if((error as NodeJS.ErrnoException).code!=='ENOENT')skip('UNREADABLE');
        }
      }
      return {records,excluded};
    },
  };
}
