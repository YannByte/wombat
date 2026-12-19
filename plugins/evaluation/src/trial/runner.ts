import type {EnvironmentProvider,TrialEnvironment} from '@wombat/runtime';
import type {ExecutionSpec,TrialRunner} from './types.js';
import type {Solver} from '../ports/solver.js';
import {safeFile,snapshotPath} from '@wombat/workspace';
import {digest,type ExecutionScope,type SessionProvider,type SessionTurn} from '@wombat/runtime';
import {sumUsage} from '../services/trial-usage.js';
import {CoreError} from '@wombat/protocol/shared';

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

function appendTurn(first:SessionTurn,next:SessionTurn):SessionTurn {
  if (first.threadId!==next.threadId || JSON.stringify(first.actual)!==JSON.stringify(next.actual))
    throw new CoreError('CHANGE_CONFLICT','The native session changed between turns.');
  const events=(turn:SessionTurn)=>turn.events??turn.commands.map(c=>({...c,kind:'command' as const}));
  return {...next,commands:[...first.commands,...next.commands],events:[...events(first),...events(next)],
    traceComplete:first.traceComplete && next.traceComplete,usage:sumUsage([first.usage,next.usage]),
    instructionSources:next.instructionSources??first.instructionSources,
    details:{
      commands:[...first.details?.commands??[],...next.details?.commands??[]],
      documents:next.details?.documents??first.details?.documents,
      timeline:[...first.details?.timeline??[],{turnId:first.turnId,response:first.response},...next.details?.timeline??[]],
    }};
}

async function run(sessions:Pick<SessionProvider,'open'|'delegatesCommands'>,trial:TrialEnvironment,
    spec:ExecutionSpec,signal:AbortSignal,solve:Solver):Promise<SessionTurn> {
  const {exec,...paths}=trial.session;
  const environment=sessions.delegatesCommands?{...paths,exec}:paths;
  const session=await sessions.open({access:'workspace-write',environment,
    model:spec.model,binding:spec.binding,settings:spec.settings,signal});
  let active=true, sending=false, turn:SessionTurn|undefined;
  try {
    signal.throwIfAborted();
    const result=await solve(spec.task.prompt,{
      async send(text) {
        signal.throwIfAborted();
        if (!active || sending || turn && turn.status!=='completed')
          throw new CoreError('CHANGE_CONFLICT','The trial session is unavailable.');
        sending=true;
        try {
          const next=await session.send({text});
          turn=turn?appendTurn(turn,next):next;
          const {status,response,reason}=turn;
          return {status,response,reason};
        } finally { sending=false; }
      },
    });
    if (!turn || sending || result.status!==turn.status || result.response!==turn.response || result.reason!==turn.reason)
      throw new CoreError('CHANGE_UNVERIFIED','Solver output does not match the session.');
    return turn;
  } catch(error) {
    if (!turn) throw error;
    return {...turn,status:'failed',traceComplete:false,reason:'SOLVER_FAILED'};
  } finally {
    active=false;
    try { await session.close(); }
    catch (error) {
      if (!turn) throw error;
      turn.status='failed';
      turn.traceComplete=false;
      turn.reason='SESSION_CLOSE_FAILED';
    }
  }
}

export function createTrialRunner(sessions:Sessions,scope:ExecutionScope,provider:Preparation,solve:Solver):TrialRunner {
  return async(spec,context)=>{
    let instance:TrialEnvironment|undefined;
    const started=performance.now();
    const deadline=Math.min(context.deadline,started+spec.environment.timeoutMs);
    return scope({signal:context.signal,deadline,step:context.step},async ({signal})=>{
      let turn:SessionTurn,environmentSha256:string|undefined,inputViews:ReadonlyMap<string,string>|undefined;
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
        turn=await run(agent,trial,spec,signal,solve);
      } catch(error) {
        turn={status:'failed',commands:[],traceComplete:false,
          reason:error instanceof CoreError?error.code:'EVALUATION_EXECUTION_FAILED'};
      }
      if (signal.aborted) turn={...turn,status:'aborted',traceComplete:false,
        reason:!context.signal.aborted&&signal.reason?.name==='TimeoutError'?'EVALUATION_TIMEOUT':'CANCELLED'};
      const {status,threadId,turnId,usage,response,commands,traceComplete,reason}=turn;
      const artifacts=spec.task.outputs.map(name=>context.capture(name,status!=='completed'));
      const trace=context.seal(turn,environmentSha256,inputViews);
      return {status,actual:turn.actual,threadId,turnId,usage,response,commands,traceComplete,reason,artifacts,trace,
        durationMs:Math.ceil(performance.now()-started)};
    },()=>instance?.release());
  };
}
