import type {DiagnosisDetail} from '../contracts.js';
import {reportingRisk} from './reporting.js';
import {backtrack,hash,type ExecutionTrace} from './trace.js';

type Call=ExecutionTrace['calls'][number];
export function later(before:Call,after:Call) {
  return before.thread===after.thread&&before.end&&after.start&&
    before.end.localeCompare(after.start,'en',{numeric:true})<0&&
    (!before.step.ended||!after.step.started||before.step.ended<=after.step.started);
}
function follows(before:Call,after:Call) {
  return before.objective===after.objective&&later(before,after);
}
export function failedCall(c:Call){
  return !!c.progress||(!c.noMatch&&['failure','timeout','blocked'].includes(c.step.result))||c.step.verdict==='fail';
}

// A check of the current state can explain a detour, but does not complete the failed operation.
function followups(view:ExecutionTrace,failed:Call[]){
  const ids=new Set<string>();
  for(const f of failed){
    for(const c of view.calls){
      if(!c.start||!later(f,c))continue;
      if(follows(f,c))break;
      if(c.step.result==='success'&&!failedCall(c)&&(f.directory===c.directory||f.step.action===c.step.action))ids.add(c.step.id);
      break;
    }
  }
  return [...ids];
}
function recommendation(view:ExecutionTrace,call:Call,followup:string[]){
  const problem=call.diagnostic;
  if(problem?.summary==='Missing package'){
    const name=problem.packageName??'the missing package';
    const importer=problem.skillImporter?'Check the Skill test and its owning package.json. Confirm the root suite intentionally collects this test. ':
      'Check the test importer and its owning package.json. ';
    return {suggestion:importer+'Ensure the root install includes '+name+
      ' through the workspace or test dependencies.',
      test:'On a clean checkout install from the root, rerun the same suite and confirm the affected tests execute without a module resolution error.'};
  }
  if(call.step.action==='task start'&&problem?.summary==='Active task reported'){
    const inspected=view.steps.some(s=>followup.includes(s.id)&&s.action==='task show');
    return {suggestion:'Check the workflow before task start. Run task show first and handle any active review without overwriting it.',
      test:'Replay with a pending review and with no active task. Verify the first keeps the review intact and the second starts once.',
      inspected};
  }
  const anchor=view.anchors.get(call.step.id);
  if(anchor&&/^scripts\.test(?::[a-z0-9_-]+)?$/.test(anchor.location))return {
    suggestion:'Inspect package.json at '+anchor.location+' against the observed lifecycle script and check that it runs the intended suite.',
    test:'Run the same script on a clean checkout and verify the test report and exit status.'};
  return {suggestion:'Inspect the failing operation and its prerequisites at the cited steps. Confirm its intended outcome before changing the workflow.',
    test:'Repeat the same operation under the original conditions and independently check the expected effect.'};
}

// Count overlapping measured intervals once. Native durations without a clock
// origin are observed command work, not elapsed wall time or potential savings.
export function observedCost(steps:DiagnosisDetail['steps']){
  if(!steps.length)return {};
  let duration=0,until=-Infinity,tokens=0;
  const usage=new Map<string,number>();
  const unique=new Map(steps.map(s=>[s.id,s]));
  for(const s of [...unique.values()].sort((a,b)=>(a.started??'').localeCompare(b.started??''))){
    if(s.durationMs===undefined)duration=NaN;
    else if(!s.started)duration+=s.durationMs;
    else{
      const start=Date.parse(s.started),end=start+s.durationMs;
      duration+=Math.max(0,end-Math.max(start,until));
      until=Math.max(until,end);
    }
    const key=s.usageRef??s.id;
    if(s.tokens===undefined||usage.has(key)&&usage.get(key)!==s.tokens)tokens=NaN;
    else if(!usage.has(key)){usage.set(key,s.tokens);tokens+=s.tokens;}
  }
  return {durationMs:Number.isSafeInteger(duration)?duration:undefined,tokens:Number.isSafeInteger(tokens)?tokens:undefined};
}

