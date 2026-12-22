import { isCaseResult } from '../generated/validate-records.js';
import type {EvaluationFiles} from '../storage.js';
import {settings} from '@wombat/runtime';
import { object, validateDraft } from '@wombat/workspace';
import { CoreError, type Command, type CaseResult } from '../contracts.js';
import path from 'node:path';
import type { verifiedFailures } from './case-source.js';
import { invalid } from './records.js';
import {bindReadSession} from '@wombat/runtime';
import type {StructuredCall} from '@wombat/runtime';
import { outsideProject, safeFile } from './task-files.js';
import type {EvaluationPorts} from './task-plan.js';

export async function draftCase(io:EvaluationFiles, r:Extract<Command,{action:'case_draft'}>, ports:Pick<EvaluationPorts,'authorize'|'assets'> & {role:NonNullable<EvaluationPorts['role']>;advise:StructuredCall},
  outer?:AbortSignal,verified?:ReturnType<typeof verifiedFailures>) {
  const project=io.projectRoot(r.project);
  outsideProject(io, project);
  const signal=AbortSignal.any([AbortSignal.timeout(90000),...outer?[outer]:[]]);
  const agent=ports.role(r.agent);
  if (!agent) throw new CoreError('ISOLATED_EXECUTION_UNAVAILABLE','No isolated model.');
  const skill=r.mode==='from_skill';
  if (r.fromRunId&&!r.fromEvaluationId || (r.target!=='*'&&!ports.assets.layout.accepts(r.target)) || !r.model.trim() || /[\x00-\x1f\x7f]/.test(r.model) ||
      (skill?(r.source||r.fromEvaluationId):!!r.source===!!r.fromEvaluationId||r.neighbors?.length)) throw invalid('Select exactly one source and a fixed model.');
  let evidence:unknown;
  if (skill) {
    evidence=[r.target,...r.neighbors??[]].map(name=>{
      if (!ports.assets.layout.isSkill(name)) throw invalid('Choose workspace Skills.');
      return {path:name,text:io.readRegular(path.join(project,safeFile(name,ports.assets.layout.directories)),32768).text};
    });
  } else if (r.source) evidence=ports.assets.correctionText(project,ports.assets.sourceIdentity(r,project)!);
  else if (r.fromEvaluationId) {
    if (verified?.evaluationId!==r.fromEvaluationId || verified.project!==project || verified.target!==r.target)
      throw invalid('Select verified failure evidence for this project and target.');
    evidence=verified.evidence;
  } else throw invalid('Choose a correction or failed evaluation.');
  const result:CaseResult={kind:'case',project,cases:[],attempts:[]};
  const {binding,session:reader}=await bindReadSession(io.probe,agent,r,signal);
  const maxAttempts=2;
  ports.authorize?.({effects:['model'],project,operation:'case.draft',
    bindings:{models:[r.model],sessions:maxAttempts},details:{request:r,references:verified?.references,evidence,role:'drafter',sessions:maxAttempts,
    timeoutMs:90000,isolation:binding.isolation,agentVersion:binding.version}});
  result.draft=await ports.advise({maxAttempts,agent:r.agent,session:reader,binding,signal,model:r.model,...settings(r),timeoutMs:30000},result.attempts!,'drafter',
    {target:r.target,evidence},skill?
    'Return title and probes [{id,prompt,kind,split}]. Include positive, negative and explicit examples with development and holdout splits.':
    'Return title, prompt, files (relative inputs only), criteria [{id,purpose,kind,path}]. Include improve and preserve artifact checks.',
    value=>{
      if (!object(value)) return;
      const response={...result,draft:{...value,target:r.target,caseType:skill?'skill_trigger':'task'}};
      if (!isCaseResult(response) || response.kind!=='case' || !response.draft) return;
      const draft=response.draft;
      try { validateDraft(ports.assets.layout,draft,r.source?.path); } catch { return; }
      if (skill ? !['positive','negative','explicit'].every(k=>draft.probes?.some(p=>p.kind===k)) ||
          new Set(draft.probes?.map(p=>p.split)).size!==2 :
          !['improve','preserve'].every(k=>draft.criteria?.some(c=>c.purpose===k))) return;
      return draft;
    });
  if (!result.draft) result.gap=result.attempts?.at(-1)?.reason??'DRAFT_UNAVAILABLE';
  return result;
}
