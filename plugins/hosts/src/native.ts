import {CoreError} from '@wombat/protocol/shared';
import {skillTarget,type Host,type WorkspaceHost} from '@wombat/workspace';
import type {HostCapabilities} from './surface.js';
import {configuration,discoverInstructions,observedTask,skills} from './static-workspace.js';

export function workspaceSurface(products:readonly HostCapabilities[],fallback:Host):WorkspaceHost {
  const product=(host:Host)=>{
    const selected=products.find(p=>p.id===host);
    if (!selected) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing host: '+host);
    return selected;
  };
  const surface=(host:Host)=>product(host).surface;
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
    defaultHost:(files,project,versions)=>products.find(p=>p.surface.matches?.(files,project,versions[p.id]))?.id??fallback,
    bundle:(files,scope,file)=>surface(scope.host).bundle?.(files,scope.project,file,files.json(file))??[],
    supportsRules({host,hostVersion}) {
      const range=surface(host).supportedVersion;
      return !range || !hostVersion || range.test(hostVersion);
    },
    configuration:(files,scope)=>configuration(surface(scope.host),files,scope),
    instructions:(files,scope,config)=>discoverInstructions(surface(scope.host),files,scope,config),
    imports:id=>surface(id).imports,
    skills:(files,scope,roots)=>skills(surface(scope.host),files,scope,roots),
    observe:(files,scope,hooks,config,task,selected)=>observedTask(surface(scope.host),files,scope,hooks,config,task,selected),
  }};
}
