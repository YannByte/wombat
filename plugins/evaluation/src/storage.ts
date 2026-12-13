import type {WorkspaceFiles,Probe,StoragePort} from '@wombat/runtime';

export interface EvaluationFiles extends WorkspaceFiles {
  userHome():string;
  probe:Probe;
  skillSandbox():{
    side(label:string,files:ReadonlyMap<string,string>):{home:string;root:string};
    close():void;
  };
  trialSandbox(id:string):{parent:string;home:string;workspace:string};
  trialFile(id:string,name?:string):string;
  publishTrial(id:string,name:string|undefined,bytes:Uint8Array|string):void;
  clearTrial(id:string):void;
  saveSkillReport(id:string,body:string):void;
}
export type EvaluationStorage=StoragePort<EvaluationFiles>;
