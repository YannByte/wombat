import {CoreError} from '@wombat/protocol/contracts';
import {note} from '@wombat/runtime';
import type {Improver,ImprovementContext,ImprovementRequest,ImprovementRequirements,
  ImprovementOutcome,MethodOptions,Attempt,TrialRef} from './improver.js';

const reject=(message:string):never=>{throw new CoreError('CHANGE_UNVERIFIED',message);};
const missing=()=>new CoreError('CAPABILITY_UNAVAILABLE','Missing required improvement capability.');
export function planMethod(method:Improver,request:ImprovementRequest,options:MethodOptions={}) {
  const plan=structuredClone(method.plan(structuredClone(request),structuredClone(options)));
  const {roles,capabilities,verification,deliveryRoles,estimate}=plan;
  const required=new Set(capabilities);
  const supported=new Set(['evidence.read','revision.register','agent.invoke','evaluation.execute','evaluation.compare','check.recheck','evidence.correction']);
  if (!note(method.id)||!note(method.revision)||verification!==request.verification ||
      !Number.isSafeInteger(estimate.sessions)||estimate.sessions<0 ||
      capabilities.some(name=>!supported.has(name)) ||
      new Set(roles).size!==roles.length || !roles.every(note) ||
      new Set(deliveryRoles).size!==deliveryRoles.length || !deliveryRoles.every(note) ||
      required.size!==capabilities.length || !required.has('revision.register') || !required.has('evidence.read') ||
      required.has('agent.invoke')!==!!roles.length || roles.length && !method.instructions ||
      required.has('evaluation.compare')!==!!deliveryRoles.length ||
      required.has('evaluation.execute')!==(verification==='behavioral') ||
      verification==='static' && !required.has('check.recheck') ||
      verification==='static' && (roles.length || deliveryRoles.length || plan.probeOnly || plan.blind || estimate.sessions) ||
      deliveryRoles.length && (!plan.probeOnly || !plan.blind) ||
      verification==='proposal' && (plan.probeOnly || plan.blind || deliveryRoles.length || !roles.length))
    throw missing();
  return plan;
}

type Binding=Pick<ImprovementRequirements,'capabilities'|'verification'|'deliveryRoles'> &
  {method:string;methodRevision:string};

function matches(a:TrialRef|undefined,b:TrialRef) {
  return a && a.trialId===b.trialId && a.evaluationId===b.evaluationId && a.runId===b.runId;
}

// Validate against the owner's fresh journal, never the method's copy of history.
export function validateOutcome(binding:Binding,history:readonly Attempt[],result:ImprovementOutcome) {
  if (!result || !Array.isArray(result.candidates) || !Array.isArray(result.gaps) || !result.decision ||
      Object.keys(result).some(k=>!['decision','candidates','reason','gaps'].includes(k)))
    return reject('Expected a single method decision.');
  const {decision,candidates,reason,gaps}=result;
  const permittedKeys=decision.kind==='select'?['kind','deliveries']:
    decision.kind==='no_change'?['kind']:['kind','attempt'];
  if (Object.keys(decision).some(k=>!permittedKeys.includes(k))) return reject('Conflicting method decisions.');
  const registered=new Map(history.map(a=>[a.attemptId,a]));
  const ids=new Set(candidates);
  if (registered.size!==history.length || !note(reason) || !gaps.every(note) || ids.size!==candidates.length ||
      candidates.some(id=>!registered.get(id)?.revision))
    return reject('Invalid attempt references or gaps.');
  switch (decision.kind) {
    case 'no_change':
      if (ids.size) return reject('No change cannot nominate a revision.');
      break;
    case 'review':
    case 'verify': {
      const selected=registered.get(decision.attempt);
      const review=decision.kind==='review';
      if (review!==(binding.verification!=='behavioral') || binding.deliveryRoles.length ||
          !ids.has(decision.attempt) || !selected?.revision ||
          !(review?binding.verification==='proposal'||selected.recheckId:selected.evidence))
        return reject('The nominated attempt lacks the required evidence.');
      break;
    }
    case 'select': {
      const pool=decision.deliveries;
      const permitted=history.filter(a=>binding.deliveryRoles.includes(a.role) && a.evidence);
      if (!Array.isArray(pool) || pool.some(t=>!t) || binding.verification!=='behavioral' || !binding.deliveryRoles.length ||
          pool.length!==permitted.length || new Set(pool.map(t=>t.trialId)).size!==pool.length ||
          pool.some(t=>!permitted.some(a=>matches(a.evidence,t) && (!a.revision || ids.has(a.attemptId)))))
        return reject('Invalid or incomplete delivery pool.');
      break;
    }
    default:return reject('Unknown improvement decision.');
  }
  return result;
}

export async function runImprover(method:Improver,binding:Binding,context:ImprovementContext) {
  if (method.id!==binding.method || method.revision!==binding.methodRevision ||
      binding.verification!==context.exploration.verification)
    throw new CoreError('CHANGE_CONFLICT','The frozen method changed.');
  const required=new Set(binding.capabilities);
  if (required.has('agent.invoke')!==!!context.agents ||
      required.has('evaluation.execute')!==!!context.evaluation ||
      required.has('check.recheck')!==!!context.checks) throw missing();
  if (context.signal.aborted) throw new CoreError('CANCELLED','Improvement interrupted.');
  const history=context.evidence.history;
  for (const port of Object.values(context)) if (port && port!==context.signal) Object.freeze(port);
  const result=structuredClone(await method.improve(Object.freeze(context)));
  if (context.signal.aborted) throw new CoreError('CANCELLED','Improvement interrupted.');
  return validateOutcome(binding,history(),result);
}
