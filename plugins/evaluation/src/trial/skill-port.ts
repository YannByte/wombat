import type {EvaluationFiles} from '../storage.js';
import type {SkillDiscovery,ModelSettings,NativeSkill} from '@wombat/runtime';
import type {Agent} from '@wombat/workspace';
import type {SkillObservation,SkillProbeCase} from '../ports/execution.js';

export interface SkillSide {
  root:string;
  version(signal:AbortSignal):Promise<string>;
  list(signal:AbortSignal):ReturnType<SkillDiscovery['list']>;
  observe(model:string,skill:NativeSkill|undefined,text:string|null,task:SkillProbeCase,
    signal:AbortSignal,settings:ModelSettings):Promise<SkillObservation>;
}
export type SkillProbeFactory=(create:EvaluationFiles['skillSandbox'],agent:Agent,reserve?:()=>void,trialTimeoutMs?:number)=>{
  side(label:string,contents:ReadonlyMap<string,string>):SkillSide;
  close():void;
};
