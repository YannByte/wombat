import {retainedEdit} from './retained.js';
import {originals,revisions,assessed,archivedContent,parentOf,type Choice,type BatchContext} from './batch-context.js';
import {indexedObservations} from './materials.js';
import {explorationView} from './history.js';
import path from 'node:path';
import {CoreError, type ExplorationBatch} from '@wombat/protocol/contracts';
import {sameAssessment} from '@wombat/evaluation';
import {materialIndex,note,fingerprint,type CallContext} from '@wombat/runtime';
import {editable,treeAccess,verifyEdit} from './edit-scope.js';
import {treeEdit,type WorkspaceService} from '@wombat/workspace';
import type {AttemptBatch,AttemptDecision,AttemptRequest} from '../attempt.js';
import {sessionSource,type AdviceCall} from './advice.js';
import type {RevisionIntent,AdviceJournal} from './exploration-record.js';

interface DispatchContext extends BatchContext {
  reusable:Choice[];
  pinned?:import('@wombat/protocol/contracts').ImprovementResult['attempts'][number];
  binding?:string;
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
  const prior=parent && ports.candidateForEvaluation(parent.changeId,parent.revision);
  const start=prior?prior.candidate:original;
  const tree=plan.companions && ports.assets.componentTree({...plan,companions:plan.companions});
  const contents=(revision?:typeof prior)=>tree?.flatMap((file,index)=>{
    const content=revision?(index?revision.additionalFiles?.find(f=>f.path===file.path)?.after??file.before:revision.candidate):file.before;
    return content==null || !index && !content && file.before===null?[]:[{path:file.path,content}];
  })??[];
  const current=contents(prior);
  const scope=report.preview?.editScope;
  const allowed=scope?editable(scope):[plan.target,...plan.companions??[]];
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
  const common = (view:ReturnType<typeof prepare>)=>({ goal, preserve, targetAgent:plan.agent,
    surface:{version:ports.layout.surface(plan.agent),instruction:ports.layout.instructionTarget(plan.agent),
      skillRoots:ports.layout.directories(plan.agent),editable:allowed,dependencies:scope?.dependencies,
      ...(tree?{files:tree.map(({path,components,trial})=>({path,components,trial}))}:{})},
    target: plan.target,current:'evidence/current-index.json',task:'evidence/task-index.json',
    trace:view.start.trace,history:view.history,
    startFrom:parent?.verification??report.batches.at(-1)?.origin??baseline,
    ...(inherited ? {baseline:{reference:baseline,trace:view.base.trace},
      comparisons:inherited?.run.comparisons,quality:inherited?.run.blind} : {}),
    acceptance:plan.criteria.map(rule=>rule.kind==='content' ?
      {id:rule.id,purpose:rule.purpose,mandatory:rule.mandatory!==false,rubric:rule.rubric,path:rule.path} :
      {id:rule.id,purpose:rule.purpose,mandatory:rule.mandatory!==false,kind:rule.kind}),
    ...(constraints.length ? {constraints:'evidence/constraints-index.json'} : {}),
    ...(advice.length ? { lessons:'evidence/lessons-index.json' } : {}) });

  function publish(batch:ExplorationBatch,intent:RevisionIntent) {
    const pending=batch.attempts.at(-1);
    if (pending?.kind!=='pending' || pending.attemptId!==intent.attemptId)
      throw new CoreError('INVALID_RECORD','The pending revision no longer matches its attempt.');
    evaluation.verifyWorkspace(plan.evaluationId,ports.trial);
    const {content,evidence,citations,files}=intent.suggestion;
    if (!!files!==!!tree) throw new CoreError('CHANGE_UNVERIFIED','Unexpected revision scope.');
    if (tree) verifyEdit(scope,tree,content,files);
    const {uses}=ports.lessons({...plan,criteria:task.criteria},true,{before:start,after:content});
    const {changeId,revision}=registerRevision(plan.project,path.join(plan.project,plan.target),original,content,goal,
      {baseline,parents:pending.parents,...(plan.companions?{companions:plan.companions}:{}),...(uses.length?{lessonUses:uses}:{})},intent.attemptId,
      tree && treeEdit(plan.project,tree,content,files,scope && ports.assets.treeSnapshot({...plan,companions:plan.companions!}).dependencies));
    const refs=citations?.map(c=>c.reference);
    const references=refs?.filter((ref,i)=>refs.findIndex(other=>fingerprint(other)===fingerprint(ref))===i);
    batch.attempts[batch.attempts.length-1]={...pending,kind:'edit',changeId,revision,evidence,citations,references,
      eligible:false,reason:'PENDING_EXECUTION'};
    registration.pending=undefined;
    checkpoint();
  }

