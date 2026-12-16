import {revisions,archivedContent,type Choice,type BatchContext} from './batch-context.js';
import {CoreError,type EvaluationTrial,type ExplorationResult,type ExplorationBatch} from '@wombat/protocol/contracts';
import {sameTrial} from './selection.js';
import {fingerprint,materialIndex,type ReviewFiles} from '@wombat/runtime';
import {sameAssessment} from '@wombat/evaluation';
import type {EvaluationEvidence} from '../service.js';
import {eligibility} from '../selection.js';

type Ref=ExplorationResult['baseline'];
type Citation=NonNullable<Choice['citations']>[number];
type EvidenceRef=Citation['reference'];
type AssessmentEntry={id:string;trace:{index:string};assessment:string};
type SampleEntry={caseId?:string;version?:string;repetition:number} & (
  {gap:string} | {purpose:string;before:AssessmentEntry;after:AssessmentEntry;
    comparisons:{criterionId:string;outcome:string;mandatory?:boolean}[];quality?:unknown}
);
const invalid=():never=>{throw new CoreError('CHANGE_CONFLICT','Could not verify the exploration history.');};

// The only durable identities are the owner's references. Generated names and
// citation keys are stable within this view, including after a handoff retry.
export function assessmentView(evaluation:EvaluationEvidence,bundle=false) {
  const files:ReviewFiles={};
  const citations=new Map<string,Citation>();
  const published=new Map<string,AssessmentEntry>();
  function add(id:string,ref:EvidenceRef,trial:EvaluationTrial) {
    if (ref.trialId!==trial.trialId) return invalid();
    const prior=published.get(fingerprint(ref));
    if (prior) return prior;
    const {files:materials,trace}=evaluation.reviewEvidence(trial,id,bundle);
    const criteria=trial.criteria.map(({reviews,...result},n)=>{
      const citation=id+'.'+(n+1);
      citations.set(citation,{reference:ref,criterionId:result.criterionId});
      return {...result,citation,reviews:reviews?.map(({attemptId,...details},k)=>{
        const attempt=trial.attempts?.find(a=>a.attemptId===attemptId && a.role==='grader');
        if (!attempt) return invalid();
        const key=citation+'.'+(k+1);
        citations.set(key,{reference:ref,criterionId:result.criterionId,attemptId});
        return {...details,citation:key,source:attempt.source,agent:attempt.agent,model:attempt.model};
      })};
    });
    const descriptor={id,trace,assessment:'evidence/'+id+'grade-index.json'};
    Object.assign(files,materials,materialIndex(id+'grade',{criteria}));
    published.set(fingerprint(ref),descriptor);
    return descriptor;
  }
  function resolve(keys:unknown) {
    if (!Array.isArray(keys) || !keys.length || keys.length>16 || new Set(keys).size!==keys.length) return;
    const result:Citation[]=[];
    for (const key of keys) {
      const citation=typeof key==='string' && citations.get(key);
      if (!citation) return;
      result.push(citation);
    }
    return result;
  }
  function localKey(item:Citation) {
    for (const [key,entry] of citations) {
      if (entry.criterionId===item.criterionId && entry.attemptId===item.attemptId &&
          fingerprint(entry.reference)===fingerprint(item.reference)) return key;
    }
  }
  return {files,add,resolve,localKey,lookup:(ref:EvidenceRef)=>published.get(fingerprint(ref))};
}

