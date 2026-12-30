import {constants,realpathSync,statSync} from 'node:fs';
import {open} from 'node:fs/promises';
import path from 'node:path';
import {homedir} from 'node:os';
import {isUtf8} from 'node:buffer';
import {object,within} from '@wombat/runtime/utilities';
import {CoreError} from '@wombat/runtime/contracts';
import type {Agent,TaskSource} from '@wombat/workspace';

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

async function nativeRows(root:()=>string,reference:string,signal:AbortSignal,decode?:(bytes:Buffer,max:number)=>Buffer) {
  signal.throwIfAborted();
  const match=/^([^#\x00-\x1f]+\.jsonl(?:\.zstd)?)(?:#([1-9]\d*))?$/.exec(reference);
  if (!match || !decode && match[1].endsWith('.zstd')) invalid();
  const base=realpathSync(root());
  if (match[1].split(/[\\/]/).includes('..')) invalid();
  const file=path.resolve(base,match[1]);
  if (!within(base,file)||realpathSync(file)!==file) invalid();
  const max=96*1024*1024;
  const handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  let content:Buffer;
  try {
    const stat=await handle.stat();
    if (stat.nlink!==1||!stat.isFile()||!stat.size||stat.size>max||realpathSync(file)!==file||statSync(file).ino!==stat.ino) invalid();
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
  return {rows,match,max};
}
