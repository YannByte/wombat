import {CoreError} from '@wombat/protocol/shared';
import {skillTarget,type Agent,type WorkspaceAgent} from '@wombat/workspace';
import type {AgentCapabilities} from './surface.js';
import {configuration,discoverInstructions,observedTask,skills} from './static-workspace.js';

export function workspaceSurface(products:readonly AgentCapabilities[],fallback:Agent):WorkspaceAgent {
  const product=(agent:Agent)=>{
    const selected=products.find(p=>p.id===agent);
    if (!selected) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing agent: '+agent);
    return selected;
  };
  const surface=(agent:Agent)=>product(agent).surface;
  return {source:id=>product(id).source,static:{
    instructionTarget:id=>surface(id).instructionTarget,
    matchesLayout(id,target) {
      const rules=surface(id);
      return target===rules.instructionTarget || skillTarget.test(target) &&
        rules.skillDirectories.some(root=>target.startsWith(root+'/'));
    },
    skillConflict:(id,target,others)=>surface(id).conflict?.(target,others)??(others.size>0),
    personalTarget:(id,path)=>surface(id).personalTarget?.(path),
    supportsOverlay:id=>!!surface(id).personalTarget,
    surface:id=>id+'.workspace@1',
    directories:id=>surface(id).skillDirectories,
    defaultAgent:(files,project,versions)=>products.find(p=>p.surface.matches?.(files,project,versions[p.id]))?.id??fallback,
    bundle:(files,scope,file)=>surface(scope.agent).bundle?.(files,scope.project,file,files.json(file))??[],
    supportsRules({agent,agentVersion}) {
      const range=surface(agent).supportedVersion;
      return !range || !agentVersion || range.test(agentVersion);
    },
    configuration:(files,scope)=>configuration(surface(scope.agent),files,scope),
    instructions:(files,scope,config)=>discoverInstructions(surface(scope.agent),files,scope,config),
    imports:id=>surface(id).imports,
    skills:(files,scope,roots)=>skills(surface(scope.agent),files,scope,roots),
    observe:(files,scope,hooks,config,task,selected)=>observedTask(surface(scope.agent),files,scope,hooks,config,task,selected),
  }};
}