// Reconstruct from completed batches only. Neither a concurrent branch nor
// a partially registered proposal can add a file to this batch's view.
export function explorationView(input:BatchContext,round:ExplorationBatch,
    original:EvaluationTrial,originalContent:string|null,parent:Choice|undefined,bundle?:boolean) {
  const {report,plan,evaluation,ports,validation}=input;
  const {baseline}=report;
  const view=assessmentView(evaluation,bundle);
  const base=view.add(parent?'baseline':'trial',baseline,original);
  const position=report.batches.indexOf(round);
  if (position<0 || position!==report.batches.length-1) return invalid();
  const history=report.batches.slice(0,position);
  const branches=new Map<string,string>();
  const byRevision=new Map<string,string>();
  const locate=(ref:EvidenceRef)=>{
    const choice=history.flatMap(revisions).find(c=>sameTrial(c.verification,ref));
    return view.lookup(choice?.verification??ref)?.id??invalid();
  };
  function branch(choice:Choice,id:string) {
    const {metadata,role,action,explanation,reason,eligible,verification}=choice;
    const content=archivedContent(ports.archivedRevision,plan,choice);
    const samples:SampleEntry[]=[];
    const seen=new Set<string>();
    const repetitions=new Set<string>();
    const add=(ref:Ref,prefix:string,evaluationId?:string,sample?:NonNullable<Choice['samples']>[number])=>{
      if (seen.has(ref.trialId)) return invalid();
      seen.add(ref.trialId);
      const {plan:child,run,trial,base:prior}=evaluation.trialEvidence(ref);
      if (child.project!==plan.project || child.agent!==plan.agent || child.target!==plan.target ||
          child.parentRun?.kind!=='exploration' || child.parentRun.id!==baseline.runId ||
          child.changeId!==choice.changeId || child.revision!==choice.revision ||
          child.evaluationId!==evaluationId || !prior || !run.baseline) return invalid();
      if (sample) {
        const item=validation?.cases.find(c=>c.caseId===sample.caseId);
        const slot=JSON.stringify([sample.caseId,sample.repetition]);
        if (repetitions.has(slot)) return invalid();
        repetitions.add(slot);
        if (!item || child.fixture?.caseId!==item.caseId || child.fixture.revision!==item.revision ||
            sample.repetition>item.repetitions || sample.caseId===plan.fixture?.caseId && sample.repetition===1) return invalid();
      } else if (!sameAssessment(child.baseline,baseline) ||
          (reason==='regressed' || reason==='criterion_failed') && eligibility(run)!==reason) return invalid();
      const purpose=validation?.cases.find(item=>item.caseId===child.fixture?.caseId)?.purpose??'improve';
      const before=view.add(prefix+'base',run.baseline,prior);
      const after=view.add(prefix,ref,trial);
      samples.push({purpose,caseId:child.fixture?.caseId,version:child.fixture?.revision,repetition:sample?.repetition??1,
        before,after,comparisons:run.comparisons.map(({criterionId,outcome,mandatory})=>({criterionId,outcome,mandatory})),
        quality:run.blind?.results});
    };
    if (choice.probe) {
      const ref=choice.probe;
      const {plan:child,trial}=evaluation.probeEvidence(ref,baseline);
      if (verification || child.changeId!==choice.changeId || child.revision!==choice.revision ||
          child.evaluationId!==choice.evaluationId) return invalid();
      const after=view.add(sameTrial(parent?.probe,ref)?'trial':id,ref,trial);
      samples.push({purpose:'improve',caseId:child.fixture?.caseId,version:child.fixture?.revision,
        repetition:1,before:base,after,comparisons:[]});
    } else if (verification) add(verification,id,choice.evaluationId);
    for (const [i,sample] of (choice.samples??[]).entries()) {
      const item=validation?.cases.find(c=>c.caseId===sample.caseId);
      if (!item) return invalid();
      if (sample.verification) {
        try { add(sample.verification,id+'s'+(i+1),sample.evaluationId,sample); }
        catch (error) {
          if (item.purpose!=='observe' || !(error instanceof CoreError) ||
              !['CHANGE_UNVERIFIED','INVALID_ARGUMENT','INVALID_RECORD'].includes(error.code)) throw error;
          samples.push({caseId:item.caseId,repetition:sample.repetition,gap:error.code});
        }
      } else samples.push({caseId:sample.caseId,repetition:sample.repetition,gap:sample.reason??'MISSING_PAIR'});
    }
    const citations=choice.citations?.map(item=>view.localKey(item)??{gap:'CITATION_UNAVAILABLE'});
    Object.assign(view.files,materialIndex(id+'proposal',{content,metadata,explanation,citations,
      evidence:choice.evidence,parents:choice.parents.map(p=>byRevision.get(p.changeId+p.revision)??invalid()),samples}));
    branches.set(choice.attemptId,id);
    byRevision.set(choice.changeId+choice.revision,id);
    return {id,role,action,metadata,reason,eligible,proposal:'evidence/'+id+'proposal-index.json'};
  }
  const controls=report.controls?.flatMap((c,i)=>c.trial?
    [view.add('baseline'+(i+2),c.trial,evaluation.probeEvidence(c.trial,baseline).trial)]:[]);
  for (const [r,item] of history.entries()) for (const [i,decision] of (item.attempts??[]).entries()) {
    const trial=decision.kind==='original'?decision.control?.trial:undefined;
    if (trial) view.add('control'+(r+1)+'slot'+(i+1),trial,evaluation.probeEvidence(trial,baseline).trial);
  }
  const batches=history.map((item,r)=>{
    if (!item.completed) return invalid();
    const candidates=revisions(item).map((choice,c)=>branch(choice,'r'+(r+1)+'c'+(c+1)));
    return {batch:r+1,candidates,gaps:item.gaps,attempts:item.attempts.map(({attemptId,role,action,explanation})=>({attemptId,role,action,explanation})),origin:item.origin && locate(item.origin)};
  });
  const source=parent?.verification??round.origin??parent?.probe;
  const start=source?view.lookup(source)??invalid():base;
  Object.assign(view.files,materialIndex('original',{content:originalContent}),
    materialIndex('history',{baseline:{...base,harness:'evidence/original-index.json'},controls,start,batches}));
  return {...view,base,start,branch:(choice:Choice)=>branches.get(choice.attemptId)??invalid(),
    history:{index:'evidence/history-index.json',completed:batches.length,stepLimit:report.budget.steps}};
}
