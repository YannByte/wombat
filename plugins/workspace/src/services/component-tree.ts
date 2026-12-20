import path from 'node:path';
import {JSON_SCHEMA,load} from 'js-yaml';
import {CoreError} from '@wombat/protocol/contracts';
import {digest} from '@wombat/runtime';
import {object} from '../domain/workspace-inventory.js';
import type {AssetFiles} from '../domain/workspace-target.js';
import {revisionDependencies} from '../domain/change/dependencies.js';
import {inspectTarget,type CandidateSnapshot} from './snapshot.js';

const invalid=(reason:string)=>new CoreError('INVALID_ARGUMENT',reason);
const conflict=()=>new CoreError('CHANGE_CONFLICT','The authorized Harness tree changed.');
type Scope={project:string;target:string;agent:string;companions:string[]};

export function componentTree(io:AssetFiles,scope:Scope) {
  const {project,target,agent,companions}=scope;
  const names=[target,...companions];
  const keys=names.map(name=>name.normalize('NFC').toLowerCase());
  if (!companions.length || companions.length>7 || new Set(keys).size!==keys.length ||
      keys.some(file=>keys.some(key=>file.startsWith(key+'/')))) throw invalid('Choose distinct component paths.');
  return names.map((name,i)=>{
    const spec=io.layout.component(agent,name);
    if (!spec || !i && spec.trial!=='native') throw invalid('Select a native entry first and only supported Harness files.');
    const {baseline}=inspectTarget(io,project,name,agent);
    return {path:name,before:baseline,...spec};
  });
}

export function treeSnapshot(io:AssetFiles,scope:Scope,prior?:CandidateSnapshot,draft=false):CandidateSnapshot {
  const [entry,...files]=componentTree(io,scope);
  const target=scope.target,project=io.canonical(scope.project);
  if (prior && (prior.baseline!==entry.before || prior.additionalFiles?.some(f=>
      !files.some(file=>file.path===f.path && file.before===f.before)))) throw conflict();
  const additionalFiles=files.map(file=>{
    const edited=prior?.additionalFiles?.find(item=>item.path===file.path);
    const unsupported=file.trial==='unsupported';
    if (unsupported && edited) throw invalid('The Agent cannot trial a changed component.');
    const after=edited?.after??file.before;
    if (file.trial==='session') {
      for (const text of [file.before,after]) if (!draft && text!==null && !file.validate?.(text))
        throw invalid('Invalid Agent session component: '+file.path);
      return {path:file.path,before:file.before,after,session:true};
    }
    return {path:file.path,before:file.before,after,unsupported};
  });
  const harness=[{path:target,after:prior?.candidate || entry.before},...additionalFiles.filter(f=>!f.unsupported)];
  const {guards,gaps}=revisionDependencies(io,project,harness.flatMap(file=>file.after===null?[]:
    [{path:path.join(project,file.path),after:file.after}]));
  if (gaps.length) throw new CoreError('CHANGE_UNVERIFIED','The Harness tree has missing dependencies.');
  return {project,target,companions:scope.companions,baseline:entry.before,candidate:prior?.candidate??'',activationVersion:prior?.activationVersion??1,
    dependencies:guards,additionalFiles};
}

type FileText={path:string;content:string};
type Tree=ReturnType<typeof componentTree>;
function frontmatter(content:string) {
  const match=/^---\r?\n([\s\S]*?)\r?\n---\s*\n(\s*\S)/.exec(content);
  if (!match) return;
  try {
    const meta=load(match[1],{schema:JSON_SCHEMA});
    if (object(meta) && typeof meta.description==='string' && meta.description.trim())
      return {description:meta.description.trim().replace(/\s+/g,' '),name:meta.name};
  } catch { /* Invalid YAML is a repairable proposal error. */ }
}

// Resolve omissions against the current branch. Only explicit, authorized text replacements are accepted.
export function normalizeTree(tree:Tree,current:FileText[],content:string,raw:unknown,dependencies:readonly string[]=[]) {
  if (!Array.isArray(raw) || raw.length>=tree.length) throw invalid('Use one replacement per companion.');
  const values=new Map(current.map(file=>[file.path,file.content]));
  const seen=new Set<string>();
  for (const item of raw) {
    if (!object(item) || Object.keys(item).length!==2 || typeof item.path!=='string' || typeof item.content!=='string' ||
        !tree.slice(1).some(f=>f.path===item.path) || seen.has(item.path)) throw invalid('Use distinct authorized companion paths.');
    values.set(item.path,item.content);
    seen.add(item.path);
  }
  if (content || tree[0].before!==null) values.set(tree[0].path,content);
  else values.delete(tree[0].path);
  const skills=[];
  for (const file of tree) {
    const text=values.get(file.path);
    if (text===undefined) continue;
    if (!text.trim() || text.includes('\0') || Buffer.byteLength(text)>131072 || Buffer.from(text).toString()!==text ||
        file.validate && !file.validate(text)) throw invalid('Invalid component text or native format: '+file.path);
    if (/\/(?:SKILL|AGENT)\.md$/.test(file.path)) {
      const meta=frontmatter(text);
      const name=file.path.split('/').at(-2)!;
      if (!meta || file.components.includes('skill') && meta.name!==undefined && meta.name!==name)
        throw invalid('Supply valid frontmatter with a description and matching Skill name: '+file.path);
      if (file.components.includes('skill')) skills.push({path:file.path,name,description:meta.description});
    }
    const root=/^([^/]+\/skills\/[^/]+)\//.exec(file.path)?.[1];
    if (root && !values.has(root+'/SKILL.md')) throw invalid('Include the Skill entry for '+file.path);
  }
  for (const [file,text] of values) {
    if (!file.endsWith('.md') && !file.endsWith('hooks.json')) continue;
    for (const [,ref] of text.matchAll(/\bpython3?\s+(?:\.\/)?((?:[\w.-]+\/skills\/[\w-]+\/)?scripts\/[\w.-]+\.py)\b/g)) {
      const local=path.posix.join(path.posix.dirname(file),ref);
      if (!values.has(ref) && !dependencies.includes(ref) && !(file.endsWith('/SKILL.md') && (values.has(local)||dependencies.includes(local))))
        throw invalid('Include the referenced helper in the authorized tree: '+ref);
    }
  }
  return {skills,files:tree.flatMap(file=>values.has(file.path)?[{path:file.path,content:values.get(file.path)!}]:[])};
}

export function treeEdit(project:string,tree:Tree,content:string,raw:unknown,dependencies:CandidateSnapshot['dependencies']=[]) {
  const {files}=normalizeTree(tree,[],content,raw,dependencies.map(d=>path.relative(project,d.path)));
  const additionalFiles:{path:string;before:string|null;after:string}[]=[];
  const guards=dependencies.map(({path,sha256})=>({path,sha256}));
  for (const file of tree) {
    const name=path.join(project,file.path);
    const after=files.find(item=>item.path===file.path)?.content??null;
    if (after===file.before) guards.push({path:name,sha256:after===null?null:digest(after)});
    else if (after===null) throw invalid('Deleting a component is not authorized.');
    else if (file!==tree[0]) additionalFiles.push({path:name,before:file.before,after});
  }
  const unverifiedPaths=tree.filter(file=>file.trial==='unsupported' &&
    additionalFiles.some(edit=>edit.path===path.join(project,file.path))).map(file=>file.path);
  return {guards,additionalFiles,...unverifiedPaths.length?{unverifiedPaths}:{}};
}
