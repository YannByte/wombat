import path from 'node:path';
import {CoreError,type Command} from '@wombat/protocol/contracts';
import {within} from '@wombat/runtime';
import type {StaticWorkspaceHost} from '../ports/host.js';
import type {WorkspaceStorage} from '../domain/workspace-target.js';
import {object,scopedPath,type Files,type Scope,type Source} from '../domain/workspace-inventory.js';
import {inspectionFiles} from '../domain/change/index.js';
import {staticHarness,type FactSource} from './static-harness.js';

type Query=Omit<Extract<Command,{action:'check'}>,'rules'|'action'>;

export function resolveScope(storage:WorkspaceStorage,project:string,directory?:string) {
  const io=storage.files;
  const root=io.canonical(project);
  const cwd=io.canonical(path.resolve(root,directory??'.'));
  if (!within(root,cwd) || !io.stat(root).isDirectory() || !io.stat(cwd).isDirectory())
    throw new CoreError('INVALID_ARGUMENT','Invalid workspace directory.');
  return {project:root,cwd};
}

// All rule inputs are plain records and arrays. Shared sources must stay identical
// across rules. Walk iteratively because package scripts can contain nested JSON.
function freezeFacts<T extends object>(facts:T):Readonly<T> {
  const pending=new Set<object>([facts]);
  for (const value of pending) {
    for (const child of Object.values(value)) if (child && typeof child==='object') pending.add(child);
    Object.freeze(value);
  }
  return facts;
}

export function observeHost(files:Files,scope:Scope,host:StaticWorkspaceHost,query:Query,
    roots:string[],needs:ReadonlySet<FactSource>) {
  const {project}=scope;
  const view=staticHarness(files,scope,host,roots,new Set(query.generatedTargets),needs);
  const {config,discovery,imports,manifests,dependencies}=view;
  const required=(needs.has('instructions')?query.requiredInstructions??[]:[]).map(entry=>{
    const target=scopedPath(project,project,entry);
    const file:Source=target?files.file(target):{state:'unknown',source:entry,detail:'Out of scope.'};
    const other=discovery.equivalent.get(file.source);
    return {entry,file,equivalent:other?files.file(other):undefined,truncated:discovery.truncated.has(file.source)};
  });
  const manifest=needs.has('configuration')||needs.has('workflows')?files.file(path.join(project,'package.json')):undefined;
  const data=manifest && needs.has('workflows')?files.json(manifest):undefined;
  const scripts=object(data)&&object(data.scripts)?data.scripts:undefined;
  const task=query.task;
  const hook=needs.has('activation')?task?.hook:undefined;
  const operations=needs.has('permissions')?
    [...new Set([task?.requiredOperation,task?.permissionLimit].filter((name):name is string=>!!name))]:[];
  const observations=hook||operations.length?host.observe(files,scope,config.hooks,config.records,{hook,operations},
    query.evidenceFile?scopedPath(project,project,query.evidenceFile):undefined):[];
  const hooks={hooks:config.hooks,facts:config.facts,
    records:config.records.map(({source,invalid})=>({source,invalid}))};
  const inputs=freezeFacts({
    configuration:[...config.facts,...manifest && needs.has('configuration')?host.bundle(files,scope,manifest):[]],
    instructions:{observed:discovery.observed,instructions:discovery.instructions,uncertain:discovery.uncertain,required},
    imports:imports.facts,
    manifests:manifests.facts,
    references:dependencies.links,
    workflows:{manifest,scripts,commands:dependencies.workflows,
      guards:[...config.records.map(r=>r.source),...imports.sources,...manifests.sources]},
    hooks,
    hookTargets:{config:hooks,targets:needs.has('hookTargets')?config.hooks.map(hook=>dependencies.hookTarget(hook)):[]},
    activation:observations.filter(item=>item.kind==='hook').filter(item=>item.name===hook),
    permissions:{task:{requiredOperation:task?.requiredOperation,permissionLimit:task?.permissionLimit},
      observations:observations.filter(item=>item.kind==='policy').filter(item=>operations.includes(item.operation))},
  } satisfies Record<FactSource,unknown>);
  return {scope,inputs,qualified:view.qualified,harness:view.harness,documents:view.documents,
    navigation:view.navigation,limits:view.limits,roots:manifests.roots};
}

export type WorkspaceFacts=ReturnType<typeof observeHost>['inputs'];

// One inventory for all selected hosts. Neither rule groups nor callers receive a file reader.
export function observeWorkspace(storage:WorkspaceStorage,host:StaticWorkspaceHost,query:Query,
    needs:ReadonlySet<FactSource>,signal?:AbortSignal) {
  const {project,cwd=project,configurationHosts,hostVersions={}}=query;
  const files=inspectionFiles(storage,project,signal,query.candidate);
  const hosts=configurationHosts??[host.defaultHost(files,project,hostVersions)];
  const roots=[...new Set((query.sourceSkillRoots??[]).map(value=>path.resolve(project,value)))];
  const conventional=path.join(project,'skills');
  if ((needs.has('manifests')||needs.has('references')||needs.has('workflows')) &&
      !roots.includes(conventional) && files.reference(conventional).state!=='missing') roots.unshift(conventional);
  const views=hosts.map(id=>observeHost(files,{project,cwd,host:id,hostVersion:hostVersions[id]},host,query,roots,needs));
  return {hosts,views,excluded:files.exclusions(),readFiles:files.readFiles()};
}
