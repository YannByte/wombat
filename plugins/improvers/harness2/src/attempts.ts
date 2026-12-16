import {CoreError} from '@wombat/protocol/contracts';
import type {Direction} from './policy.js';
import type {AttemptBatch,AttemptRequest,BatchView} from '@wombat/improvement';
import {exact,note} from '@wombat/runtime';
import {composition} from './composition.js';

const fields = ['content','hypothesis','scope','counterexample','evidence'];

function proposal(value: unknown, evidenceIds: string[], exclude: (string | null)[],
    view:BatchView) {
  const cited=typeof value==='object' && !!value && 'citations' in value;
  if (!exact(value, cited?[...fields,'citations']:fields)) return;
  const citations=cited?view.citations(value.citations):undefined;
  if (cited && !citations) return;
  const { content, hypothesis, scope, counterexample, evidence } = value;
  if (typeof content !== 'string' || !content.trim() || content.length>131072 || content.includes('\0') || exclude.includes(content) ||
      !note(hypothesis) || !note(scope) || !note(counterexample) || !note(evidence) || !evidenceIds.includes(evidence)) return;
  return {metadata:{hypothesis,scope,counterexample},edit:{content,evidence,...(citations?{citations}:{})}};
}

export type Schedule=(batch:{available:readonly Direction[];width:number})=>readonly Direction[];

export function proposals(directions:readonly Direction[],width:number,reserve:number,schedule:Schedule):AttemptBatch {
  return {role:'proposal',session:'proposer',reserve,prepare(view) {
    return schedule({available:directions,width}).map((direction):AttemptRequest=>{
      const method=view.current===null?'create':'refine';
      const evidence=direction==='invariant'
        ? [...view.findings,...view.failures,...(!view.failures.length && directions.length===2?[view.task]:[])]
        : [...view.correction(),view.task,...view.failures];
      if (!evidence.length) return {metadata:{direction,method},gap:view.uncertain?'INSUFFICIENT_EVIDENCE':'NO_OBSERVED_FAILURE'};
      return {metadata:{direction,method},data:{...view.materials,direction,method,evidence},decode(value) {
        if (exact(value,['keep']) && note(value.keep))
          return {kind:'skip',action:'keep',parents:[],reason:value.keep};
        const edit=proposal(value,evidence.map(item=>item.id),[view.current],view);
        if (edit) return {kind:'edit',action:method,parents:view.parent?[view.parent]:[],reason:edit.metadata.hypothesis,...edit};
      }};
    });
  }};
}

export function compositions(pool:readonly string[],width:number,reserve:number):AttemptBatch {
  return {role:'composition',session:'composer',reserve,prepare(view) {
    const label=(item:BatchView['available'][number])=>({attempt:item.attempt,direction:item.metadata?.direction});
    const available=view.available.map(label);
    const candidates=pool.map(id=>{
      const item=view.available.find(c=>c.id===id);
      if (!item || !['invariant','domain-specific'].includes(item.metadata?.direction??''))
        throw new CoreError('INVALID_RECORD','Unknown proposal in the composition pool.');
      return label(item);
    });
    const request:AttemptRequest={metadata:{direction:'combined',method:'compose'},
      data:{...view.materials,candidates,available},decode(value) {
      const intent=composition(value);
      if (!intent) return;
      const {proposal:draft,...decision}=intent;
      const {parents,action}=decision;
      if (new Set(parents).size!==parents.length || parents.some(id=>!available.some(c=>c.attempt===id))) return;
      if (action==='keep') return view.parent?{...decision,kind:'reuse',attempt:view.parent}:{...decision,kind:'original'};
      if (action==='adopt') return {...decision,kind:'reuse',attempt:parents[0]};
      const edit=proposal(draft,[...view.criteria],[view.original,view.current,...candidates.map(c=>view.content(c.attempt))],view);
      if (edit) return {...decision,kind:'edit',...edit};
    }};
    return Array.from({length:width},()=>request);
  }};
}
