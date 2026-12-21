import type {WorkspaceAccess,StoragePort} from '@wombat/runtime';

export interface DiagnosisFiles extends WorkspaceAccess {
  publishCheck(project:string,id:string,body:string,verify:()=>void):void;
}
export type DiagnosisStorage=StoragePort<DiagnosisFiles>;