export function retryCount(view:ExecutionTrace,detail:DiagnosisDetail){
  const failed=view.calls.filter(c=>detail.evidence.includes(c.step.id)&&failedCall(c));
  const recovered=view.calls.filter(c=>detail.recovery.includes(c.step.id)&&c.step.result==='success');
  const retries=new Set<string>();
  for(const c of [...failed,...recovered]){
    if(failed.some(f=>follows(f,c)&&!recovered.some(s=>follows(f,s)&&follows(s,c))))retries.add(c.step.id);
  }
  return retries.size;
}
export function observe(view:ExecutionTrace) {
  const groups=new Map<string,Call[]>();
  for(const call of view.calls){
    if(call.forbidden)continue;
    const key=call.objective;
    const calls=groups.get(key)??[];
    calls.push(call);groups.set(key,calls);
  }
  const observations:DiagnosisDetail[]=[];
  for(const calls of groups.values()){
    // A retry can reach a different failure. Keep the exact target for recovery,
    // but never attribute the second error to the first one's diagnostic.
    const failures=Map.groupBy(calls.filter(failedCall),c=>hash(c.step.result,c.diagnostic,c.progress,c.scriptError));
    for(const failed of failures.values())record(calls,failed);
  }
  // Absence can only be checked over a bounded, complete execution. Cite the
  // observed boundary without inventing a command, exit code, duration or cost.
  const boundary=view.steps.at(-1);
  if(boundary)for(const rule of view.requirements){
    if(rule.status!=='omitted')continue;
    const {execution,source,version,ended,outcome,steps,links}=view;
    observations.push({id:hash(execution,'omitted',rule.action),execution,source,version,ended,outcome,steps,links,
      omission:rule.action,evidence:[boundary.id],recovery:[],candidates:[],responsible:[],layers:[],counterevidence:[],
      expectation:'Run '+rule.action+'.',observation:'Required command omitted: '+rule.action+'.',
      gaps:[...view.gaps,'CAUSE_UNKNOWN'],test:'Replay the same task and verify a recorded invocation and result for '+rule.action+'.'});
  }
  const risk=reportingRisk(view);
  if(risk){
    const item=observations.find(d=>d.evidence.includes(risk.failed));
    if(item){
      item.reporting=risk;
      item.followup=[...new Set([...item.followup??[],risk.passed,risk.submission])];
      item.suggestion='Check whether the current delivery guidance already covers partial verification.';
      item.test='Repeat the full verification on the final revision. Report which checks passed and any remaining failures.';
    }
  }
  return observations;

  function record(calls:Call[],failed:Call[]){
    if(failed.some(c=>view.steps.find(s=>s.id===c.step.id)?.result!==c.step.result))return;
    const recovered:Call[]=[];
    for(const c of calls){
      if(c.step.result!=='success'||failedCall(c))continue;
      const last=recovered.findLast(previous=>follows(previous,c));
      if(failed.some(f=>follows(f,c)&&(!last||follows(last,f))))recovered.push(c);
    }
    const requestedTest=failed.some(c=>c.requestedTest);
    const expected=requestedTest||failed.some(c=>c.explicit)||calls.some(c=>c.check&&c.explicit);
    if(!expected&&!failed.some(c=>c.invoked||c.diagnostic||c.step.verdict==='fail'))return;
    const first=failed[0],problem=first.diagnostic;
    const followup=followups(view,failed);
    const advice=recommendation(view,first,followup);
    const symptom=problem?.summary+(problem?.packageName?' '+problem.packageName:'');
    // Generic log text may vary between attempts. A specific diagnostic
    // identifies a separate symptom even when the command and exit match.
    const specific=problem&&problem.summary!=='Error reported';
    const {progress,scriptError}=first;
    const receipt=progress?'Log reports a stop at '+progress.stopped+
      (progress.completed.length?' after '+progress.completed.join(', '):'')+'. Outer result '+first.step.result:undefined;
    const signature=progress?hash('runner-stop',progress,scriptError):scriptError?hash('child-error',scriptError):first.verification&&first.step.command?
      hash(first.objective,first.step.command,first.step.result,...specific?
        [problem.summary,problem.identity,problem.packageName,problem.skillImporter]:[]):
      problem?hash(first.family??first.objective,problem.summary,problem.identity,problem.skillImporter):undefined;
    const evidence=[...new Set(failed.map(c=>c.step.id))],recovery=[...new Set(recovered.map(c=>c.step.id))];
    const {execution,source,version,ended,outcome,steps,links}=view;
    const candidates=backtrack(view,evidence);
    const unresolved=failed.some(f=>!recovered.some(c=>follows(f,c)));
    observations.push({id:hash(execution,evidence),execution,source,version,ended,outcome,steps,links,evidence,recovery,followup,signature,
      expectation:!expected?'Operation attempted during the task. Its relationship to the user goal is unconfirmed.':failed[0].check?'Run the required verification command.':requestedTest?'Run the requested tests.':'Complete the requested command '+failed[0].step.action+'.',
      observation:(receipt??first.step.action+' '+(first.step.verdict==='fail'?'failed verification':first.step.result==='failure'?'failed':first.step.result)+
        (problem?' ('+symptom+')':''))+(scriptError?' ('+scriptError.code+')':'')+(advice.inspected?' followed by task show':'')+
        (recovery.length?' before '+recovered[0].step.action+' succeeded.':'.'),
      candidates:candidates.steps,responsible:[],layers:[],counterevidence:[],
      gaps:[...new Set([...view.gaps,...candidates.gaps,...unresolved&&recovery.length?['UNRESOLVED_FAILURE']:[],'CAUSE_UNKNOWN'])],
      test:advice.test,suggestion:advice.suggestion});
  }
}
