import type {WorkspaceAccess,StoragePort} from '@wombat/runtime';

export interface InspectionFiles extends WorkspaceAccess {
  publishCheck(project:string,id:string,body:string,verify:()=>void):void;
}
export type InspectionStorage=StoragePort<InspectionFiles>;
