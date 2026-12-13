import type {WorkspaceAccess} from '@wombat/runtime';

export interface ReportFiles extends WorkspaceAccess {
  saveReport(project:string,id:string,html:string):string;
}
