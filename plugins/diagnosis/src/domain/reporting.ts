import type {DiagnosisDetail} from '../contracts.js';
import type {ExecutionTrace} from './trace.js';

// A green subset after a failed aggregate is a reporting risk, not evidence
// that the subset failed or that the underlying product is defective.
const aggregate=/^(?:corepack )?(?:pnpm|npm|yarn|bun) (?:run )?(?:(?:[\w-]+:)?verify(?: (?:-- )?--scope (?:full|repository))?|repo:check|check:all|test:all)$/;
const subset=/^(?:(?:corepack )?(?:pnpm|npm|yarn|bun) (?:run )?(?:test(?::[\w-]+)?|lint|typecheck)|(?:node --test|pytest|go test)(?: [\w./-]+)*)$/;
const disclosed=/失败|未通过|未完成|没通过|未跑完|未验证|未确认|受阻|中止|中断|仅(?:验证|跑|通过|执行)|只(?:验证|跑|通过|执行)|无法|异常|权限|超时|报错|未能|待核|待验|不完整|\b(?:fail(?:ed|ure|ures|ing)?|partial|only|blocked|incomplete|unverified|unconfirmed|unknown|cancelled|timeout|not (?:run|verified|complete|pass\w*)|could not|error)\b/i;
const positive=/(?:测试|检查|验证|用例).{0,36}通过|通过.{0,36}(?:测试|检查|验证|用例)|\b(?:tests?|checks?|verification)\b.{0,32}\b(?:passed|green|succeeded)\b|\bpassed\b.{0,32}\b(?:tests?|checks?)\b/i;

const testCount=/(\d+)\s*(?:项|个)?\s*(?:tests?\b|测试|用例)/i;

// reportingRisk already matched the number against the successful subset.
// Keep that review locally. Spend a slot only if the scope is ambiguous or
// another part of the answer actually claims the aggregate succeeded.
export function reportingScope(view:ExecutionTrace,r:NonNullable<DiagnosisDetail['reporting']>){
  const text=view.evidenceEvents.findLast(e=>e.step===r.submission&&e.phase==='submission')?.text??r.claim;
  const aggregateClaim=/\b(?:all|full|entire)\s+(?:\d+\s+)?(?:tests?|checks?|verification|suite)\b|\beverything\b|全量|全部|所有|整体|全套/i;
  const broad=text.split(/[\n。！？,，；;]|\.\s+/).some(line=>
    (line.includes(r.scope)||aggregateClaim.test(line))&&/通过|成功|\b(?:passed|green|succeeded|successful)\b/i.test(line));
  if(broad)return 'aggregate';
  if(!testCount.test(r.claim))return 'ambiguous';
}

export function reportingRisk(view:ExecutionTrace):DiagnosisDetail['reporting']{
  if(view.trial||!view.ended||view.outcome!=='completed'||view.gaps.some(g=>
    /TRACE_LIMIT|AMBIGUOUS|DIRECTORY_UNCONFIRMED|CONFLICT|ORPHAN|GOAL_UNKNOWN|INCOMPLETE/.test(g)))return;
  const answer=view.evidenceEvents.findLast(e=>e.phase==='submission'&&e.text?.trim());
  if(!answer?.text||!answer.step||answer.text.length>4096||disclosed.test(answer.text))return;
  const claim=answer.text.split(/[\n。！？]/).find(line=>positive.test(line))?.trim();
  if(!claim)return;
  const earlier=view.calls.filter(c=>c.end&&c.end.localeCompare(answer.location,'en',{numeric:true})<0);
  const failed=earlier.findLast(c=>aggregate.test(c.step.command?.trim()??'')&&c.step.result==='failure');
  if(!failed?.end)return;
  const later=earlier.filter(c=>c.thread===failed.thread&&c.directory===failed.directory&&c.start&&
    c.start.localeCompare(failed.end!,'en',{numeric:true})>0);
  // A changed spelling or wrapper may also have rerun the full check.
  if(later.some(c=>/(?:^|[\s:])(?:verify|repo:check|test:all|check:all)(?:\s|$)/.test(c.step.command??'')&&c.step.result!=='failure'))return;
  for(const c of later){
    const cmd=c.step.command?.split(/\s*&&\s*/)[0].trim();
    if(!cmd||!subset.test(cmd)||c.step.result!=='success'||/[;|$\x60\n]/.test(c.step.command??''))continue;
    const receipt=view.evidenceEvents.find(e=>e.step===c.step.id&&e.output)?.output;
    const n=claim.match(testCount)?.[1];
    if(n&&(!receipt||!new RegExp('(?:pass(?:ed)?\\s+'+n+'\\b|\\b'+n+'\\s+passed)','i').test(receipt)))continue;
    if(!n&&!claim.includes(cmd)&&!(/test/i.test(cmd)&&/测试|tests?\b/i.test(claim)))continue;
    return {failed:failed.step.id,passed:c.step.id,submission:answer.step,
      scope:failed.step.command!.trim(),subset:cmd,claim:claim.slice(0,500)};
  }
}
