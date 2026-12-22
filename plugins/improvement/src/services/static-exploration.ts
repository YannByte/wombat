import {repairEffects} from '../operations.js';
import type {Authorize} from '@wombat/runtime';
import type {Repair,WorkspaceService} from '@wombat/workspace';
import {CoreError,type Command,type ImprovementResult} from '../contracts.js';
import {isImprovementResult} from '../generated/validate-records.js';
import {runStatus} from '@wombat/evaluation';
import {digest, fingerprint, stampRun, elapsed, renew, note, object, type StepWindow} from '@wombat/runtime';
import type {ImprovementStorage} from '../storage.js';
import type {Improver,ImprovementRequest,ImprovementRequirements,MethodState,FindingRef,RevisionRef} from '../improver.js';
import {planMethod,runImprover} from '../engine.js';
import {explorationById} from './lifecycle.js';
import {explorationId} from './identity.js';

export type StaticRequest=Extract<Command|import('../operations.js').ResumeCommand,{checkId:string;action:'improvement_start'|'improvement_resume'}>;
type Source=FindingRef & {project:string};
export interface StaticChecks {
  inspect(source:Source):Repair|undefined;
  recheckCandidate(source:Source,id:string,candidate:RevisionRef):{recheckId:string;passed:boolean};
}

export function repairEvidence(storage:ImprovementStorage,source:Source & RevisionRef) {
  const {project,checkId,findingId,changeId,revision}=source;
  const record=explorationById(storage,project,explorationId(project,source));
  if (record?.kind!=='improvement' || record.status!=='stopped' || record.reason!=='RECHECK_PASSED') return;
  const [candidate]=record.candidates;
  const [attempt]=record.attempts;
  if (candidate?.changeId!==changeId || candidate.revision!==revision || !attempt?.recheckId ||
      attempt.revision?.changeId!==changeId || attempt.revision.revision!==revision) return;
  return {project,checkId,findingId,candidate,recheckId:attempt.recheckId};
}

type Progress={cursor?:MethodState;origin?:string;reason?:string;completedSteps:number};
type Frozen={scope:string;policy:ImprovementRequirements;progress:Progress};

function restore(value:unknown,conditions:object,attempts:ImprovementResult['attempts']):Frozen {
  if (!object(value) || !object(value.frozen) || !object(value.frozen.policy) ||
      typeof value.frozen.scope!=='string' || !object(value.frozen.progress) || value.seal!==fingerprint([conditions,value.frozen,attempts]))
    throw new CoreError('INVALID_RECORD','Static exploration plan or checkpoint changed.');
  return value.frozen as Frozen;
}

