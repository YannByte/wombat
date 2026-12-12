import { skillTarget,workspaceTarget } from '../../infra/workspace-target.js';
import path from 'node:path';
import { validateHarnessResult, CoreError, type AgentRequest, type CaseResult } from '@wombat/protocol';
import { projectRoot, readRegular } from '../../infra/workspace-files.js';
import { object } from '../../infra/workspace-inventory.js';
import { invalid, readEvaluation } from './records.js';
import { validateDraft } from './case-store.js';
import { correctionText } from './reflection.js';
import { advise } from './roles.js';
import { outsideProject, safeFile, withProbeDirectory } from './task-files.js';
import { sourceIdentity, type EvaluationPorts } from './task-plan.js';

export async function draftCase(r:Extract<AgentRequest['params'],{action:'case_draft'}>, ports:EvaluationPorts,outer?:AbortSignal) {
  const project=projectRoot(r.project);
  outsideProject(project);
  const signal=AbortSignal.any([AbortSignal.timeout(90000),...outer?[outer]:[]]);
  const host=ports.host(r.host);
  if (!host) throw new CoreError('ISOLATED_EXECUTION_UNAVAILABLE','No isolated model.');
  const skill=r.mode==='from_skill';
  if ((r.target!=='*'&&!workspaceTarget(r.target)) || !r.model.trim() || /[\x00-\x1f\x7f]/.test(r.model) ||
      (skill?(r.source||r.fromEvaluationId):!!r.source===!!r.fromEvaluationId||r.neighbors?.length)) throw invalid('Select exactly one source and a fixed model.');
  let evidence:unknown;
  if (skill) {
    evidence=[r.target,...r.neighbors??[]].map(name=>{
      if (!skillTarget.test(name)) throw invalid('Choose workspace Skills.');
      return {path:name,text:readRegular(path.join(project,safeFile(name)),32768).text};
    });
  } else if (r.source) evidence=correctionText(project,sourceIdentity(r,project)!);
  else if (r.fromEvaluationId) {
    const record=readEvaluation(r.fromEvaluationId);
    const failures=record.runs.at(-1)?.trials.flatMap(t=>t.criteria.filter(c=>c.status==='fail'));
    if (record.plan.project!==project || !failures?.length) throw invalid('Select a failed task in this project.');
    evidence={prompt:record.request.prompt,failures};
  } else throw invalid('Choose a correction or failed evaluation.');
  const result:CaseResult={kind:'case',project,cases:[],attempts:[]};
  const binding=await withProbeDirectory((home,cwd)=>host.bind(home,cwd,r.model,signal));
  result.draft=await advise({host,binding,signal,model:r.model,timeoutMs:30000},result.attempts!,'drafter',
    {target:r.target,evidence},skill?
    'Return title and probes [{id,prompt,kind,split}]. Include positive, negative and explicit examples with development and holdout splits.':
    'Return title, prompt, files (relative inputs only), criteria [{id,purpose,kind,path}]. Include improve and preserve artifact checks.',
    value=>{
      if (!object(value)) return;
      const response={...result,draft:{...value,target:r.target,caseType:skill?'skill_trigger':'task'}};
      if (!validateHarnessResult(response) || response.kind!=='case' || !response.draft) return;
      const draft=response.draft;
      try { validateDraft(draft,r.source?.path); } catch { return; }
      if (skill ? !['positive','negative','explicit'].every(k=>draft.probes?.some(p=>p.kind===k)) ||
          new Set(draft.probes?.map(p=>p.split)).size!==2 :
          !['improve','preserve'].every(k=>draft.criteria?.some(c=>c.purpose===k))) return;
      return draft;
    });
  if (!result.draft) result.gap=result.attempts?.at(-1)?.reason??'DRAFT_UNAVAILABLE';
  return result;
}
