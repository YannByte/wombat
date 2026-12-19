import {originals,revisions,assessed,archivedContent,parentOf,type Choice,type BatchContext} from './batch-context.js';
import {explorationView} from './history.js';
import path from 'node:path';
import {CoreError, type ExplorationBatch} from '@wombat/protocol/contracts';
import {sameAssessment} from '@wombat/evaluation';
import {note,fingerprint,type CallContext} from '@wombat/runtime';
import type {WorkspaceService} from '@wombat/workspace';
import type {AttemptBatch,AttemptDecision,AttemptRequest} from '../attempt.js';
import {sessionSource,type AdviceCall} from './advice.js';
import type {RevisionIntent,AdviceJournal} from './exploration-record.js';

interface DispatchContext extends BatchContext {
  correctionAllowed:boolean;
  findings:ReturnType<typeof import('./plan-exploration.js').proposalFindings>;
  context?:CallContext;
  original:string|null;
  parent?:Choice;
  registration:{pending?:RevisionIntent;advice:AdviceJournal};
  batch:AttemptBatch;
  advise:ReturnType<AdviceCall>;
  registerRevision:WorkspaceService['proposeExploration'];
  branchCost:number;
  sessionCost:number;
  protect(sessions:number):void;
}

export function prepareDispatch(input:DispatchContext) {
  const {evaluation,plan,task,ports,report,signal,original,parent,registration,checkpoint,
    context,batch,advise:dispatchAdvice,registerRevision,branchCost,sessionCost,protect,progress}=input;
  const source=batch.session?sessionSource(report.budget,batch.session):'method' as const;
  const bundle=context?.session.bundleReview;
  const {baseline,budget:{goal,preserve,maxSessions}}=report;
  const originalTrial=evaluation.referencedBaseline({...plan,baseline})!;
  const inherited=parent?.probe?evaluation.probeEvidence(parent.probe,baseline):
    parent?.verification?evaluation.trialEvidence(parent.verification):undefined;
  if (inherited && (!parent || inherited.changeId!==parent.changeId || inherited.revision!==parent.revision ||
      !sameAssessment(inherited.plan.baseline,baseline)))
    throw new CoreError('CHANGE_CONFLICT','The starting revision and its assessment disagree.');
  const origin=report.batches.at(-1)?.origin;
  const base=inherited?.trial??(origin?evaluation.probeEvidence(origin,baseline).trial:originalTrial);
  const start = parent ? ports.candidateForEvaluation(parent.changeId, parent.revision).candidate : original;
  const observations = base.criteria.filter(item => item.status === 'fail' &&
    plan.criteria.some(rule => rule.id === item.criterionId && rule.mandatory!==false && rule.purpose === 'improve'));
  const unknown = base.criteria.filter(item => item.status === 'unconfirmed' &&
    plan.criteria.some(rule => rule.id === item.criterionId && rule.mandatory!==false && rule.purpose === 'improve'));
  const { advice } = ports.lessons(plan, true);
  const prepare=(round:ExplorationBatch)=>explorationView(input,round,originalTrial,original,parent,bundle);
  // A proposal needs the verified constraints too. These cannot initiate a
  // proposal or serve as its evidence ID.
  const constraints=base.criteria.filter(row=>plan.criteria.some(rule=>rule.id===row.criterionId &&
    rule.mandatory!==false && rule.purpose==='preserve') && row.status!=='unconfirmed').map(({criterionId,status,reason,quote,artifactPath,itemIds,gap})=>
    ({criterionId,status,reason,quote,path:artifactPath,items:itemIds,gap}));
  const common = (view:ReturnType<typeof prepare>)=>({ goal, preserve, targetAgent:plan.agent, target: plan.target, current: start, task:task.prompt,
    trace:view.start.trace,history:view.history,
    startFrom:parent?.verification??report.batches.at(-1)?.origin??baseline,
    ...(inherited ? {baseline:{reference:baseline,trace:view.base.trace},
      comparisons:inherited?.run.comparisons,quality:inherited?.run.blind} : {}),
    acceptance:plan.criteria.map(rule=>rule.kind==='content' ?
      {id:rule.id,purpose:rule.purpose,mandatory:rule.mandatory!==false,rubric:rule.rubric,path:rule.path} :
      {id:rule.id,purpose:rule.purpose,mandatory:rule.mandatory!==false,kind:rule.kind}),
    ...(constraints.length ? {constraints} : {}),
    ...(advice.length ? { lessons: advice } : {}) });

  function publish(batch:ExplorationBatch,intent:RevisionIntent) {
    const pending=batch.attempts.at(-1);
    if (pending?.kind!=='pending' || pending.attemptId!==intent.attemptId)
      throw new CoreError('INVALID_RECORD','The pending revision no longer matches its attempt.');
    evaluation.verifyWorkspace(plan.evaluationId,ports.trial);
    const {content,evidence,citations}=intent.suggestion;
    const {uses}=ports.lessons({...plan,criteria:task.criteria},true,{before:start,after:content});
    const {changeId,revision}=registerRevision(plan.project,path.join(plan.project,plan.target),original,content,goal,
      {baseline,parents:pending.parents,...(uses.length?{lessonUses:uses}:{})},intent.attemptId);
    const refs=citations?.map(c=>c.reference);
    const references=refs?.filter((ref,i)=>refs.findIndex(other=>fingerprint(other)===fingerprint(ref))===i);
    batch.attempts[batch.attempts.length-1]={...pending,kind:'edit',changeId,revision,evidence,citations,references,
      eligible:false,reason:'PENDING_EXECUTION'};
    registration.pending=undefined;
    checkpoint();
  }

  // Persist accepted advice before waiting on siblings. Replay only against
  // the same frozen role input, through the same result validator.
  const key=(slot:number)=>report.batches.length+'/'+slot;
  const requestAdvice:ReturnType<AdviceCall>=async (session,attempts,role,data,batchNumber,accept)=>{
    const id=key((data as {slot:number}).slot);
    const input=fingerprint({role,data,batchNumber,materials:session.materials});
    const saved=registration.advice[id];
    if (saved) {
      const result=saved.input===input?accept(saved.value):undefined;
      if (result===undefined) throw new CoreError('CHANGE_CONFLICT','The committed advice no longer matches its slot.');
      return result;
    }
    let value:unknown;
    const result=await dispatchAdvice(session,attempts,role,data,batchNumber,raw=>{
      value=raw;
      return accept(raw);
    });
    if (result!==undefined && source==='isolated') {
      registration.advice[id]={input,value,seal:fingerprint([id,input,value])};
      checkpoint();
    }
    return result;
  };

  // Sessions in a batch see the same frozen view. Reserve one call for each
  // sibling before allowing retries. Publish results in slot order only.
  async function adviseBatch<T>(pending:readonly AttemptRequest[],reserved:number,startSlot:number,
      dispatch:(slot:number,session:CallContext|undefined)=>Promise<T>,
      publish:(slot:number,result:T)=>void) {
    const count=pending.length;
    if (!count) return;
    const slotKey=(index:number)=>key(startSlot+index+1);
    const costs=pending.map((request,n)=>'data' in request && !registration.advice[slotKey(n)]?sessionCost:0);
    let unstarted=costs.reduce((sum,cost)=>sum+cost,0);
    if (report.sessions+reserved+unstarted>maxSessions)
      throw new CoreError('SESSION_LIMIT','The complete advice batch exceeds the remaining budget.');
    const limit=sessionCost?report.budget.maxConcurrency??2:1;
    try {
      for (let offset=0;offset<count && !signal.aborted;offset+=limit) {
        const slots=Array.from({length:Math.min(limit,count-offset)},(_,i)=>offset+i);
        const replies=await Promise.allSettled(slots.map(async slot=>{
          let first=true;
          return dispatch(slot,context && {...context,reserveSession(){
            if (first) {unstarted-=costs[slot];first=false;}
            protect(reserved+unstarted);
            context.reserveSession?.();
          }});
        }));
        if (signal.aborted) return;
        for (const [i,reply] of replies.entries()) {
          if (reply.status==='rejected') throw reply.reason;
          delete registration.advice[slotKey(slots[i])];
          publish(slots[i],reply.value);
        }
      }
    } finally {protect(0);}
  }

  async function run(round:ExplorationBatch) {
    if (round.completed) return;
    progress?.(batch.role);
    if (!plan.probeOnly && unknown.length) {
      const gap=base.attempts?.at(-1)?.status==='rejected'?'REVIEW_UNAVAILABLE':'INSUFFICIENT_EVIDENCE';
      if (!round.gaps.includes(gap)) round.gaps.push(gap);
    }
    const view=prepare(round);
    const prior=report.batches.slice(0,-1).flatMap(revisions).filter(assessed);
    const labels=new Map(prior.map(c=>[view.branch(c),c]));
    function lookup(label:string) {
      const choice=labels.get(label);
      if (!choice) throw new CoreError('CHANGE_CONFLICT','Unknown historical attempt.');
      return choice;
    }
    const available=prior.map(c=>({attempt:view.branch(c),id:c.attemptId,metadata:c.metadata}));
    const facts=observations.map(item=>({id:item.criterionId,observation:item.reason,path:item.artifactPath,
      quote:item.quote,items:item.itemIds,gap:item.gap}));
    const permitted=new Set([...input.findings,...facts,...plan.criteria,{id:'task'}].map(x=>x.id));
    const correction=()=>{
      if (!plan.source) return [];
      if (!input.correctionAllowed) throw new CoreError('CAPABILITY_UNAVAILABLE','Correction was not requested.');
      const observation=ports.assets.correctionText(plan.project,plan.source);
      permitted.add('correction');
      return [{id:'correction',observation}];
    };
    const requests=batch.prepare({
      ...structuredClone({current:start,original,parent:parent && view.branch(parent),materials:common(view),available,
        findings:input.findings,failures:facts,task:{id:'task',observation:task.prompt},
        uncertain:!!unknown.length,criteria:plan.criteria.map(c=>c.id)}),
      correction,
      content:label=>archivedContent(ports.archivedRevision,plan,lookup(label)),
      citations:keys=>structuredClone(view.resolve(keys)),
    });
    const offset=round.attempts.length;
    const owner=(slot:number)=>fingerprint([report.explorationId,key(offset+slot+1)]);
    const inputs=requests.map((request,index)=>fingerprint({role:batch.role,session:batch.session,source,
      cursor:round.cursor,origin:round.origin,index,request}));
    if (requests.length>100 || offset>requests.length || round.attempts.some((a,n)=>
        a.role!==batch.role || a.source!==source || a.inputSha256!==inputs[n]))
      throw new CoreError('CHANGE_CONFLICT','The frozen attempt batch changed.');
    if (registration.pending) publish(round,registration.pending);
    const pending=requests.slice(offset);
    const reserved=(revisions(round).filter(c=>!c.allocation).length+
      originals(round).filter(d=>!d.control).length+pending.filter(request=>!('gap' in request)).length)*branchCost+batch.reserve;
    await adviseBatch<AttemptDecision|undefined>(pending,reserved,offset,async (slot,session)=>{
      const request=pending[slot];
      if ('gap' in request) return {kind:'skip',action:'unavailable',reason:request.gap,parents:[]};
      if ('decision' in request && !batch.session) return structuredClone(request.decision);
      if ('decision' in request || !batch.session)
        throw new CoreError('INVALID_ARGUMENT','The attempt does not match the authorized session.');
      return requestAdvice({...session,ownerAttemptId:owner(slot),materials:view.files},round.calls,batch.session,
        {...request.data,slot:offset+slot+1},report.batches.length,request.decode);
    },(slot,response)=>{
      const attemptId=owner(slot);
      const decision:AttemptDecision=response??{kind:'skip',action:'unavailable',
        reason:round.calls.findLast(c=>c.ownerAttemptId===attemptId)?.reason??'REVIEW_UNAVAILABLE',parents:[]};
      const {action,reason}=decision;
      const parents=[...decision.parents];
      const metadata={...pending[slot].metadata,...decision.metadata};
      if (![action,reason,batch.role].every(note) || new Set(parents).size!==parents.length ||
          Object.keys(metadata).length>24 || Object.entries(metadata).some(([key,value])=>
            !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key) || !note(value)))
        throw new CoreError('INVALID_ARGUMENT','Invalid attempt metadata.');
      const record={attemptId,role:batch.role,source,action,explanation:reason,reason,metadata,
        inputSha256:inputs[offset+slot],parents:parents.map(id=>parentOf(lookup(id)))};
      switch (decision.kind) {
        case 'edit': {
          const edit=decision.edit;
          if (!permitted.has(edit.evidence) || !edit.content.trim() || edit.content.length>131072 ||
              edit.content.includes('\0') || edit.citations?.some(c=>!view.localKey(c)))
            throw new CoreError('CHANGE_UNVERIFIED','Invalid revision or evidence.');
          const entry={...record,kind:'pending' as const,reason:'PENDING_REGISTRATION'};
          round.attempts.push(entry);
          const intent={attemptId,suggestion:structuredClone(edit)};
          registration.pending={...intent,seal:fingerprint([baseline,entry,intent])};
          checkpoint();
          publish(round,registration.pending);
          return;
        }
        case 'reuse': {
          const prior=lookup(decision.attempt);
          archivedContent(ports.archivedRevision,plan,prior);
          const {evidence,citations,references}=prior;
          round.attempts.push({...record,kind:'reuse',...parentOf(prior),
            parents:[parentOf(prior)],eligible:false,reason:'PENDING_EXECUTION',evidence,citations,references});
          break;
        }
        case 'original': round.attempts.push({...record,kind:'original'}); break;
        case 'skip':
          round.attempts.push({...record,kind:'skip'});
          if (!round.gaps.includes(reason)) round.gaps.push(reason);
          break;
        default: throw new CoreError('INVALID_ARGUMENT','Unsupported attempt decision.');
      }
      checkpoint();
    });
  }
  return {start,run};
}
