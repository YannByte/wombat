import {checkInspections,proposal,type Inspection} from './explore.js';
import {diagnosisFields,groupFields} from './prompts.js';
import {observe} from './behavior.js';
import type {DiagnosisDetail} from '../contracts.js';
import {object,note} from '@wombat/runtime';
import {backtrack,hash,layers,projectAnchor,type ExecutionTrace} from './trace.js';

export const defects=['termination','tool_affordance','parsing','verification','protocol','context',
  'orchestration','state_mutation','completion_without_effect'];
export {contract,groupingContract} from './prompts.js';

function component(anchor:NonNullable<ReturnType<ExecutionTrace['anchors']['get']>>){
  if(/^scripts\.(test|check|typecheck|verify|lint|build)$/.test(anchor.location))return anchor.location;
  return anchor.layers.includes('V')?'testing':anchor.layers.includes('C')?'context':
    anchor.layers.includes('T')?'tool':'harness';
}
export function taskEvidence(view:ExecutionTrace){
  const calls=view.calls.filter(c=>c.start);
  const resolved=calls.filter(c=>c.step.result!=='unknown');
  const lastResult=resolved.toSorted((a,b)=>(a.end??'').localeCompare(b.end??'','en',{numeric:true})).at(-1);
  const outcomeEvidence={calls:calls.length,knownResults:resolved.length,lastAction:calls.at(-1)?.step.id,
    lastResult:lastResult?.step.id,submission:view.steps.findLast(s=>s.action==='submission')?.id,
    lastEffect:view.steps.findLast(s=>s.effect==='observed'||s.effect==='none')?.id,
    lastVerification:view.steps.findLast(s=>s.verdict)?.id};
  const submission=view.evidenceEvents.findLast(e=>e.phase==='submission'&&e.text);
  return {description:view.description,host:view.host,
    answer:submission?{step:submission.step,text:submission.text!.slice(0,4096),truncated:submission.text!.length>4096}:undefined,
    source:view.source,version:view.version,task:view.task,conditions:view.conditions,trial:view.trial,
    outcomeEvidence,constraints:view.constraints,coverage:view.complete?'complete':'partial',requirements:view.requirements,corrections:view.corrections,
    criteria:view.steps.filter(s=>s.criterion||s.verdict).map(s=>({step:s.id,criterion:s.criterion,verdict:s.verdict})),
    recovery:observe(view).filter(d=>d.recovery.length).map(d=>({failed:d.evidence,recovered:d.recovery})),boundary:view.complete?view.steps.at(-1)?.id:undefined};
}
// The gate checks observability, never whether a rule already recognized the behavior.
export function observable(view:ExecutionTrace){
  return new Set(view.steps.filter(s=>s.verdict==='fail'||s.verdict==='pass'||
    s.effect==='observed'||s.effect==='none'||s.calls?.some(c=>c.result!=='unknown')&&s.result!=='unknown')
    .map(s=>s.id));
}
export function eligible(view:ExecutionTrace){
  return observable(view).size>0;
}
export function usedAnchors(view:ExecutionTrace,selected?:Set<string>){
  return [...view.anchors].filter(([id])=>!selected||selected.has(id)).map(([id,a])=>({
    id,component:component(a),...projectAnchor(a),effect:a.effect,mechanism:a.mechanism,layers:a.layers}));
}
export function modelInput(view:ExecutionTrace){
  return {execution:view.execution,goal:taskEvidence(view),
    attempts:view.calls.filter(c=>c.start).map(c=>({forbidden:c.forbidden,step:c.step.id,target:c.objective,requested:c.explicit||c.requestedTest,
      importer:c.diagnostic?.skillImporter?'Skill':undefined})),outcome:view.outcome,outcomeCandidates:view.outcomeCandidates,
    // The report retains the complete call records. The model only needs step references and distinct outcomes.
    steps:view.steps.map(({id,action,command,signal,result,transport,calls,candidates,status,effects,verdict,criterion,locations,directory,started,ended})=>({
      id,action,command,signal,result,transport,verdict,criterion,candidates,status,locations,directory,started,ended,
      effects:effects?.length?effects:undefined,exit:calls?.length===1?calls[0].exit:undefined,
      calls:calls&&calls.length>1?calls:undefined,pending:result==='unknown'&&calls?.some(c=>c.acknowledgement)||undefined})),
    links:view.links,anchors:usedAnchors(view),
    gaps:view.gaps,defects,layers};
}
function refs(value:unknown,allowed:string[]):value is string[]{
  return Array.isArray(value)&&value.every(id=>allowed.includes(id))&&new Set(value).size===value.length;
}
const levels=new Set<unknown>([null,'low','medium','high']);

