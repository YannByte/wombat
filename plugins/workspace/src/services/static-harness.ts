import type { HarnessAsset } from '@wombat/protocol/contracts';
import { within } from '@wombat/runtime';
import path from 'node:path';
import { resolveHarness } from '../harness.js';
import {object,type Files,type Scope,type Source,type NativeFact} from '../domain/workspace-inventory.js';
import type { StaticWorkspaceAgent, Hook } from '../ports/agent.js';

import {commandFact,type CommandFact} from '../domain/command.js';
import {documentsFrom,resolveImports} from '../domain/documents.js';
import type {scanDocument} from '../domain/markdown.js';

function packagedPrompts(files: Files, project: string, data: unknown, limits:Set<string>): Source[] {
  if (!object(data) || !Array.isArray(data.files) || !data.files.some(entry => entry === 'prompts' || entry === './prompts')) return [];
  const directories = [path.join(project, 'prompts')];
  const documents: Source[] = [];
  for (const directory of directories) {
    const inventory = files.list(directory);
    if (!inventory?.complete) limits.add('A packaged prompt directory could not be listed completely.');
    for (const entry of inventory?.directories ?? []) directories.push(path.join(directory, entry));
    for (const entry of (inventory?.files ?? []).filter(name => /\.md$/i.test(name)).sort()) {
      const prompt = files.file(path.join(directory, entry));
      if (prompt.text !== undefined) documents.push(prompt);
    }
  }
  return documents;
}

export type FactSource='configuration'|'instructions'|'imports'|'manifests'|'references'|'workflows'|
  'hooks'|'hookTargets'|'activation'|'permissions';

