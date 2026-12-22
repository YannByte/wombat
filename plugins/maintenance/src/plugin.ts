import {defineComponent} from 'cordis';
import {CoreError} from '@wombat/runtime/contracts';
import {inspect,type DoctorFacts} from './doctor.js';
import type {UpdateResult} from './update.js';

export type MaintenanceRequest={action:'doctor'}|{action:'check'|'update';version:string};
export type MaintenanceResult={action:'doctor';facts:DoctorFacts}|UpdateResult;
interface Config {entryFile:string; version:string; envPath:string; baseUrl?:string}
type Service=(request:MaintenanceRequest)=>Promise<MaintenanceResult>;
declare module 'cordis' {
  interface Context {maintenance:Service;requestSignal:AbortSignal}
}

// Bind precisely one operation. Never spread front-end values into trusted settings.
export function maintenancePlugin(action:MaintenanceRequest['action'],config:Config) {
  return defineComponent({
    name:'maintenance.'+action,revision:1,inject:['requestSignal'],
    apply(ctx){
      ctx.provide('maintenance',async request=>{
        if(request.action!==action)throw new CoreError('CAPABILITY_UNAVAILABLE','maintenance');
        if(request.action==='doctor')return {action:'doctor',facts:inspect(config.entryFile,config.version,config.envPath)};
        if(action!=='check'&&action!=='update')throw new CoreError('INVALID_ARGUMENT','maintenance');
        const {updateInstalled}=await import('./update.js');
        return updateInstalled({entryFile:config.entryFile,baseUrl:config.baseUrl,check:action==='check',
          version:request.version,signal:ctx.requestSignal});
      });
    }
  });
}
