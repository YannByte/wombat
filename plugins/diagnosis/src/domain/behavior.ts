import type {DiagnosisDetail} from '@wombat/protocol/contracts';
import {backtrack,hash,type ExecutionTrace} from './trace.js';

type Call=ExecutionTrace['calls'][number];
export function objective(view:ExecutionTrace,call:Call){
  if(call.check)return 'check/'+call.check;
  if(!call.verification)return call.explicit?call.step.action:undefined;
  const suite=call.step.action.split(' ').at(-1)!;
  if(view.expectsTests&&(suite==='test'||suite==='pytest'))return 'test';
  return call.step.action;
}
function follows(before:Call,after:Call) {
  return before.thread===after.thread&&before.end&&after.start&&
    before.end.localeCompare(after.start,'en',{numeric:true})<0&&
    (!before.step.ended||!after.step.started||before.step.ended<=after.step.started);
}
export function retryCount(view:ExecutionTrace,detail:DiagnosisDetail){
  const failed=view.calls.filter(c=>detail.evidence.includes(c.step.id));
  const retries=new Set<string>();
  for(const c of view.calls){
    if(!detail.evidence.includes(c.step.id)&&!detail.recovery.includes(c.step.id))continue;
    if(failed.some(f=>follows(f,c)))retries.add(c.step.id);
  }
  return retries.size;
}
export function observe(view:ExecutionTrace) {
  const groups=new Map<string,Call[]>();
  for(const call of view.calls){
    const key=objective(view,call);
    if(!key)continue;
    const calls=groups.get(key)??[];
    calls.push(call);groups.set(key,calls);
  }
  const observations:DiagnosisDetail[]=[];
  for(const [key,calls] of groups){
    const failed=calls.filter(c=>c.step.result==='failure');
    if(!failed.length||failed.some(c=>view.steps.find(s=>s.id===c.step.id)?.result!=='failure'))continue;
    const recovered:Call[]=[];
    for(const c of calls){
      if(c.step.result!=='success')continue;
      const last=recovered.findLast(previous=>follows(previous,c));
      if(failed.some(f=>follows(f,c)&&(!last||follows(last,f))))recovered.push(c);
    }
    if(!failed.some(c=>c.explicit)&&!calls.some(c=>c.check&&c.explicit)&&(!view.expectsTests||key!=='test'))continue;
    const evidence=[...new Set(failed.map(c=>c.step.id))],recovery=[...new Set(recovered.map(c=>c.step.id))];
    const {execution,source,version,ended,outcome,steps,links}=view;
    const candidates=backtrack(view,evidence);
    const unresolved=failed.some(f=>!recovered.some(c=>follows(f,c)));
    observations.push({id:hash(execution,evidence),execution,source,version,ended,outcome,steps,links,evidence,recovery,
      expectation:key.startsWith('check/')?'Run the required verification command.':key==='test'?'Run the requested tests.':'Complete the requested command '+key+'.',
      observation:failed[0].step.action+' failed'+(recovery.length?' before '+recovered[0].step.action+' succeeded.':'.'),
      candidates:candidates.steps,responsible:[],layers:[],counterevidence:[],
      gaps:[...new Set([...view.gaps,...candidates.gaps,...unresolved&&recovery.length?['UNRESOLVED_FAILURE']:[],'CAUSE_UNKNOWN'])],
      test:'Repeat the same verification on the frozen revision and check its independent report.'});
  }
  return observations;
}