export async function staticExploration(storage:ImprovementStorage,method:Improver,checks:StaticChecks,
    register:WorkspaceService['registerRepair'],request:StaticRequest,signal:AbortSignal,
    assemblySha256:string,authorize:Authorize,step?:StepWindow):Promise<ImprovementResult> {
  const project=storage.files.projectRoot(request.project);
  const source={checkId:request.checkId,findingId:request.findingId};
  const id=explorationId(project,source);
  const attemptId=digest(id+'/1');
  const ws=storage.files.open(project);
  const row=storage(ws,db=>db.read('exploration',id));
  const prior=explorationById(storage,project,id);
  if (prior && (prior.kind!=='improvement' || prior.method!==method.id ||
      prior.methodRevision!==method.revision || prior.assemblySha256!==assemblySha256))
    throw new CoreError('CHANGE_CONFLICT','Improver binding changed.');
  if (request.action==='improvement_resume' && !prior) throw new CoreError('INVALID_ARGUMENT','Unknown exploration.');
  if (prior && request.action==='improvement_resume' && request.continueToken && request.continueToken!==prior.runState?.continueToken) return prior;
  if (prior && (prior.status!=='paused' || request.action==='improvement_start' || prior.segmentId!==request.segmentId)) return prior;
  const started=performance.now();
  const selected={project,...source};
  const edit=checks.inspect(selected);
  const timeoutMs=prior?.runState?.budget.timeoutMs??(request.action==='improvement_start'?request.timeoutMs:undefined)??60000;
  const budget={maxSessions:0,timeoutMs};
  const input:ImprovementRequest={workspace:project,target:edit?.path??source.findingId,
    goal:{description:edit?.goal??'Resolve finding',preserve:'Preserve unrelated workspace content'},
    scope:{editable:edit?[edit.path]:[]},feedback:[{kind:'finding',ref:source}],lessons:[],verification:'static',budget};
  const conditions={input,assemblySha256,method:method.id,revision:method.revision};
  const restored=prior?restore(row?.value,conditions,prior.attempts):undefined;
  const scope=authorize({operation:'improvement.start',project,effects:repairEffects,details:conditions},restored?.scope);
  const frozen:Frozen=restored??{scope,policy:planMethod(method,input),progress:{completedSteps:0}};
  const {policy,progress}=frozen;
  const spent=(prior?.runState?.usage.elapsedMs??0)+Math.ceil(performance.now()-started);
  const lease=storage.leases.acquire(project,Math.min(spent,timeoutMs),timeoutMs);
  const report:ImprovementResult={kind:'improvement',project,source,method:method.id,methodRevision:method.revision,assemblySha256,
    verification:{kind:'static',status:'pending',reason:'PENDING_RECHECK'},lessons:[],gaps:[],runState:prior?.runState,
    explorationId:id,segmentId:digest(lease.id),status:'running',attempts:prior?.attempts??[],candidates:[]};
  let revision=row?.version??0;
  const checkpoint=()=>{
    if (!renew(lease)) throw new CoreError('CHANGE_CONFLICT','The exploration lease expired.');
    const run={runState:report.runState,sessions:0,elapsedMs:elapsed(lease),segmentId:report.segmentId};
    const state=report.status==='stopped' && report.decision ?
      {status:'completed' as const,reason:report.decision==='review'?'goal_reached':'no_progress'}:
      runStatus(report,['EVALUATION_TIMEOUT']);
    stampRun(run,state,id,conditions,budget,[],undefined,progress.completedSteps);
    report.runState=run.runState;
    if (!isImprovementResult(report)) throw new CoreError('INVALID_RECORD','Invalid exploration result.');
    if (Buffer.byteLength(JSON.stringify(frozen))>2*1024*1024)
      throw new CoreError('RESOURCE_LIMIT','Static checkpoint exceeds the storage limit.');
    const seal=fingerprint([conditions,frozen,report.attempts]);
    revision=storage(ws,db=>db.save('exploration',id,{report,frozen,seal,lease:report.status==='running'?lease:undefined},revision));
  };
  const check=()=>{
    if (signal.aborted || !storage.leases.live(project,lease) ||
        storage(ws,db=>db.read('exploration',id)?.version)!==revision)
      throw new CoreError('CANCELLED','The exploration segment ended.');
    if (step?.admit(0)) throw new CoreError('CANCELLED','Step budget exhausted.');
    if (elapsed(lease)>=budget.timeoutMs) throw new CoreError('EVALUATION_TIMEOUT','Static verification timed out.');
  };
  const conflict=()=>new CoreError('CHECK_CONFLICT','Repair exceeds the selected scope.');
  const matches=(ref:FindingRef)=>ref.checkId===source.checkId && ref.findingId===source.findingId;
  try {
    checkpoint();
    check();
    let candidate:RevisionRef|undefined;
    let proof:ReturnType<StaticChecks['recheckCandidate']>|undefined;
    const outcome=await runImprover(method,{...policy,method:report.method,methodRevision:report.methodRevision},{
      signal,exploration:{...structuredClone(input),id,options:structuredClone(policy.options??{})},
      budget:{remaining:()=>({sessions:0,timeMs:Math.max(0,budget.timeoutMs-elapsed(lease))})},
      evidence:{list:()=>structuredClone(input.feedback),history:()=>structuredClone(report.attempts)},
      attempts:{progress(count){
        check();
        if (!Number.isSafeInteger(count) || count<progress.completedSteps || count>report.attempts.length) throw conflict();
        progress.completedSteps=count;
        checkpoint();
      }},
      checkpoint:{load:()=>({closed:signal.aborted,...structuredClone(progress)}),
        save(next){
          check();
          if (!note(next.reason) || next.origin!==undefined && !report.attempts.some(a=>a.attemptId===next.origin && a.revision))
            throw conflict();
          progress.origin=next.origin;
          progress.cursor=structuredClone(next.cursor);
          progress.reason=next.reason;
          checkpoint();
        }},
      revisions:{async register(batch){
        check();
        if (!('finding' in batch) || !matches(batch.finding) || !edit || candidate ||
            edit.project!==project || !matches(edit.checkEvidence)) throw conflict();
        candidate=report.attempts[0]?.revision;
        if (candidate) return;
        candidate=register(edit,attemptId);
        report.attempts=[{attemptId,revision:candidate,role:'repair',reason:'REGISTERED'}];
        checkpoint();
      }},
      checks:{inspect(ref){check();if (!matches(ref)) throw conflict();return !!edit;},
        recheck(attempt,ref){
          check();
          if (!candidate || attempt!==attemptId || proof || ref && !matches(ref)) throw conflict();
          proof=checks.recheckCandidate(selected,id,candidate);
          report.attempts[0].recheckId=proof.recheckId;
          checkpoint();
          return proof.passed;
        }},
    });
    check();
    const review=outcome.decision.kind==='review';
    if (review && (!proof?.passed || !candidate)) throw conflict();
    report.status='stopped';
    report.decision=outcome.decision.kind;
    report.reason=review?'RECHECK_PASSED':proof?'RECHECK_FAILED':outcome.reason;
    report.gaps=[...outcome.gaps];
    report.verification={kind:'static',status:proof?proof.passed?'passed':'failed':'unverified',
      reason:report.reason,recheckId:proof?.recheckId,attemptId:report.attempts[0]?.attemptId};
    if (candidate) report.attempts[0].reason=report.reason;
    if (review && candidate) report.candidates=[candidate];
    checkpoint();
    return report;
  } catch (error) {
    if (error instanceof CoreError && (error.code==='EVALUATION_TIMEOUT' || error.code==='CANCELLED') &&
        storage(ws,db=>db.read('exploration',id)?.version)===revision) {
      report.status=error.code==='CANCELLED'?'paused':'stopped';
      report.reason=step?.reason()??error.code;
      report.gaps=[report.reason];
      report.verification={kind:'static',status:report.status==='paused'?'pending':'unverified',reason:report.reason};
      checkpoint();
      return report;
    }
    throw error;
  } finally {storage.leases.release(lease);}
}
