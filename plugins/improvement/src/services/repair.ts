import type {Repair,WorkspaceService} from '@wombat/workspace';
import {CoreError,type Command,type ImprovementResult} from '@wombat/protocol/contracts';
import {isImprovementResult} from '@wombat/protocol/records';
import {digest,fingerprint} from '@wombat/runtime';
import type {ImprovementStorage} from '../storage.js';
import {runMethod,type Improver,type ImprovementOutcome} from '../improver.js';
import {explorationById} from './lifecycle.js';
import {explorationId} from './identity.js';

export type RepairRequest=Extract<Command,{action:'improvement_repair'}>;
type Source=Pick<RepairRequest,'project'|'checkId'|'findingId'>;
type Candidate=ImprovementResult['candidates'][number];
export type RepairContext=Readonly<Source & {
  explorationId:string;
  register(edit:Repair):Candidate;
}>;
export type RepairOutcome=ImprovementOutcome;

export function repairEvidence(storage:ImprovementStorage,source:Source & Candidate) {
  const {project,checkId,findingId,changeId,revision}=source;
  const record=explorationById(storage,project,explorationId(project,source));
  if (record?.kind!=='improvement' || record.status!=='stopped' || record.reason!=='RECHECK_PASSED') return;
  const [candidate]=record.candidates;
  const [attempt]=record.attempts;
  if (candidate?.changeId!==changeId || candidate.revision!==revision || !attempt?.recheckId ||
      attempt.revision?.changeId!==changeId || attempt.revision.revision!==revision) return;
  return {project,checkId,findingId,candidate,recheckId:attempt.recheckId};
}

export async function runRepair(storage:ImprovementStorage,method:Improver,
    register:WorkspaceService['registerRepair'],request:RepairRequest,signal:AbortSignal,
    assemblySha256:string):Promise<ImprovementResult> {
  const project=storage.files.projectRoot(request.project);
  const source={checkId:request.checkId,findingId:request.findingId};
  const id=explorationId(project,source);
  const attemptId=digest(id+'/1');
  const ws=storage.files.open(project);
  const version=storage(ws,db=>db.read('exploration',id)?.version??0);
  const prior=explorationById(storage,project,id);
  if (prior && (prior.kind!=='improvement' || prior.method!==method.id || prior.assemblySha256!==assemblySha256))
    throw new CoreError('CHANGE_CONFLICT','Improver binding changed.');
  if (prior && prior.status!=='paused') return prior;
  const lease=storage.leases.acquire(project,0,Number.MAX_SAFE_INTEGER);
  const report:ImprovementResult={kind:'improvement',project,source,method:method.id,assemblySha256,
    explorationId:id,segmentId:digest(lease.id),status:'running',attempts:prior?.attempts??[],candidates:[]};
  let revision=version;
  const checkpoint=()=>{
    if (!isImprovementResult(report)) throw new CoreError('INVALID_RECORD','Invalid exploration result.');
    revision=storage(ws,db=>db.save('exploration',id,{report,lease:report.status==='running'?lease:undefined},revision));
  };
  const check=()=>{
    if (signal.aborted || !storage.leases.live(project,lease) ||
        storage(ws,db=>db.read('exploration',id)?.version)!==revision)
      throw new CoreError('CANCELLED','The exploration segment ended.');
  };
  try {
    // Publish identity before crossing into Workspace. On recovery the durable
    // operation ID retrieves the registered revision even after a process exit.
    checkpoint();
    let registered:Candidate|undefined;
    const finding:RepairContext={project,...source,explorationId:id,register(edit) {
      check();
      if (registered || edit.project!==project || edit.checkEvidence.checkId!==source.checkId ||
          edit.checkEvidence.findingId!==source.findingId)
        throw new CoreError('CHECK_CONFLICT','Repair exceeds the selected scope.');
      registered=register(edit,attemptId);
      const expected=report.attempts[0]?.revision;
      if (expected && fingerprint(expected)!==fingerprint(registered))
        throw new CoreError('CHANGE_CONFLICT','Registered revision changed.');
      report.attempts=[{attemptId,revision:registered,role:'repair',reason:'REGISTERED'}];
      checkpoint();
      return {...registered};
    }};
    const outcome=await runMethod(method,report.method,{signal,explorationId:id,finding,
      remaining:()=>({sessions:0,timeMs:0}),history:()=>structuredClone(report.attempts)});
    check();
    const [candidate]=outcome.candidates;
    if (outcome.candidates.length>1 || candidate?.changeId!==registered?.changeId ||
        candidate?.revision!==registered?.revision || !outcome.reason && (!registered || !outcome.recheckId))
      throw new CoreError('CHANGE_UNVERIFIED','Missing or mismatched repair evidence.');
    report.status='stopped';
    report.reason=outcome.reason??'RECHECK_PASSED';
    if (registered) report.attempts=[{attemptId,role:'repair',revision:registered,
      reason:report.reason,recheckId:outcome.recheckId}];
    if (!outcome.reason && candidate) report.candidates=[candidate];
    checkpoint();
    return report;
  } finally {storage.leases.release(lease);}
}
