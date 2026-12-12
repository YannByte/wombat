import path from 'node:path';
import {CoreError,validateAgentRequest,agentRequestSchema,type AgentRequest} from '@wombat/protocol';
import {changeAction} from '../domains/change/index.js';
import {readCheck} from '../domains/check/index.js';
import {safeFile,caseSnapshot,sourceIdentity,readEvaluation,reviewReflection,openSuite} from '../domains/evaluation/index.js';
import {readRegularBytes,digest,projectRoot} from '../infra/workspace-files.js';
import {object} from '../infra/workspace-inventory.js';
export type Action=AgentRequest['params'];
export const policy={
  check:'auto',
  recheck:'auto',
  check_findings:'auto',
  change_review:'auto',
  change_recheck:'auto',
  case_list:'auto',
  case_get:'auto',
  evaluation_status:'auto',
  exploration_status:'auto',
  suite_status:'auto',
  reflection_review:'auto',
  lesson_query:'auto',
  lesson_review:'auto',
  report_render:'auto',
  propose:'auto',
  evaluation_plan:'auto',
  suite_plan:'auto',
  lesson_propose:'auto',
  lesson_holdout:'auto',
  case_draft:'gate',
  reflection:'gate',
  skill_evaluate:'gate',
  evaluation_run:'gate',
  evaluation_resume:'gate',
  evaluation_rerun:'gate',
  exploration_run:'gate',
  suite_run:'gate',
  suite_resume:'gate',
  change_apply:'gate',
  change_undo:'gate',
  change_reselect:'gate',
  case_save:'gate',
  case_update:'gate',
  case_refresh:'gate',
  case_archive:'gate',
  case_export:'gate',
  lesson_confirm:'gate',
  lesson_suspend:'gate',
  agent_step:'session',agent_status:'session',agent_sessions:'session',
} satisfies Record<Action['action'],'auto'|'gate'|'session'>;

const specs=(agentRequestSchema.definitions as {Request:{oneOf:unknown}}).Request.oneOf as Array<{properties:Record<string,{const?:string}>;required:string[]}>;
export const actions=specs.filter(s=>!s.properties.action.const?.startsWith('agent_')).map(s=>({
  action:s.properties.action.const,required:s.required.filter(k=>k!=='action'),
  optional:Object.keys(s.properties).filter(k=>!s.required.includes(k)),
  choices:Object.fromEntries(Object.entries(s.properties).filter(([k,v])=>k!=='action'&&(v.const||'enum' in v)))
}));
export const invalid=()=>new CoreError('INVALID_ARGUMENT','Invalid session request or action.');
export function checked(params:unknown,project:string):Action {
  const req={method:'harness',params};
  if (!validateAgentRequest(req)) throw invalid();
  const p=req.params;
  if (!Object.hasOwn(policy,p.action)||policy[p.action]==='session') throw invalid();
  if ('project' in p && projectRoot(p.project)!==project) throw invalid();
  if ('checkId' in p && readCheck(p.checkId).result.project!==project) throw invalid();
  if ('reflectionId' in p && p.reflectionId && reviewReflection(p.reflectionId).project!==project) throw invalid();
  if (p.action==='check'&&(p.evidenceFile||p.sourceSkillRoots?.length||p.cwd&&projectRoot(p.cwd)!==project)) throw invalid();
  if ('userFiles' in p && p.userFiles?.length) throw new CoreError('OVERLAY_UNAVAILABLE','Select personal files directly in a plan.');
  for (const ref of [p,...Object.values(p),...('alternatives' in p?p.alternatives??[]:[])]) {
    if (object(ref)&&typeof ref.evaluationId==='string'&&readEvaluation(ref.evaluationId).plan.project!==project) throw invalid();
  }
  const changeId='changeId' in p?p.changeId:'receiptId' in p?p.receiptId.split('.')[0]:undefined;
  if (changeId && review(changeId).project!==project) throw invalid();
  return p;
}
function review(changeId:string,revision?:string) {
  return changeAction({action:'change_review',changeId,revision},()=>{throw invalid();},()=>{throw invalid();});
}
export function preview(p:Action,project:string) {
  if ('suiteRunId' in p && p.suiteRunId) {
    const s=openSuite(project,p.suiteRunId).result;
    const {mode,host,models,maxSessions,estimatedSessions,timeoutMs,effectiveScope,userFiles,changeId,revision}=s;
    const items=caseSnapshot(project);
    const rows=s.rows.map(({caseId,revision,target,status,reason})=>{
      const item=items.find(item=>item.caseId===caseId);
      if (!item || item.revision!==revision) throw new CoreError('CHANGE_CONFLICT','Review changed Cases.');
      return {caseId,revision,target,status,reason,inputs:item.inputs.map(i=>i.path),inputMode:item.inputMode};
    });
    const diff=changeId?review(changeId,revision).diff:undefined;
    return {mode,host,models,maxSessions,estimatedSessions,timeoutMs,effectiveScope,userFiles,changeId,revision,diff,rows};
  }
  const names='files' in p&&p.files?p.files:p.action==='case_draft'&&p.mode==='from_skill'?[p.target,...p.neighbors??[]]:
    p.action==='case_refresh'||p.action==='case_update'&&p.inputMode?caseSnapshot(project).find(c=>c.caseId===p.caseId)?.inputs.map(i=>i.path):[];
  const materials=names?.map(name=>{
    const {bytes,mode}=readRegularBytes(path.join(project,safeFile(name)),1024*1024);
    return {path:name,sha256:digest(bytes),executable:!!(mode&0o111)};
  });
  const source='source' in p&&p.source?sourceIdentity({source:p.source},project):undefined;
  const id='fromEvaluationId' in p?p.fromEvaluationId:'evaluationId' in p?p.evaluationId:'baseline' in p?p.baseline?.evaluationId:'verification' in p?p.verification?.evaluationId:undefined;
  const record=id?readEvaluation(id):undefined;
  if (record&&record.plan.project!==project) throw invalid();
  const plan=record?.plan;
  const failedEvidence=p.action==='case_draft'&&record?digest(JSON.stringify(record.runs.at(-1)??null)):undefined;
  const changeId='changeId' in p?p.changeId:'receiptId' in p?p.receiptId.split('.')[0]:plan?.changeId;
  const change=changeId?review(changeId,'revision' in p?p.revision:plan?.revision):undefined;
  return {materials,source,plan,failedEvidence,change:change&&{path:change.path,diff:change.diff,revision:change.revision,activationVersion:change.activationVersion,status:change.status}};
}
