import {digest} from '@wombat/runtime';
import type {ExecutionRecord} from '@wombat/workspace';
import type {DiagnosisRequirement} from '../contracts.js';

// Parse deterministic checks independently of the execution. A partial match cannot prove omission.
const action=/\b(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|typecheck|lint|build|check|verify)|python -m pytest|pytest|go test|cargo test|make (?:test|check))\b(?![:.-]\w)|\btype[ -]?check(?:ing)?\b|类型检查|\btests?\b|测试/gi;
export const deny=/\b(?:do not|don't|don’t|never|avoid|skip|without|must not|not)\b|不要|禁止|不得|不(?=运行|执行|跑)|(?<!分)别|不用|无需|不必|跳过/i;
const ask=/\b(?:run|execute|rerun|perform|verify|repeat|pass|launch|start|check|validate)\b|运行|执行|重跑|跑|通过|进行/i;
const split=/(?:[!?。！？；;，,\n]|\.(?=\s|$)|\b(?:but|then|and|or)\b|然后|但是|并且|以及|并|和|且|再|(?=不要|禁止|不得|跳过|不运行|不执行|不跑)|(?=\b(?:do not|don't|never)\b))/i;
const filler=/\b(?:please|can|could|would|you|kindly|run|execute|rerun|perform|verify|repeat|pass|launch|start|check|validate|the|all|both|required|suite|must|should|successfully|first|next|also|only|do|not|don't|don’t|never|avoid|skip|without)\b|请|帮我|麻烦|分别|先|只|运行|执行|重跑|跑一下|跑|进行|通过|不要|禁止|不得|不(?=运行|执行|跑)|(?<!分)别|不用|无需|不必|跳过|必须|都|了|检查|[\s\x60"'：:]/gi;
type Rule=Pick<DiagnosisRequirement,'action'|'mode'>;

export function requirements(text:string){
  const rules:Rule[]=[];
  let partial=text.length>8000||/\bor\b|或者|任选|\b(?:if|unless|optionally|optional)\b|如果|可选|可以不/i.test(text);
  let forbidden=false;
  for(const clause of text.slice(0,8000).replace(/[ \t]+/g,' ').split(split)){
    if(!clause.trim())continue;
    if(deny.test(clause))forbidden=true;
    // The run in "npm run lint" is part of the command, not a new instruction.
    else if(ask.test(clause.replace(action,'')))forbidden=false;
    const remainder=clause.replace(action,match=>{
      const name=/^(?:tests?|测试)$/i.test(match)?'tests':/^(?:type[ -]?check(?:ing)?|类型检查)$/i.test(match)?'typecheck':match;
      if(name!==name.toLowerCase()){partial=true;return '';}
      const mode=forbidden?'forbidden':'required';
      if(rules.some(r=>r.action===name&&r.mode!==mode))partial=true;
      if(rules.length>=12)partial=true;
      else if(!rules.some(r=>r.action===name&&r.mode===mode))rules.push({action:name,mode});
      return '';
    });
    if(remainder.replace(filler,''))partial=true;
  }
  const ordered=/\b(?:then|before|after|first|next)\b|先|再|然后/i.test(text);
  const constraints={ordered,only:/\bonly\b|只(?:需|要|执行|跑|运行)/i.test(text),
    mustPass:/\b(?:pass|successfully)\b|通过/i.test(text)};
  const keys=rules.map(r=>r.mode+' '+r.action);
  // Unknown qualifiers keep their exact local identity. Do not generalize away
  // directories, arguments, additional goals, conditions or explicit order.
  const identity=partial||!rules.length?digest(text.trim()):digest(JSON.stringify([constraints,ordered?keys:keys.sort()]));
  return {rules,partial,identity,constraints};
}

type Call={start?:string;progress?:unknown;step:{action:string;id:string;result:string};end?:string};
export function matches(rule:Rule,label:string){
  if(rule.action==='tests')return /(?:^| )test$|pytest$/.test(label);
  if(rule.action==='typecheck')return /(?:^| )typecheck$/.test(label);
  return label===rule.action;
}

export function assess(record:ExecutionRecord,calls:Call[],gaps:Set<string>,goal:ReturnType<typeof requirements>){
  const corrections=record.events.slice(0,4096).filter(e=>e.phase==='context'&&e.text&&e.text.trim()!==record.goal.trim());
  if(goal.partial||!goal.rules.length||corrections.length)gaps.add('INTENT_PARTIAL');
  const complete=record.ended!==undefined&&record.outcome==='completed'&&
    [...gaps].every(g=>g==='ACCEPTANCE_UNKNOWN')&&
    calls.some(c=>c.start&&c.end)&&!calls.some(c=>c.start&&(!c.end||c.step.action==='command'));
  const checks=goal.rules.map((rule):DiagnosisRequirement=>{
    const seen=calls.filter(c=>c.start&&matches(rule,c.step.action));
    // Keep the first attempt and the result that actually determines status.
    const ids=[...new Set(seen.map(c=>c.step.id))];
    const steps=ids.length>16?[...ids.slice(0,8),...ids.slice(-8)]:ids;
    const last=seen.at(-1);
    const status=rule.mode==='forbidden'?seen.length?'violated':complete?'respected':'not_observed':
      !last?complete&&rule.action!=='tests'&&rule.action!=='typecheck'?'omitted':'not_observed':
      last.step.result==='success'&&!last.progress?'passed':last.step.result==='unknown'||last.step.result==='success'?'unknown':'failed';
    if(seen.length>16)gaps.add('REQUIREMENT_LINK_LIMIT');
    return {...rule,status,steps};
  });
  if(checks.some(c=>c.mode==='required'&&c.status==='not_observed'))gaps.add('REQUIREMENT_UNOBSERVED');
  const updates=corrections.slice(0,8).map(e=>({location:e.location,text:e.text,requirements:requirements(e.text!).rules}));
  return {checks,updates,complete,constraints:goal.constraints,identity:corrections.length?digest(JSON.stringify([goal.identity,corrections.map(e=>e.text)])):goal.identity};
}