  // Persist accepted advice before waiting on siblings. Replay only against
  // the same frozen role input, through the same result validator.
  const reused=new Map<number,Choice>();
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
  async function adviseBatch<T>(round:ExplorationBatch,pending:readonly AttemptRequest[],reserved:number,startSlot:number,
      dispatch:(slot:number,session:CallContext|undefined)=>Promise<T>,
      publish:(slot:number,result:T)=>void) {
    const count=pending.length;
    if (!count) return;
    const slotKey=(index:number)=>key(startSlot+index+1);
    const costs=pending.map((request,n)=>'data' in request && !reused.has(n+startSlot) && !registration.advice[slotKey(n)]?sessionCost:0);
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
        // Keep accepted siblings in the advice journal. Publish no skipped
        // attempt for a timeout if the pending batch can still be funded.
        const values=replies.map(reply=>{
          if (reply.status==='rejected') throw reply.reason;
          return reply.value;
        });
        const interrupted=slots.filter((slot,i)=>costs[slot] && !registration.advice[slotKey(slot)] && values[i]===undefined);
        const timedOut=interrupted.filter(slot=>round.calls.findLast(c=>
          c.ownerAttemptId===fingerprint([report.explorationId,slotKey(slot)]))?.reason==='ROLE_TIMEOUT');
        if (timedOut.length && report.sessions+reserved+unstarted+interrupted.length<=maxSessions &&
            round.calls.length+interrupted.length+unstarted<=100)
          throw new CoreError('ROLE_TIMEOUT','Advice timed out. Resume the pending batch.');
        for (const [i,value] of values.entries()) {
          delete registration.advice[slotKey(slots[i])];
          publish(slots[i],value);
        }
      }
    } finally {protect(0);}
  }

  async function run(round:ExplorationBatch) {
    if (round.completed) return;
    progress?.(batch.role);
    const issue=input.findings.find(f=>f.id.startsWith('issue/'));
    // A Case outcome alone does not establish reproduction of the selected detour.
    if(issue&&!round.gaps.includes('ISSUE_REPRODUCTION_UNVERIFIED'))round.gaps.push('ISSUE_REPRODUCTION_UNVERIFIED');
    if (!plan.probeOnly && unknown.length) {
      const gap=base.attempts?.at(-1)?.status==='rejected'?'REVIEW_UNAVAILABLE':'INSUFFICIENT_EVIDENCE';
      if (!round.gaps.includes(gap)) round.gaps.push(gap);
    }
    const view=prepare(round);
    if (tree) Object.assign(view.files,materialIndex('original',{content:view.catalog.payload(original),
      files:tree.slice(1).map(file=>({path:file.path,content:view.catalog.payload(file.before)}))}));
    Object.assign(view.files,constraints.length?materialIndex('constraints',{constraints}):{},materialIndex('task',{prompt:task.prompt}),
      materialIndex('current',{content:view.catalog.payload(start),...(tree?{files:tree.slice(1).map(file=>({
        path:file.path,content:view.catalog.payload(current.find(f=>f.path===file.path)?.content??null)}))}:{})}),advice.length?materialIndex('lessons',{advice}):{});
    const prior=report.batches.slice(0,-1).flatMap(b=>b.attempts.filter(a=>
      'revision' in a?assessed(a):a.kind==='original' && a.control?.trial));
    const labels=new Map(prior.map(c=>[view.branch(c),c]));
    function lookup(label:string) {
      const choice=labels.get(label);
      if (!choice) throw new CoreError('CHANGE_CONFLICT','Unknown historical attempt.');
      return choice;
    }
    const available=prior.map(c=>({attempt:view.branch(c),id:c.attemptId,metadata:c.metadata,...(c.kind==='original'?{original:true}:{})}));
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
      standing:!ports.assets.layout.isSkill(plan.target),
      ...structuredClone({current:start,original,parent:parent && view.branch(parent),materials:common(view),available,
        findings:input.findings,failures:facts,task:{id:'task',observation:'evidence/task-index.json'},
        uncertain:!!unknown.length,criteria:plan.criteria.map(c=>c.id)}),
      tree:tree && {
        ...treeAccess(tree,current,allowed,scope?.dependencies),
        unchanged:(files,labels)=>{
          const key=fingerprint(files);
          return key===fingerprint(current) || key===fingerprint(contents()) || labels.some(label=>{
            const choice=lookup(label);
            return 'revision' in choice && key===fingerprint(contents(ports.candidateForEvaluation(choice.changeId,choice.revision)));
          });
        },
      },
      correction,
      content:label=>{
        const choice=lookup(label);
        return 'revision' in choice?archivedContent(ports.archivedRevision,plan,choice):original;
      },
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
    // A slot number routes a reply, but is never part of the role's evidence.
    // Match only committed first-batch edits against this view, before any
    // sibling result is published. The new exploration owns its own attempts.
    const views=requests.map(request=>'data' in request?indexedObservations(request.data,view.files):undefined);
    const materials=fingerprint(view.files);
    const signatures=requests.map(request=>'data' in request && batch.session?fingerprint({
      role:batch.role,session:batch.session,source,binding:source==='isolated'?input.binding:undefined,
      method:report.method,revision:report.methodRevision,workspace:plan.project,baseline,start,
      prompt:ports.method.instructions?.(batch.session,request.data),request:request.data,materials,
    }):undefined);
    if (input.pinned) {
      const {revision,metadata,reason,attemptId}=input.pinned;
      if (!revision || !metadata?.evidence || requests.length!==1 || input.pinned.role!==batch.role)
        throw new CoreError('CHANGE_UNVERIFIED','Expected one matching registered revision.');
      const candidate=ports.candidateForEvaluation(revision.changeId,revision.revision);
      if (candidate.activationVersion!==1 || candidate.project!==plan.project || candidate.target!==plan.target ||
          candidate.baseline!==original) throw new CoreError('CHANGE_CONFLICT','The pinned revision changed.');
      // Preserve the original evidence identity. A new baseline was not
      // supplied to that role and cannot become part of its input fingerprint.
      signatures[0]=undefined;
      reused.set(0,{...revision,attemptId,source,metadata,action:'reuse',kind:'reuse',parents:[],
        explanation:reason,reason,role:batch.role,inputSha256:inputs[0],eligible:false,evidence:metadata.evidence});
    }
    const used=new Set<string>();
    for (const [index,signature] of signatures.entries()) {
      const item=signature && input.reusable.find(c=>c.proposalSha256===signature&&!used.has(c.attemptId));
      if (!item || item.parents.length) continue;
      const candidate=ports.candidateForEvaluation(item.changeId,item.revision);
      if (candidate.project!==plan.project||candidate.target!==plan.target||candidate.baseline!==original ||
          candidate.candidate!==archivedContent(ports.archivedRevision,plan,item)) throw new CoreError('CHANGE_CONFLICT','Proposal changed.');
      if (item.probe) {
        const verified=evaluation.probeEvidence(item.probe,baseline);
        if (verified.changeId!==item.changeId||verified.revision!==item.revision||item.evaluationId!==item.probe.evaluationId ||
            verified.plan.activationVersion!==candidate.activationVersion) throw new CoreError('CHANGE_CONFLICT','Probe changed.');
      }
      used.add(item.attemptId);
      reused.set(index,item);
    }
    const pending=requests.slice(offset);
    const reserved=(revisions(round).filter(c=>!c.allocation&&!c.probe).length+
      originals(round).filter(d=>!d.control).length+pending.filter((request,n)=>!('gap' in request)&&!reused.get(n+offset)?.probe).length)*branchCost+batch.reserve;
    await adviseBatch<AttemptDecision|undefined>(round,pending,reserved,offset,async (slot,session)=>{
      const request=pending[slot];
      if (reused.has(offset+slot)) return;
      if ('gap' in request) return {kind:'skip',action:'unavailable',reason:request.gap,parents:[]};
      if ('decision' in request && !batch.session) return structuredClone(request.decision);
      if ('decision' in request || !batch.session)
        throw new CoreError('INVALID_ARGUMENT','The attempt does not match the authorized session.');
      const visible=views[offset+slot]!;
      const response=await requestAdvice({...session,ownerAttemptId:owner(slot),materials:visible.files,
        retryHint:request.retryHint},round.calls,batch.session,
        {...visible.data,slot:offset+slot+1},report.batches.length,request.decode);
      if (response || !request.fallback || signal.aborted) return response;
      const rejected=round.calls.filter(c=>c.ownerAttemptId===owner(slot) && c.reason!=='CANCELLED' && c.reason!=='ROLE_TIMEOUT');
      if (rejected.length===2 && rejected.every(c=>c.status==='rejected' && c.reason==='ROLE_INVALID_OUTPUT'))
        return request.fallback();
    },(slot,response)=>{
      const attemptId=owner(slot);
      const prior=reused.get(offset+slot);
      if (prior) {
        const {action,explanation,metadata,evidence,citations,references,probe}=prior;
        round.attempts.push({attemptId,role:batch.role,source,action,explanation,metadata,evidence,citations,references,
          reusedFrom:prior.attemptId,kind:'reuse',...parentOf(prior),eligible:false,parents:[],
          inputSha256:inputs[offset+slot],proposalSha256:signatures[offset+slot],probe,
          evaluationId:probe?.evaluationId,reason:probe?'PROBED':'PENDING_EXECUTION'});
        checkpoint();
        return;
      }
      const decision:AttemptDecision=response??{kind:'skip',action:'unavailable',
        reason:round.calls.findLast(c=>c.ownerAttemptId===attemptId)?.reason??'REVIEW_UNAVAILABLE',parents:[]};
      const {action,reason,notes}=decision;
      const parents=[...decision.parents];
      const metadata={...pending[slot].metadata,...decision.metadata};
      if (![action,reason,batch.role].every(note) || notes && (!notes.length || notes.length>64 || !notes.every(note)) || new Set(parents).size!==parents.length ||
          Object.keys(metadata).length>24 || Object.entries(metadata).some(([key,value])=>
            !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key) || !note(value)))
        throw new CoreError('INVALID_ARGUMENT','Invalid attempt metadata.');
      const record={attemptId,role:batch.role,source,action,explanation:reason,reason,metadata,
        ...(notes?{notes}:{}),inputSha256:inputs[offset+slot],proposalSha256:signatures[offset+slot],parents:parents.flatMap(id=>{
          const parent=lookup(id);
          return 'revision' in parent?[parentOf(parent)]:[];
        })};
      switch (decision.kind) {
        case 'edit': {
          const edit=decision.edit;
          if (!permitted.has(edit.evidence) || !edit.content.trim() || edit.content.length>131072 ||
              edit.content.includes('\0') || edit.citations?.some(c=>!view.localKey(c)))
            throw new CoreError('CHANGE_UNVERIFIED','Invalid revision or evidence.');
          if(issue&&parents.length>1){
            const merged=[{path:plan.target,content:edit.content},...edit.files??[]];
            const base=tree?current:[{path:plan.target,content:start??''}];
            const excluded:string[]=[];
            record.parents=parents.flatMap(label=>{
              const choice=lookup(label);
              if('revision' in choice){
                const revision=ports.candidateForEvaluation(choice.changeId,choice.revision);
                const files=tree?contents(revision):[{path:plan.target,content:revision.candidate}];
                if(retainedEdit(base,files,merged))return [parentOf(choice)];
              }
              excluded.push(label);
              return [];
            });
            Object.assign(metadata,{issue:issue.id,...excluded.length?{excludedParents:excluded.join(',')}:{}});
          }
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
          if (prior.kind==='original') {
            round.attempts.push({...record,kind:'original'});
            break;
          }
          if (!('revision' in prior)) throw new CoreError('INVALID_RECORD','Missing revision.');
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
