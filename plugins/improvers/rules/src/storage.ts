import type {WorkspaceAccess,StoragePort} from '@wombat/runtime';

export interface RulesFiles extends WorkspaceAccess {
  publishCheck(project:string,id:string,body:string,verify:()=>void):void;
}
export type RulesStorage=StoragePort<RulesFiles>;
