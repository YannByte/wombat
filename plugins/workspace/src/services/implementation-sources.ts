import {shellInvocations} from '../domain/shell.js';
import path from 'node:path';
import {within} from '@wombat/runtime';
import {localScript} from '../domain/command.js';
import {scopedPath,type Files,type Source} from '../domain/workspace-inventory.js';
import type {WorkspaceFacts} from './observations.js';

export type HarnessSource={source:string;kind:'instruction'|'skill'|'workflow'|'hook'|'guide';
  version:string;text:string;entries:string[]};

// The inventory, not an operation from a trace, determines which files may be read.
export function implementationSources(files:Files,project:string,inputs:WorkspaceFacts){
  const sources=new Map<string,HarnessSource>();
  let remaining=1024*1024,reads=0,partial=false;
  const scripts=inputs.workflows.scripts??{};
  function add(file:Source|undefined,kind:HarnessSource['kind'],entry?:string){
    if(!file||file.linkedTo||!within(project,file.source))return;
    const source=path.relative(project,file.source).split(path.sep).join('/');
    if(!source||source.length>320||/[\x00-\x1f\\:]/.test(source)||source.split('/').some(p=>
        ['node_modules','.git','.env','vendor','dist'].includes(p)||p.startsWith('.')&&!['.agents','.codex','.claude','.github'].includes(p)))return;
    if(!/\.(?:md|mjs|cjs|js|ts|sh|py|ps1)$/i.test(source))return;
    const prior=sources.get(source);
    if(prior){
      if(entry&&!prior.entries.includes(entry)&&prior.entries.length<32)prior.entries.push(entry);
      return;
    }
    const {text,fingerprint}=file;
    if(!text||!fingerprint||file.state!=='present'||sources.size>=96||Buffer.byteLength(text)>remaining||
        /\x00|-----BEGIN [^\n]*PRIVATE KEY-----|(?:sk-|ghp_|github_pat_)[\w-]{24,}/.test(text)){partial=true;return;}
    sources.set(source,{source,kind,version:fingerprint,text,entries:entry?[entry]:[]});
    remaining-=Buffer.byteLength(text);
  }
  for(const f of inputs.instructions.instructions)add(f,'instruction');
  for(const f of inputs.workflows.guards)if(path.basename(f.source)==='SKILL.md')add(f,'skill');
  for(const hook of inputs.hookTargets.targets)if(hook?.target?.kind==='script')add(hook.target.source,'hook');
  const declared=new Map<string,string[]>();
  for(const [entry,body] of Object.entries(scripts).slice(0,128)){
    if(typeof body!=='string'||!/^[\w:.-]{1,100}$/.test(entry))continue;
    const refs:string[]=[];
    declared.set(entry,refs);
    const view=body.length<=4096?shellInvocations(body):undefined;
    if(!view||view.relocated||view.commands.length>12){partial=true;continue;}
    for(const call of view.commands){
      if(call.uncertain)continue;
      const cmd=[call.executable,...call.args].join(' ');
      const child=call.script?.name;
      if(child&&Object.hasOwn(scripts,child))refs.push(child);
      const target=localScript(cmd.replace(/^node (?:--(?:import|require) [\w./-]+ )+/,'node '))?.[1];
      if(!target||!/^(?:\.\/)?(?:[\w-]+\/)*[\w.-]+\.(?:mjs|cjs|js|ts|sh|py|ps1)$/.test(target))continue;
      if(target.replace(/^\.\//,'').split('/').some(p=>p.startsWith('.')||['node_modules','vendor','dist'].includes(p)))continue;
      const name=scopedPath(project,project,target);
      if(!name||reads++>=96){partial=true;continue;}
      add(files.file(name),'workflow',entry);
    }
  }
  if(Object.keys(scripts).length>128)partial=true;
  // Resolve literal script aliases without evaluating Shell, following cycles or reading imports.
  for(const name of declared.keys()){
    const reachable=new Set([name]);
    for(const n of reachable)for(const child of declared.get(n)??[])reachable.add(child);
    for(const source of sources.values())if(source.entries.length<32&&!source.entries.includes(name)&&
      source.entries.some(e=>reachable.has(e)))source.entries.push(name);
  }
  for(const {file,fact} of inputs.workflows.commands){
    if(fact.target?.kind==='script')add(fact.target.source,'workflow');
    if(/\.md$/i.test(file.source))add(file,'guide');
  }
  for(const ref of inputs.references)if(ref.link.dependency&&ref.observed?.source.endsWith('.md'))add(ref.observed,'guide');
  return {sources:[...sources.values()],partial};
}
