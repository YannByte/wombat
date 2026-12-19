import {execFile} from 'node:child_process';
import {isUtf8} from 'node:buffer';
import {CoreError} from '@wombat/protocol/shared';
import {object} from '@wombat/workspace';
import {accessSync,constants,existsSync,mkdirSync,realpathSync,statSync,symlinkSync} from 'node:fs';
import path from 'node:path';
import {launcherDigest} from '@wombat/agent-support';

const invalid=()=>new CoreError('CAPABILITY_UNAVAILABLE','Invalid isolated tool configuration.');
export type Tool={name:string;binary:string;sha256:string;read:string[]};

// Explicit executable aliases only. Never inherit the caller's PATH or grant a whole installation prefix.
export async function sessionTools(signal:AbortSignal,raw=process.env.WOMBAT_CODEX_TOOLS):Promise<Tool[]> {
  if (!raw) return [];
  if (raw.length>8192 || process.platform==='win32') throw invalid();
  let value:unknown;
  try {value=JSON.parse(raw);} catch {throw invalid();}
  if (!object(value) || Object.keys(value).length>16) throw invalid();
  const tools:Tool[]=[];
  for (const name of Object.keys(value).sort()) {
    const file=value[name];
    if (!/^[a-z][a-z0-9.-]{0,47}$/.test(name) || typeof file!=='string' || !path.isAbsolute(file)) throw invalid();
    const binary=realpathSync(file);
    if (path.basename(path.dirname(binary))!=='bin' || !statSync(binary).isFile()) throw invalid();
    accessSync(binary,constants.X_OK);
    const prefix=path.dirname(path.dirname(binary));
    const read=[binary];
    for (const part of ['lib','share','Python']) {
      const item=path.join(prefix,part);
      if (existsSync(item) && realpathSync(item)===item && prefix.split(path.sep).length>=5) read.push(item);
    }
    tools.push({name,binary,read,sha256:await launcherDigest(binary,signal)});
  }
  return tools;
}

export function mountTools(home:string,tools:Tool[]) {
  if (!tools.length) return;
  const dir=path.join(home,'tools');
  mkdirSync(dir,{mode:0o700});
  for (const tool of tools) symlinkSync(tool.binary,path.join(dir,tool.name));
  return {dir,read:[...new Set(tools.flatMap(tool=>tool.read))]};
}

// Convert the approved bytes over pipes. The converter sees no project, Agent home or network.
export async function pdfViews(inputs:readonly {path:string;bytes:Uint8Array}[],tools:Tool[],signal:AbortSignal) {
  const views=new Map<string,string>();
  const tool=tools.find(item=>item.name==='pdftotext');
  if (!tool || process.platform!=='darwin') return views;
  const allow=tool.read.map(file=>'(subpath '+JSON.stringify(file)+')').join(' ');
  const profile='(version 1)(deny default)(import "system.sb")(deny network*)'+
    '(allow process-exec (literal '+JSON.stringify(tool.binary)+'))'+
    '(allow sysctl-read file-read-metadata)(allow file-read* (subpath "/usr") (subpath "/System") (subpath "/dev") '+allow+')';
  let remaining=4*1024*1024;
  for (const input of inputs) {
    if (!/\.pdf$/i.test(input.path) || !remaining) continue;
    signal.throwIfAborted();
    const bytes=await new Promise<Buffer|undefined>(resolve=>{
      const child=execFile('/usr/bin/sandbox-exec',['-p',profile,tool.binary,'-layout','-','-'],
        {cwd:'/',env:{LANG:'en_US.UTF-8'},timeout:5000,maxBuffer:remaining,encoding:'buffer',signal,killSignal:'SIGKILL'},
        (error,stdout)=>resolve(error?undefined:stdout));
      child.stdin?.on('error',()=>child.kill('SIGKILL'));
      child.stdin?.end(input.bytes);
    });
    signal.throwIfAborted();
    if (bytes && isUtf8(bytes) && !bytes.includes(0) && bytes.toString().trim()) {
      remaining-=bytes.length;
      views.set(input.path,bytes.toString());
    }
  }
  return views;
}
