import {mount,runRequest} from '@wombat/runtime';
import {nativePlugin,type Shape} from '@wombat/interface-native';
import {bindNative} from './native-host.js';

// Embedded at bundle time from the same schemas as the host validators.
declare const NATIVE_SCHEMAS:(Shape&{properties:{action:{const:string}}})[];

const controller=new AbortController();
for(const event of ['SIGINT','SIGTERM'] as const)
  process.once(event,()=>{controller.abort();process.stdin.destroy();});
try{
  const result=await runRequest(controller.signal,async ctx=>{
    await mount(ctx,[nativePlugin]);
    return ctx.nativeFrontend(process.argv.slice(2),process.stdin,bindNative(controller.signal,NATIVE_SCHEMAS));
  });
  process.stdout.write(result.json+'\n');
  process.exitCode=result.exit;
}catch{
  process.stdout.write(JSON.stringify({protocol:1,status:'blocked',error:{
    code:controller.signal.aborted?'CANCELLED':'UNAVAILABLE',recovery:'Check installation and current status before continuing.'
  }})+'\n');
  process.exitCode=1;
}
