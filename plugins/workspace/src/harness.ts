import { createHash } from 'node:crypto';
import { CoreError, type Harness, type HarnessAsset } from '@wombat/protocol/contracts';

type Asset = Omit<HarnessAsset,'id'>;
type Relation = Harness['relations'][number];
export type Tree = readonly {root:HarnessAsset['layer'];path:string;sha256:string;executable:boolean}[];
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;

function filePath(value:string) {
  if (!value || value!==value.normalize('NFC') || /[\\:\x00-\x1f\x7f]/.test(value) ||
      value.split('/').some(part=>!part || part==='.' || part==='..')) throw invalid('Invalid asset path.');
  return value;
}

export function treeFingerprint(tree:Tree) {
  const entries=new Map<string,[string,string,boolean]>();
  for (const file of tree) {
    const name=file.root+':'+filePath(file.path);
    const key=name.toLowerCase();
    if (entries.has(key) || !/^[a-f0-9]{64}$/.test(file.sha256)) throw invalid('Ambiguous or invalid tree entry.');
    entries.set(key,[name,file.sha256,file.executable]);
  }
  return hash([...entries.values()].sort(([a],[b])=>order(a,b)));
}

// A static Harness describes what the agent should make available. Only trial evidence can prove activation.
export function resolveHarness(agent:Harness['agent'],surface:string,context:string) {
  const assets=new Map<string,HarnessAsset>();
  const gaps=new Set<string>();
  const relations=new Map<string,Relation>();
  function asset(input:Asset) {
    const {kind,layer,provider,nativeId}=input;
    if (!provider.trim() || (!input.path && !nativeId?.trim())) throw invalid('An asset needs a stable provider and locator.');
    const id=hash([agent,provider,layer,kind,input.path && filePath(input.path),nativeId]);
    const value={...input,id};
    const previous=assets.get(id);
    if (previous && hash(previous)!==hash(value)) throw invalid('Conflicting asset definitions.');
    assets.set(id,value);
    return id;
  }
  function relate(edge:Relation) {
    if (!assets.has(edge.from) || edge.to && !assets.has(edge.to)) throw invalid('Unknown asset reference.');
    if (edge.path) filePath(edge.path);
    if (!edge.to && !edge.path && edge.state!=='unknown') throw invalid('Missing relationship target.');
    const id=hash([edge.from,edge.kind,edge.to,edge.path,edge.condition]);
    const previous=relations.get(id);
    if (previous && hash(edge)!==hash(previous)) throw invalid('Conflicting dependency evidence.');
    relations.set(id,edge);
  }
  function finish():Harness {
    const body={
      agent,surface,assets:[...assets.values()].sort((a,b)=>order(a.id,b.id)),
      relations:[...relations].sort(([a],[b])=>order(a,b)).map(([,edge])=>edge),gaps:[...gaps].sort(),
    };
    return {...body,fingerprint:hash([context,body])};
  }
  return {asset,relate,gap:(description:string)=>gaps.add(description),finish};
}

export function affectedAssets(harness:Pick<Harness,'assets'|'relations'>,target:{path:string}|{id:string}) {
  const affected=new Set<string>();
  const reverse=new Map<string,string[]>();
  for (const asset of harness.assets) {
    if ('path' in target?asset.path===target.path:asset.id===target.id) affected.add(asset.id);
  }
  for (const edge of harness.relations) {
    if ('path' in target && edge.path===target.path) affected.add(edge.from);
    if (!edge.to) continue;
    const dependency=edge.kind==='provides'?edge.from:edge.to;
    const dependent=edge.kind==='provides'?edge.to:edge.from;
    const children=reverse.get(dependency)??[];
    children.push(dependent);
    reverse.set(dependency,children);
  }
  for (const id of affected) for (const dependent of reverse.get(id)??[]) affected.add(dependent);
  return harness.assets.filter(asset=>affected.has(asset.id));
}

export function checkDependencies(harness:Pick<Harness,'assets'|'relations'>,selected:readonly string[]) {
  const reached=new Set(selected);
  const blocked:Relation[]=[];
  const edges=new Map<string,Relation[]>();
  for (const edge of harness.relations) {
    if (edge.kind!=='requires' && edge.kind!=='triggers' && edge.kind!=='provides') continue;
    const from=edge.kind==='provides'?edge.to:edge.from;
    if (!from) continue;
    const targets=edges.get(from)??[];
    targets.push(edge);
    edges.set(from,targets);
  }
  const assets=new Map(harness.assets.map(item=>[item.id,item]));
  for (const id of reached) {
    if (!assets.has(id)) throw invalid('Unknown dependency root.');
    for (const edge of edges.get(id)??[]) {
      const next=edge.kind==='provides'?edge.from:edge.to;
      if (edge.state!=='present' || next && assets.get(next)?.availability!=='expected') blocked.push(edge);
      if (next) reached.add(next);
    }
  }
  return {assets:[...reached],blocked};
}