export function staticHarness(files:Files,scope:Scope,agent:StaticWorkspaceAgent,sourceRoots:string[]=[],
    generated:ReadonlySet<string>=new Set(),selection?:ReadonlySet<FactSource>) {
  const wants=(key:FactSource)=>!selection || selection.has(key);
  const workflow=wants('workflows');
  const instructions=wants('instructions') || wants('imports') || workflow;
  const configuration=instructions || wants('configuration') || wants('hooks') || wants('hookTargets') ||
    wants('activation') || wants('permissions');
  const config:ReturnType<typeof agent.configuration>=configuration?agent.configuration(files,scope):{records:[],facts:[],hooks:[]};
  const discovery:ReturnType<typeof agent.instructions>=instructions?agent.instructions(files,scope,config):
    {instructions:[],observed:[],dependencies:[],equivalent:new Map(),truncated:new Set(),uncertain:false};
  const imports=resolveImports(files,scope.project,discovery.instructions,
    workflow||wants('imports')?agent.imports(scope.agent):undefined);
  const manifests:ReturnType<typeof agent.skills>=workflow||wants('references')||wants('manifests')
    ?agent.skills(files,scope,sourceRoots):{facts:[],roots:[],sources:[]};
  const {asset,relate,gap,finish}=resolveHarness(scope.agent,agent.surface(scope.agent),
    JSON.stringify([scope.project,scope.cwd,scope.agentVersion]));
  const ids=new Map<string,string>();
  const hooks=new Map<Hook,string>();
  function relative(source:string) {
    const value=path.relative(scope.project,source).split(path.sep).join('/');
    if (!value || !within(scope.project,source) || value!==value.normalize('NFC') || /[\\:\x00-\x1f\x7f]/.test(value)) {
      gap('An asset path could not be resolved unambiguously.');
      return;
    }
    return value;
  }
  function register(file:Source,kind:HarnessAsset['kind'],activation:HarnessAsset['activation'],
      availability:HarnessAsset['availability'],name=path.basename(file.source),nativeId?:string) {
    if (file.state==='missing') return;
    const source=relative(file.source);
    if (!source) return;
    const id=asset({kind,name,layer:'workspace',provider:scope.agent,path:source,nativeId,
      activation,fingerprint:file.fingerprint,availability:file.fingerprint?availability:'unconfirmed'});
    if (!nativeId) ids.set(file.source,id);
    return id;
  }
  for (const file of discovery.observed) {
    const owner=discovery.shadowedBy?.get(file.source);
    const selected=discovery.uncertain ? undefined :
      discovery.shadowedBy ? (owner ? discovery.instructions.find(entry=>entry.source===owner) : undefined) :
      discovery.instructions.find(entry=>path.dirname(entry.source)===path.dirname(file.source));
    const expected=!discovery.uncertain && discovery.instructions.includes(file);
    const shadowed=!discovery.uncertain && (discovery.shadowedBy ? Boolean(!expected && owner) : Boolean(selected && !expected && file.text?.trim()));
    const omitted=discovery.omitted?.has(file.source) || discovery.truncated.has(file.source);
    register(file,'instruction','always',expected?'expected':shadowed?'shadowed':omitted?'unconfirmed':'unconfirmed');
    const from=owner ? ids.get(owner) : (selected && ids.get(selected.source));
    const to=ids.get(file.source);
    if (shadowed && from && to) relate({kind:'overrides',from,to,state:'present'});
  }
  for (const reason of discovery.gaps??[]) gap(reason);
  for (const record of config.records)
    register(record.source,'configuration','always',record.invalid?'blocked':'expected');
  for (const hook of config.hooks) {
    const id=register(hook.source,'hook','event',hook.supported && !hook.valid?'blocked':'unconfirmed',
      hook.name,hook.name+'#'+hook.offset);
    if (id) hooks.set(hook,id);
  }
  for (const root of manifests.roots) {
    if (root.status==='partial' || root.status==='unconfirmed') gap('Incomplete Skill discovery at '+root.path);
  }
  const overrides:[string,string][]=[...(manifests.overrides??[]).map(([a,b]):[string,string]=>[a,b])];
  const shadowedSkills=new Set(overrides.map(([,b])=>b));
  for (const subject of manifests.facts) {
    const [source,winner]=subject.evidence;
    if (!source) continue;
    const file=files.file(source.source);
    const native=manifests.roots.some(root=>root.origin==='agent' && within(root.path,file.source));
    const name=path.basename(file.source)==='SKILL.md'?path.basename(path.dirname(file.source)):path.basename(file.source,'.md');
    const isShadowed=manifests.overrides ? shadowedSkills.has(source.source) : Boolean(winner);
    const availability=subject.state==='invalid'?'blocked':isShadowed?'shadowed':
      native && subject.state==='present'?'expected':'unconfirmed';
    register(file,'skill','on_demand',availability,name);
    if (!manifests.overrides && winner) overrides.push([winner.source,source.source]);
  }
  for (const reason of manifests.gaps??[]) gap(reason);
  for (const [a,b] of overrides) {
    const from=ids.get(a),to=ids.get(b);
    if (from && to) relate({kind:'overrides',from,to,state:'present'});
  }
  function reference(file:Source,observed:Source|undefined,required:boolean,condition:string,owner=file) {
    const from=ids.get(owner.source);
    if (!from) return;
    const target=observed && relative(observed.source);
    const state=observed?.state==='present' || observed?.state==='missing'?observed.state:'unknown';
    const to=observed && ids.get(observed.source);
    const edge={from,to,condition:owner===file?condition:relative(file.source)+'#'+condition,path:target,state:target?state:'unknown' as const,fingerprint:observed?.fingerprint};
    relate({...edge,kind:required?'requires':'references'});
    if (target && path.basename(owner.source)==='SKILL.md' && observed && within(path.dirname(owner.source),observed.source))
      relate({...edge,kind:'contains'});
  }
  function command(subject:Pick<NativeFact,'identity'|'state'|'evidence'>,file:Source,hook?:Hook,owner=file,required=true) {
    const from=hook?hooks.get(hook):ids.get(owner.source);
    if (!from) return;
    const evidence=subject.evidence[1];
    const target=evidence && relative(evidence.source);
    const locator=subject.identity.split('#').at(-1);
    relate({from,condition:owner===file?locator:relative(file.source)+'#'+locator,path:target,kind:hook?'triggers':required?'requires':'references',fingerprint:evidence?.fingerprint,
      state:target && (subject.state==='present'||subject.state==='missing'||subject.state==='blocked')?subject.state:'unknown'});
  }
  const hookTargets=new Map<Hook,CommandFact>();
  for (const hook of config.hooks) {
    if (!wants('hookTargets') || !hook.supported || !hook.valid || !hook.command) continue;
    const fact=commandFact(files,scope,hook.source,{...hook.target,offset:hook.offset,locator:hook.name},
      {hook:true,generated,cwd:hook.target.cwd});
    hookTargets.set(hook,fact);
    command(fact,hook.source,hook);
  }
  const documents:string[]=[],navigation:string[]=[],limits=new Set<string>();
  const workflows:{file:Source;fact:CommandFact;ancestors:Source[]}[]=[];
  const links:{file:Source;link:ReturnType<typeof scanDocument>['links'][number];value:string;
    observed?:Source;generatedTarget:boolean;ancestors:Source[]}[]=[];
  const visited=new Set<string>();
  const graph=new Map<string,{file:Source;commands:CommandFact[];links:{locator:string;required:boolean;follow:boolean;observed?:Source}[]}>();
  const isGenerated=(value:string,target?:string)=>generated.has(value) ||
    Boolean(target && generated.has(path.relative(scope.project,target).split(path.sep).join('/')));
  function traverse(roots:Source[],skill:boolean) {
    const scan=documentsFrom(files,scope.project,roots,(_,dep)=>
      dep.target&&!isGenerated(dep.value,dep.target)?files.reference(dep.target):undefined,visited);
    for (const {file,commands,links:references,ancestors} of scan) {
      documents.push(file.source);
      const facts=workflow?commands.map(ref=>commandFact(files,scope,file,ref,{generated})):[];
      for (const fact of facts) workflows.push({file,fact,ancestors:ancestors()});
      for (const {link,value,target,observed} of references) {
        if (!link.dependency && /\.md$/i.test(value) && observed?.text!==undefined) navigation.push(observed.source);
        if (skill) links.push({file,link,value,observed,generatedTarget:isGenerated(value,target),ancestors:ancestors().slice(0,10)});
      }
      graph.set(file.source,{file,commands:facts,links:references.map(({link,required,observed})=>({
        locator:link.locator,required,follow:link.dependency,observed,
      }))});
    }
  }
  if (workflow || wants('references')) traverse(manifests.sources,true);
  if (workflow) {
    traverse(imports.sources,false);
    traverse(packagedPrompts(files,scope.project,files.json(files.file(path.join(scope.project,'package.json'))),limits),false);
  } else if (wants('imports')) {
    for (const file of imports.sources) graph.set(file.source,{file,commands:[],links:[]});
  }

  // Native imports are resolved by the agent. Keep the same ownership
  // chain when an imported document in turn references local materials.
  for (const link of imports.links) graph.get(link.from)?.links.push(link);

  // Parse each document once, then propagate each asset's ownership independently.
  // An optional path cannot turn a nested dependency into a requirement.
  for (const {file:owner} of graph.values()) {
    if (!ids.has(owner.source)) continue;
    const seen=new Map<string,boolean>();
    const queue=[{source:owner.source,required:true}];
    for (const {source,required} of queue) {
      files.checkCancellation();
      const document=graph.get(source);
      if (!document || seen.get(source) || seen.has(source)&&!required) continue;
      seen.set(source,required);
      for (const fact of document.commands) command(fact,document.file,undefined,owner,required);
      for (const {locator,required:mandatory,follow,observed} of document.links) {
        const needed=required && mandatory;
        reference(document.file,observed,needed,locator,owner);
        if (follow && observed && !ids.has(observed.source))
          queue.push({source:observed.source,required:needed});
      }
    }
  }
  for (const reason of limits) gap(reason);
  return {config,discovery,imports,manifests,harness:finish(),documents,navigation,limits,
    dependencies:Object.freeze({hookTarget:(hook:Hook)=>hookTargets.get(hook),
      workflows:Object.freeze(workflows),links:Object.freeze(links)})};
}
