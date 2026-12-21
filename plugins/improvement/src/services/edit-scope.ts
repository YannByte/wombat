import path from 'node:path';
import {CoreError} from '@wombat/protocol/contracts';
import {fingerprint} from '@wombat/runtime';
import {normalizeTree,type WorkspaceService} from '@wombat/workspace';
import type {Improver} from '../improver.js';
import type {ImprovementPlan} from './improvement-plan.js';

export type EditScope=NonNullable<NonNullable<ImprovementPlan['preview']>['editScope']>;
type Assets=WorkspaceService['assets'];
type Tree=ReturnType<Assets['componentTree']>;
const invalid=(message:string)=>new CoreError('INVALID_ARGUMENT',message);
export const editable=(scope:EditScope)=>scope.files.filter(f=>f.action!=='read').map(f=>f.path);

// The entry anchors the snapshot even when it is outside the edit grant.
// Never consult discovery again for an existing preview or an upgrade.
export function resolveScope(assets:Assets,method:Improver,request:{
    project:string;agent:string;target:string;goal:string;paths?:string[];
  },subjects:string[],frozen?:EditScope,suggest=false) {
  const {project,agent,goal,paths}=request;
  const chosen=frozen?frozen.files.filter(f=>f.action!=='read'):paths?paths.map(path=>({path,reason:'explicit'})):
    method.selectFiles?.({goal,subjects,entry:request.target,assets:assets.discoverComponents(project,agent)})??[];
  const names=chosen.map(f=>f.path).sort();
  if (!names.length || names.length>8 || new Set(names.map(p=>p.normalize('NFC').toLowerCase())).size!==names.length ||
      paths && fingerprint([...paths].sort())!==fingerprint(names))
    throw invalid('Choose distinct project files within the original scope.');
  const target=suggest && names.length===1 && !assets.layout.isSkill(names[0]) && assets.layout.editEntry(names[0])?names[0]:request.target;
  const companions=names.filter(p=>p!==target);
  for (const name of names) {
    const owner=assets.layout.skillOwner(agent,name);
    if (owner && owner!==target && !companions.includes(owner)) companions.push(owner);
  }
  const spec=assets.layout.component(agent,target);
  if (!spec) throw invalid('Choose a supported Agent entry.');
  const scope={project,agent,target,companions};
  const draft=suggest?{entryEditable:names.includes(target)}:undefined;
  const tree=companions.length?assets.componentTree(scope,draft):undefined;
  const asset=tree?assets.treeSnapshot(scope,undefined,draft):assets.baselineSnapshot(project,target);
  if (tree?.some(f=>f.before!==(f.path===target?asset.baseline:asset.additionalFiles?.find(a=>a.path===f.path)?.before)))
    throw new CoreError('CHANGE_CONFLICT','The files changed during discovery.');
  const files:EditScope['files']=(tree??[{path:target,before:asset.baseline,...spec}]).map(file=>{
    const selected=chosen.find(item=>item.path===file.path);
    if (!selected && file.path!==target && file.before===null)
      throw new CoreError('INVALID_ARGUMENT','Include the missing Skill entry.',{field:'paths',component:'skill',alternatives:[file.path]});
    return {path:file.path,components:[...file.components],trial:file.trial,
      action:!selected?'read':file.before===null?'create':'edit',reason:selected?.reason??'dependency'};
  });
  const dependencies=[...new Set([...files.filter(f=>f.action==='read').map(f=>f.path),
    ...asset.dependencies.map(d=>path.relative(project,d.path)).filter(p=>!names.includes(p))])].sort();
  const gaps=files.filter(f=>f.action!=='read' && f.trial==='unsupported').map(f=>'COMPONENT_UNAVAILABLE '+f.path);
  if (asset.contextGaps) gaps.push(...asset.contextGaps);
  const sha256=fingerprint({agent,asset,files:files.map(({reason,...file})=>file)});
  if (frozen && sha256!==frozen.sha256) throw new CoreError('CHANGE_CONFLICT','The frozen edit scope changed. Plan again.');
  const editScope:EditScope={source:frozen?.source??(paths?'explicit':'discovery'),files,dependencies,gaps,sha256};
  return {asset,tree,target,editScope,companions:tree?companions:undefined};
}

export function treeAccess(tree:Tree,current:{path:string;content:string}[],allowed:string[],dependencies?:string[]) {
  return {
    target:tree[0].path,editable:[...allowed],
    instruction:tree.find(f=>allowed.includes(f.path)&&f.components.includes('system-prompt'))?.path,
    changed:(path:string,content:string)=>current.find(file=>file.path===path)?.content!==content,
    normalize(content:string,files:unknown) {
      if (!allowed.includes(tree[0].path) && content!==(tree[0].before??'') ||
          Array.isArray(files) && files.some(f=>!allowed.includes(f?.path))) throw invalid('Edit only surface.editable paths.');
      return normalizeTree(tree,current,content,files,dependencies);
    },
  };
}

// Check the cumulative result independently of the method's decoder.
export function verifyEdit(scope:EditScope|undefined,tree:Tree,content:string,files?:{path:string;content:string}[]) {
  if (!scope) return;
  const allowed=editable(scope);
  for (const [index,file] of tree.entries()) {
    if (allowed.includes(file.path)) continue;
    const after=index?files?.find(f=>f.path===file.path)?.content??null:content;
    if (after!==(index?file.before:file.before??'')) throw invalid('A read-only file changed.');
  }
}
