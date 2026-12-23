import path from 'node:path';
import type {EnvironmentProvider,TrialEnvironment} from '@wombat/runtime';
import type {ExecutionSpec,TrialRunner} from './types.js';
import {safeFile,snapshotPath} from '@wombat/workspace';
import {digest,fingerprint,type ExecutionScope,type SessionProvider,type SessionTurn} from '@wombat/runtime';
import {CoreError} from '@wombat/runtime/contracts';

function assemble(spec:ExecutionSpec,environment:TrialEnvironment,signal:AbortSignal) {
  const {task:{inputs},harness:{target,text}}=spec;
  signal.throwIfAborted();
  for (const input of inputs) {
    signal.throwIfAborted();
    if (digest(input.bytes)!==input.sha256) throw new CoreError('CHANGE_CONFLICT','Frozen input changed.');
    const file=snapshotPath(input.path);
    environment.write(file,input.bytes,input.executable?'executable':'input');
    if (digest(environment.read(file))!==input.sha256) throw new CoreError('CHANGE_CONFLICT','Input copy changed.');
  }
  if (text !== null) {
    const file=snapshotPath(target);
    environment.write(file,text,'input');
    if (digest(environment.read(file))!==digest(text)) throw new CoreError('CHANGE_CONFLICT','Harness copy changed.');
  }
  for (const file of spec.environment.overlay) {
    signal.throwIfAborted();
    if (digest(file.text)!==file.sha256)
      throw new CoreError('CHANGE_CONFLICT','Frozen overlay changed.');
    environment.write(safeFile(file.target),file.text,'overlay');
  }
  signal.throwIfAborted();
}

type Sessions=(id:ExecutionSpec['agent'])=>Pick<SessionProvider,'open'|'delegatesCommands'>|undefined;

type Preparation=Pick<EnvironmentProvider,'prepare'>;

export const trialRevision=3;
export const interactionSha256=fingerprint({procedure:'native',revision:trialRevision,settings:{submissions:1}});

async function run(sessions:Pick<SessionProvider,'open'|'delegatesCommands'>,trial:TrialEnvironment,
    spec:ExecutionSpec,signal:AbortSignal):Promise<SessionTurn & {submittedSha256?:string}> {
  const {exec,...paths}=trial.session;
  // The runner created each directory from verified snapshot paths. Start there
  // so the Agent discovers nested instructions before it receives the task.
  const dir=spec.task.directory;
  if (dir) paths.cwd=path.join(paths.cwd,safeFile(dir));
  const environment=sessions.delegatesCommands?{...paths,exec}:paths;
  const session=await sessions.open({access:'workspace-write',environment,components:spec.harness.components,
    model:spec.model,binding:spec.binding,settings:spec.settings,signal});
  let turn:SessionTurn|undefined;
  try {
    signal.throwIfAborted();
    const message={text:spec.task.prompt};
    turn=await session.send(message);
    if(dir && turn.instructionSources)turn.instructionSources=turn.instructionSources.map(source=>({
      ...source,path:path.posix.join(dir,source.path),
    }));
    return Object.assign(turn,{submittedSha256:digest(message.text)});
  } finally {
    try { await session.close(); }
    catch (error) {
      if (!turn) throw error;
      turn.status='failed';
      turn.traceComplete=false;
      turn.reason='SESSION_CLOSE_FAILED';
    }
  }
}

export function createTrialRunner(sessions:Sessions,scope:ExecutionScope,provider:Preparation):TrialRunner {
  return async(spec,context)=>{
    let instance:TrialEnvironment|undefined;
    const started=performance.now();
    const deadline=Math.min(context.deadline,started+spec.environment.timeoutMs);
    return scope({signal:context.signal,deadline,step:context.step},async ({signal})=>{
      let turn:SessionTurn & {submittedSha256?:string},environmentSha256:string|undefined,inputViews:ReadonlyMap<string,string>|undefined;
      try {
        const agent=sessions(spec.agent);
        if (!agent) throw new CoreError('CAPABILITY_UNAVAILABLE','Missing execution agent.');
        const {binding,project,reviewInputs}=spec.environment;
        const trial=instance=await provider.prepare(binding,{location:context.location,signal,project});
        if (trial.fingerprint!==binding.fingerprint)
          throw new CoreError('CHANGE_CONFLICT','The prepared environment differs from the plan.');
        environmentSha256=trial.fingerprint;
        assemble(spec,trial,signal);
        if (reviewInputs) inputViews=await trial.views(spec.task.inputs);
        turn=await run(agent,trial,spec,signal);
      } catch(error) {
        turn={status:'failed',commands:[],traceComplete:false,
          reason:error instanceof CoreError?error.code:'EVALUATION_EXECUTION_FAILED'};
      }
      if (signal.aborted) turn={...turn,status:'aborted',traceComplete:false,
        reason:!context.signal.aborted&&signal.reason?.name==='TimeoutError'?'EVALUATION_TIMEOUT':'CANCELLED'};
      const {status,threadId,turnId,usage,response,commands,traceComplete,reason}=turn;
      const artifacts=spec.task.outputs.map(name=>context.capture(name,status!=='completed'));
      const trace=context.seal(turn,environmentSha256,inputViews);
      return {status,submittedSha256:turn.submittedSha256,actual:turn.actual,threadId,turnId,usage,response,commands,traceComplete,reason,artifacts,trace,
        durationMs:Math.ceil(performance.now()-started)};
    },()=>instance?.release());
  };
}