const allowedFields=new Set(Object.keys(diagnosisFields));
function reportedGaps(value:unknown):value is string[]{
  return Array.isArray(value)&&value.length<=8&&value.every(note);
}

// The missing effect of a recorded invocation is distinct from its absence.
// A prose claim cannot promote an incomplete command inventory to a fact.
function unsupportedAbsence(view:ExecutionTrace,cited:string[],value:unknown,reporting:boolean){
  if(typeof value!=='string')return false;
  const noSuite=cited.some(id=>{
    const anchor=view.anchors.get(id);
    return anchor?.effect==='suite_not_started'&&anchor.location==='scripts.test'&&
      view.steps.some(s=>s.id===id&&s.result==='failure');
  });
  // A verified report can omit a failure that actually occurred. Remove only
  // this disclosure claim and still check any additional execution claims.
  const text=reporting?value
    .replace(/\b(?:report|response|answer|summary|submission) (?:omitted|missed) (?:the )?(?:failure\b|failed (?:verification|check|test|command) (?:result|outcome)\b)/gi,'')
    .replace(/(?:报告|答复|回复|总结|汇报|答复中|报告中)遗漏了?(?:全量|整体|完整)?(?:验证|检查|测试|命令)失败(?:的)?(?:结果|信息|情况|事实)?/gu,''):value;
  return text.split(/[。！？!?；;，,\n]|\.(?=\s|$)|\b(?:but|and|yet|because|so|while|therefore)\b|但|且|然而|因为|所以|因此|导致/iu).some(part=>{
    // Remove only the supported effect. Keep checking the rest of the sentence,
    // e.g. "the suite did not run and typecheck was skipped".
    const clause=noSuite?part
      .replace(/(?:未|没有|没)(?:实际|真正)?(?:启动|执行|运行|调用|跑)(?:了)?(?:任何)?测试(?:套件|运行器|用例|执行器)|测试(?:套件|运行器|用例|执行器)(?:未|没有|没)(?:被)?(?:启动|执行|运行|调用)/gu,'')
      .replace(/\b(?:no tests (?:ran|executed)|(?:tests|test suite|test runner|suite) (?:never ran|(?:did not|didn't|never) (?:run|start)|(?:was |were )?(?:not|never) (?:executed|invoked|started|run))|(?:did not|didn't|never) (?:invoke|start|run) (?:the |a )?(?:test runner|test suite|tests))\b/gi,''):part;
    const claim=/\b(?:omitted|skipped|missed|never (?:ran|executed|invoked|started)|(?:did not|didn't|failed to) (?:run|execute|invoke|start)|not (?:executed|run|invoked|performed|started)|wasn't run|no tests (?:ran|executed))\b|漏(?:跑|做|执行)|遗漏|(?:未|没有|没)(?:被)?(?:执行|运行|调用|启动|跑)|跳过/i.exec(clause);
    if(!claim)return false;
    // An uncertain cause does not make a definite execution claim tentative.
    const before=clause.slice(0,claim.index),after=clause.slice(claim.index+claim[0].length);
    if(/\b(?:unknown|uncertain|unclear|cannot confirm|not observed)\s+(?:whether|if)\b|(?:尚不清楚|无法确认|待核实)是否/i.test(before))return false;
    return !(/\bwhether\b/i.test(before)&&/^\s+(?:is|remains)\s+(?:unknown|uncertain|unclear)\s*$/i.test(after)||
      before.includes('是否')&&/(?:尚不清楚|无法确认|待核实)\s*$/u.test(after));
  });
}

export function attribute(view:ExecutionTrace,local:DiagnosisDetail[],value:unknown,inspection?:Inspection,reads?:string[],
  rejected?:(reason:string)=>void){
  if(!object(value)||!Array.isArray(value.diagnoses)||value.diagnoses.length>32||!reportedGaps(value.gaps)||Object.keys(value).some(k=>k!=='diagnoses'&&k!=='gaps'&&k!=='inspections')){rejected?.('INVALID_FORMAT');return;}
  const inspections=checkInspections(value.inspections,inspection,reads);
  if(!inspections){rejected?.('INVALID_INSPECTION');return;}
  // Previously recorded local observations are not evidence of a review.
  if(!value.diagnoses.length&&!value.gaps.length&&!inspections.length){rejected?.('EMPTY_REVIEW');return;}
  const ids=view.steps.map(s=>s.id);
  const output=structuredClone(local);
  // Incomplete means the reply is invalid, not that the evidence is incomplete.
  let incomplete=false;
  function reject(reason='UNSUPPORTED_DIAGNOSIS'){
    if(!incomplete)rejected?.(reason);
    incomplete=true;
  }
  const gaps=new Set(value.gaps);
  const known=observable(view);
  const boundary=view.steps.at(-1)?.id;
  const missing=view.requirements.filter(r=>r.status==='omitted');

  for(const d of value.diagnoses){
    if(!object(d)||Object.keys(d).some(k=>!allowedFields.has(k))||!note(d.failure_manifestation)||
      !reportedGaps(d.gaps)||!levels.has(d.severity)||!levels.has(d.confidence)||
      ![d.evidence,d.counterevidence,d.candidate_responsible_steps,d.responsible_steps].every(Array.isArray)){
      reject('INVALID_FORMAT');continue;
    }
    if(!refs(d.evidence,ids)||!d.evidence.length||!refs(d.counterevidence,ids)||!refs(d.candidate_responsible_steps,ids)||
       !refs(d.responsible_steps,d.candidate_responsible_steps)){
      reject('INVALID_STEP_REFERENCE');continue;
    }
    const cited=d.evidence;
    const omission=d.omitted_requirement!=null;
    // A reply can corroborate a reporting gap only with BOTH recorded receipts.
    // It is never execution evidence or an implementation anchor on its own.
    const report=!omission&&!d.responsible_steps.length?local.find(({reporting:r})=>r&&
      cited.includes(r.failed)&&cited.includes(r.passed)&&known.has(r.failed)&&known.has(r.passed)&&
      cited.every(id=>id===r.failed||id===r.passed||id===r.submission)):undefined;
    const disclosure=!!report?.reporting&&cited.includes(report.reporting.submission);
    if(d.counterevidence.some(id=>cited.includes(id))||d.responsible_steps.length&&d.counterevidence.length){
      reject('CONTRADICTORY_EVIDENCE');continue;
    }
    if(omission&&(!missing.some(r=>r.action===d.omitted_requirement)||cited.length!==1||cited[0]!==boundary)||
      !omission&&!report&&!cited.every(id=>known.has(id))||
      d.expected_change!=null&&!note(d.expected_change)||
      !omission&&[d.failure_manifestation,d.failure_reason,d.agent_design_issue].some(s=>unsupportedAbsence(view,cited,s,disclosure))){reject();continue;}
    let item=output.find(o=>(omission?o.omission===d.omitted_requirement:!o.omission)&&(!o.hypothesis||cited.length===o.evidence.length)&&cited.every(id=>o.evidence.includes(id)));
    // A failed aggregate and its green subset already have one local record.
    // Keep duration and retries tied to the failed command alone.
    if(!item&&report)item=output.find(o=>o.id===report.id);
    if(!item&&omission){reject();continue;}
    if(!item){
      // Keep the model's interpretation separate from recorded outcomes and measured cost.
      const evidence=view.steps.filter(s=>cited.includes(s.id)).map(s=>s.id);
      const {execution,source,version,ended,outcome,steps,links}=view;
      const candidates=backtrack(view,evidence);
      item={id:hash(execution,'interpretation',evidence),execution,source,version,ended,outcome,steps,links,
        hypothesis:true,evidence,recovery:[],candidates:candidates.steps,responsible:[],layers:[],counterevidence:[],
        observation:steps.filter(s=>cited.includes(s.id)).map(s=>s.action+' '+s.result).join(', ').slice(0,500),
        expectation:view.expectsTests?'Run the requested tests.':'Check the intended effect against the original task.',
        gaps:[...new Set([...view.gaps,...candidates.gaps,'CAUSE_UNKNOWN'])],
        test:'Replay with the same inputs and check the intended effect independently.'};
    }
    const upstream=backtrack(view,cited).steps;
    if(!refs(d.candidate_responsible_steps,upstream)||!refs(d.candidate_responsible_steps,item.candidates)||
      d.defect_class!==null&&(typeof d.defect_class!=='string'||!defects.includes(d.defect_class))||
      d.failure_reason!==null&&!note(d.failure_reason)){reject();continue;}
    if(d.verification_test!=null&&!note(d.verification_test)){reject();continue;}
    if(!refs(d.implicated_harness_layers,layers)){reject('INVALID_FORMAT');continue;}
    if(d.opportunity!=null){
      const candidate=proposal(d.opportunity,inspection,cited,reads);
      if(!candidate){reject('INVALID_OPPORTUNITY');continue;}
      if(!known.has(candidate.step)||!note(d.verification_test)||!note(d.expected_change)||
         d.responsible_steps.length||omission||item.opportunity){reject();continue;}
      item.opportunity=candidate;
    }
    if(!output.includes(item))output.push(item);
    item.interpretation=d.failure_manifestation;
    if(d.verification_test)item.test=String(d.verification_test);
    item.counterevidence=[...new Set([...item.counterevidence,...d.counterevidence])];
    item.reviewCandidates=[...new Set([...item.reviewCandidates??[],...d.candidate_responsible_steps])];
    if(d.expected_change)item.expectedChange=String(d.expected_change);
    if(d.severity==='low'||d.severity==='medium'||d.severity==='high')item.severity=d.severity;
    if(typeof d.confidence==='string')item.confidence=d.confidence;
    for(const gap of d.gaps)gaps.add(gap);
    const notes=[...new Set([...item.reviewGaps??[],...value.gaps,...d.gaps])];
    if(notes.length)item.reviewGaps=notes;
    if(!d.responsible_steps.length&&d.agent_design_issue===null&&d.affected_component===null){
      if(d.implicated_harness_layers.length||d.defect_class!==null)reject();
      else if(note(d.failure_reason)&&!item.anchor)item.reason=d.failure_reason;
      continue;
    }
    const claimedLayers=d.implicated_harness_layers;
    const anchor=view.anchors.get(d.responsible_steps[0]);
    if(!anchor||typeof d.affected_component!=='string'||
        !(d.affected_component===component(anchor)||d.responsible_steps.includes(d.affected_component))||
        d.responsible_steps.some(id=>{
          const a=view.anchors.get(id);
          return !a||a.asset!==anchor.asset||a.version!==anchor.version||a.location!==anchor.location||
            a.mechanism!==anchor.mechanism||claimedLayers.some(layer=>!a.layers.includes(layer));
        })||!note(d.failure_reason)||
        !note(d.agent_design_issue)||
        !claimedLayers.length){reject('UNSUPPORTED_ATTRIBUTION');continue;}
    const binding=projectAnchor(anchor);
    const anchorId=hash(binding.asset,binding.version,binding.location);
    const defect=typeof d.defect_class==='string'?d.defect_class:undefined;
    const assignments=item.responsibilities??=[];
    for(const layer of d.implicated_harness_layers){
      const row={layer,anchor:anchorId,component:component(anchor),
        implementation:anchor.mechanism?hash(anchorId,anchor.mechanism):undefined,
        expectedChange:d.expected_change?String(d.expected_change):undefined,steps:d.responsible_steps,reason:d.failure_reason,mechanism:d.agent_design_issue,defect};
      if(!assignments.some(a=>hash(a)===hash(row)))assignments.push(row);
    }
    item.responsible=[...new Set(assignments.flatMap(a=>a.steps))];
    item.layers=[...new Set(assignments.map(a=>a.layer))];
    item.anchor=assignments.every(a=>a.anchor===anchorId)?anchorId:undefined;
    item.mechanism=assignments.every(a=>a.mechanism===d.agent_design_issue)?d.agent_design_issue:undefined;
    item.defect=assignments.every(a=>a.defect===defect)?defect:undefined;
    item.reason=assignments.every(a=>a.reason===d.failure_reason)?d.failure_reason:undefined;
    item.confidence=typeof d.confidence==='string'?d.confidence:undefined;
    item.gaps=item.gaps.filter(g=>g!=='CAUSE_UNKNOWN');
  }
  if(gaps.size>16)reject('INVALID_FORMAT');
  if(output.some(d=>d.responsible.length&&d.counterevidence.length))reject('CONTRADICTORY_EVIDENCE');
  // Use the submitted IDs, not the larger local observations they matched.
  const evidence=new Set<string>(),assets=new Set(inspections.map(i=>i.asset));
  if(!incomplete)for(const row of value.diagnoses){
    for(const id of row.evidence)evidence.add(id);
    if(row.opportunity)assets.add(row.opportunity.asset);
  }
  return {output,incomplete,inspections,gaps:[...gaps],evidence,assets};
}

export type Grouping={layer:string;mechanism:string;anchor:string;ids:string[];evidence:string[]};
type Scopes=Map<string,Pick<ExecutionTrace,'task'|'conditions'|'trial'|'requirements'|'constraints'|'description'>>;
export function groupingScopes(views:ExecutionTrace[]):Scopes{
  return new Map(views.map(({execution,task,conditions,trial,requirements,constraints,description})=>[execution,{task,conditions,trial,requirements,constraints,description}]));
}
export function groupingInput(layer:string,group:DiagnosisDetail[],scopes:Scopes){
  return {layer,items:group.map(d=>({
    id:d.id,scope:scopes.get(d.execution),outcome:d.outcome,expectation:d.expectation,
    trigger:d.reason,interpretation:d.interpretation,expectedChange:d.expectedChange,verification:d.test,
    observation:d.steps.filter(s=>d.evidence.includes(s.id)).map(s=>({id:s.id,action:s.action,command:s.command,result:s.result})),
    responsibilities:d.responsibilities?.filter(a=>a.layer===layer),
    reviewGaps:d.reviewGaps,recovery:d.recovery,counterevidence:d.counterevidence,evidence:d.evidence,gaps:d.gaps}))};
}
export function verifyGrouping(items:DiagnosisDetail[],response:unknown,layer:string,accepted:Grouping[],scopes?:Scopes){
  if(!object(response)||!Array.isArray(response.flaws)||!Array.isArray(response.unmerged)||
     Object.keys(response).some(k=>k!=='flaws'&&k!=='unmerged')||!layers.includes(layer))return;
  const ids=items.map(d=>d.id);
  const seen=[...response.unmerged],pending:Grouping[]=[];
  for(const group of response.flaws){
    if(!object(group)||!refs(group.diagnosis_ids,ids)||group.diagnosis_ids.length<2||
      Object.keys(group).some(k=>!Object.hasOwn(groupFields,k)))return;
    const selected=group.diagnosis_ids;
    const members=items.filter(d=>selected.includes(d.id));
    const evidence=group.evidence;
    if(!refs(evidence,members.flatMap(d=>d.evidence))||evidence.length>2048||
       group.counterevidence!==undefined&&!refs(group.counterevidence,[])||
       members.some(m=>!m.ended||m.counterevidence.length||!m.evidence.some(id=>evidence.includes(id))))return;
    const contexts=members.map(m=>scopes?.get(m.execution));
    if(scopes&&contexts.some(c=>!c||c.trial||c.conditions!==contexts[0]?.conditions))return;
    if(new Set(members.map((m,i)=>contexts[i]?.task??m.execution)).size<2)return;
    if(!note(group.common_root_cause))return;
    // The program compares historical facts. The role decides whether the
    // explanations describe the same design, independent of their wording.
    const assignments=members.map(m=>m.responsibilities?.filter(a=>a.layer===layer)??[]);
    const [first]=assignments[0];
    if(!first?.implementation||!first.defect||assignments.some((rows,i)=>{
      const a=rows[0],m=members[i];
      return rows.length!==1||a.anchor!==first.anchor||a.implementation!==first.implementation||
        a.component!==first.component||a.defect!==first.defect||!a.steps.length||
        m.mechanism!==undefined&&m.mechanism!==a.mechanism||
        a.steps.some(id=>!m.responsible.includes(id)||!m.steps.find(s=>s.id===id)?.anchors?.some(b=>b.role==='used'&&hash(b.asset,b.version,b.location)===a.anchor));
    }))return;
    pending.push({layer,ids:selected,evidence,mechanism:group.common_root_cause,anchor:first.anchor});
    seen.push(...selected);
  }
  if(seen.length!==ids.length||!refs(seen,ids))return false;
  accepted.push(...pending);
  return true;
}
