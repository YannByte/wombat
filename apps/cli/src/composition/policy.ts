import {CoreError} from '@wombat/protocol';
import {fingerprint,scopeProvider,type Operation} from '@wombat/runtime';

// Host restrictions can only narrow the operation catalog. Never read policy
// from a project, candidate, continuation token or task definition.
export function enforce(operation:string,effects:readonly string[]) {
  const allowed=process.env.WOMBAT_ALLOWED_EFFECTS?.split(',').map(value=>value.trim());
  const denied=allowed && effects.find(effect=>!allowed.includes(effect));
  if (denied) throw new CoreError('POLICY_DENIED','Operation outside host policy.',{operation,effect:denied});
}

export function checkPolicy(operation:Operation,request:object) {
  // The same operation also has a static Rules path and a supplied reflection path.
  if (operation.name==='improvement.start' && 'checkId' in request ||
      operation.name==='reflection.create' && 'suggestion' in request) return enforce(operation.name,['read']);
  enforce(operation.name,operation.effects);
  checkBindings(operation.name,request);
}

export const scopeFor=scopeProvider((scope,expected)=>{
  enforce(scope.operation,scope.effects);
  if (scope.effects.includes('model')) checkBindings(scope.operation,scope.details);
  const hash=fingerprint(scope);
  if (expected!==undefined && hash!==expected)
    throw new CoreError('CHANGE_CONFLICT','Execution scope changed. Replan this operation.');
  return hash;
});

// Inspect only typed binding slots. Evidence and free-form task text never
// define a policy, even if they contain model names or configuration keys.
function checkBindings(operation:string,value:object) {
  const allowed=process.env.WOMBAT_ALLOWED_MODELS?.split(',').map(s=>s.trim());
  const cap=process.env.WOMBAT_MAX_SESSIONS;
  if (!allowed&&cap===undefined) return;
  for (const [key,item] of Object.entries(value)) {
    if (['request','plan','budget','exploration'].includes(key)&&item&&typeof item==='object') checkBindings(operation,item);
    if (allowed&&['model','models','baselineModel','candidateModel','improverModel','reviewerModel'].includes(key)&&
        item!==undefined&&[item].flat().some(name=>!allowed.includes(name)))
      throw new CoreError('POLICY_DENIED','Model outside host policy.',{operation,effect:'model'});
    if (cap!==undefined&&(key==='maxSessions'||key==='sessions')&&typeof item==='number'&&
        (!/^[1-9][0-9]*$/.test(cap)||!Number.isSafeInteger(Number(cap))||item>Number(cap)))
      throw new CoreError('POLICY_DENIED','Session limit outside host policy.',{operation,effect:'sessions'});
  }
}
