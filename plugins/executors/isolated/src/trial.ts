import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import type {ExecutionContext,ExecutionSpec,Executor} from '@wombat/evaluation';
import {safeFile,snapshotPath} from '@wombat/workspace';
import {digest,type ExecutionScope,type SessionProvider,type SessionTurn} from '@wombat/runtime';
import {CoreError} from '@wombat/protocol/shared';

function assemble(spec:ExecutionSpec,location:ExecutionContext['location'],signal:AbortSignal) {
  const {task:{inputs},harness:{target,text}}=spec;
  signal.throwIfAborted();
  mkdirSync(location.parent, { mode: 0o700 });
  mkdirSync(location.home, { mode: 0o700 });
  mkdirSync(location.workspace, { mode: 0o700 });
  for (const input of inputs) {
    signal.throwIfAborted();
    if (digest(input.bytes)!==input.sha256) throw new CoreError('CHANGE_CONFLICT','Frozen input changed.');
    const file = path.join(location.workspace, snapshotPath(input.path));
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, input.bytes, { flag: 'wx', mode: input.executable ? 0o700 : 0o600 });
  }
  if (text !== null) {
    const file = path.join(location.workspace, snapshotPath(target));
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, text, { flag: 'wx', mode: 0o600 });
  }
  for (const file of spec.environment.overlay) {
    signal.throwIfAborted();
    if (digest(file.text)!==file.sha256)
      throw new CoreError('CHANGE_CONFLICT','Frozen overlay changed.');
    const dest=path.join(location.home,safeFile(file.target));
    mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
    writeFileSync(dest,file.text,{flag:'wx',mode:0o400});
  }
  signal.throwIfAborted();
}

type Sessions=(id:ExecutionSpec['agent'])=>Pick<SessionProvider,'open'>|undefined;

async function run(resolve:Sessions,spec:ExecutionSpec,context:ExecutionContext,signal:AbortSignal):Promise<SessionTurn> {
  const {location}=context;
  const sessions=resolve(spec.agent);
  if (!sessions) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing execution agent.');
  assemble(spec,location,signal);
  const session=await sessions.open({access:'workspace-write',home:location.home,cwd:location.workspace,inputs:spec.task.inputs,
    model:spec.model,binding:spec.binding,settings:spec.settings,signal});
  try {
    signal.throwIfAborted();
    return await session.send({text:spec.task.prompt});
  } finally {
    await session.close();
  }
}

export const localExecutor=(sessions:Sessions,scope:ExecutionScope):Executor=>({
  async execute(spec,context) {
    const started=performance.now();
    const deadline=Math.min(context.deadline,started+spec.environment.timeoutMs);
    return scope({signal:context.signal,deadline,step:context.step},async ({signal})=>{
      let turn:SessionTurn;
      try {
        turn=await run(sessions,spec,context,signal);
      } catch(error) {
        turn={status:'failed',commands:[],traceComplete:false,
          reason:error instanceof CoreError?error.code:'EVALUATION_EXECUTION_FAILED'};
      }
      if (signal.aborted) turn={...turn,status:'aborted',traceComplete:false,
        reason:!context.signal.aborted&&signal.reason?.name==='TimeoutError'?'EVALUATION_TIMEOUT':'CANCELLED'};
      const {status,threadId,turnId,usage,response,commands,traceComplete,reason}=turn;
      const artifacts=spec.task.outputs.map(name=>context.capture(name,status!=='completed'));
      const trace=context.seal(turn);
      return {status,actual:turn.actual,threadId,turnId,usage,response,commands,traceComplete,reason,artifacts,trace,
        durationMs:Math.ceil(performance.now()-started)};
    },context.clear);
  },
});
