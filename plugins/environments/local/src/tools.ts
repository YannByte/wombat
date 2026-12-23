import {homedir} from 'node:os';
import {readdirSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {isUtf8} from 'node:buffer';
import {CoreError} from '@wombat/runtime/contracts';
import {object,within} from '@wombat/runtime';
import {accessSync,constants,existsSync,mkdirSync,realpathSync,statSync,symlinkSync} from 'node:fs';
import path from 'node:path';
import {launcherDigest} from '@wombat/agent-support';

export const checks:Record<string,string>={
  node:'node --version',
  python:"python -I -c 'import json, pathlib, platform; print(platform.python_version())'",
  python3:"python3 -I -c 'import json, pathlib, platform; print(platform.python_version())'",
  pdftotext:'pdftotext -v',pdfinfo:'pdfinfo -v',
};
export const invalid=(name='mapping')=>new CoreError('ENVIRONMENT_UNAVAILABLE',
  'Check '+name+' in WOMBAT_TOOLS. Select a trusted executable outside the project or remove the override.');
export type Tool={name:string;binary:string;sha256:string;read:string[];version:string};

function installed(name:string) {
  if (name==='node' && path.basename(process.execPath)==='node' && path.basename(path.dirname(process.execPath))==='bin'
      && !existsSync(path.join(path.dirname(process.execPath),'wombat-native'))) return process.execPath;
  // The macOS system Python launcher can prompt for installation.
  for (const dir of ['/opt/homebrew/bin','/usr/local/bin']) {
    const file=path.join(dir,name);
    if (existsSync(file)) return file;
  }
  if (name!=='python3' && name!=='python') return;
  const root=path.join(homedir(),'.local/share/uv/python');
  const suffix='-macos-'+(process.arch==='arm64'?'aarch64':'x86_64')+'-none';
  try {
    if (realpathSync(root)!==root) return;
    const builds=readdirSync(root,{withFileTypes:true}).filter(item=>item.isDirectory() &&
      /^cpython-3\.\d+\.\d+-/.test(item.name) && item.name.endsWith(suffix));
    for (const build of builds.sort((a,b)=>b.name.localeCompare(a.name,'en',{numeric:true}))) {
      const dir=path.join(root,build.name,'bin');
      const file=path.join(dir,name);
      if (existsSync(file) && path.dirname(realpathSync(file))===dir) return file;
    }
  } catch { /* Optional managed Python installation. */ }
}

export async function discover(project:string,signal:AbortSignal,names:readonly string[],raw=process.env.WOMBAT_TOOLS) {
  signal.throwIfAborted();
  if (!names.length) return [];
  let overrides:unknown={};
  if (raw!==undefined) {
    if (raw.length>8192) throw invalid();
    try {overrides=JSON.parse(raw);} catch {throw invalid();}
  }
  if (!object(overrides) || Array.isArray(overrides)) throw invalid();
  const tools:Tool[]=[];
  for (const name of [...new Set(names)].sort()) {
    signal.throwIfAborted();
    if (!Object.hasOwn(checks,name)) continue;
    const override=Object.hasOwn(overrides,name);
    const file=override?overrides[name]:process.platform==='darwin'?installed(name):undefined;
    if (!override && !file) continue;
    if (typeof file!=='string' || !path.isAbsolute(file) || within(project,file)) throw invalid(name);
    try {
      const binary=realpathSync(file);
      if (path.basename(path.dirname(binary))!=='bin' || !statSync(binary).isFile()) throw invalid(name);
      accessSync(binary,constants.X_OK);
      const prefix=path.dirname(path.dirname(binary));
      const read=[binary];
      if (name==='node' && process.platform==='darwin' && existsSync('/System/Library/OpenSSL/openssl.cnf'))
        read.push('/System/Library/OpenSSL/openssl.cnf');
      for (const part of ['lib','share','Python']) {
        const item=path.join(prefix,part);
        if (existsSync(item) && realpathSync(item)===item && prefix.split(path.sep).length>=5) read.push(item);
      }
      if (read.some(p=>within(project,p)||within(p,project))) throw invalid(name);
      tools.push({name,binary,read,sha256:await launcherDigest(binary,signal),version:'unknown'});
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CoreError) throw error;
      // No fallback. The caller reports which Task or Case requires the missing executable.
    }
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
