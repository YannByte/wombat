import type {BatchView} from '@wombat/improvement';

const definitions=[
  ['prompt','context protocol parsing','C','instruction','Clarify task scope','Overfit unrelated tasks'],
  ['targeted_verification_prompt','verification protocol','CV','instruction','Name required checks','Unnecessary work on read-only tasks'],
  ['protocol','protocol verification termination completion_without_effect','LC','instruction','Clarify handoffs','Break existing consumers'],
  ['context','context termination','C','instruction','Supply missing context','Displace essential evidence'],
  ['bounded_tool_search','context tool_affordance termination','T','script','Bound search','Miss valid results'],
  ['large_observation_guardrail','context termination tool_affordance','CO','script','Limit bulky results','Truncate diagnostics'],
  ['tool_affordance','tool_affordance context state_mutation','T','script','Expose valid tool arguments','Change defaults'],
  ['parser','parsing protocol','T','script','Validate input shape','Reject valid input'],
  ['orchestration','orchestration context','L','script','Correct a transition','Repeat side effects'],
  ['guardrail','termination protocol state_mutation completion_without_effect','G','script','Check authorization','Block permitted operations'],
  ['artifact_hygiene_guardrail','protocol state_mutation completion_without_effect','EG','script','Constrain outputs','Remove unrelated state'],
  ['state','state_mutation completion_without_effect','E','script','Protect updates','Restore stale state'],
  ['verification','verification protocol completion_without_effect','V','script','Exercise mandatory checks','Reduce coverage'],
  ['final_output_validator','parsing protocol completion_without_effect','V','script','Validate deliverables','Reject alternative answers'],
  ['completion_effect_guard','completion_without_effect state_mutation protocol','VL','script','Check the expected effect','Trust stale artifacts'],
  ['gate','verification protocol completion_without_effect','VL','script','Require current verification evidence','Reject valid read-only work'],
  ['instrumentation','context verification state_mutation completion_without_effect','O','script','Expose missing evidence','Record private data'],
  ['memory','context verification protocol','C','instruction','Consult confirmed practices','Reuse obsolete advice'],
] as const;

export function operators(paths:readonly string[],layers:readonly string[],defect?:string){
  const selected=[],excluded=[];
  for(const [id,target,codes,kind,effect,risk] of definitions){
    const files=paths.filter(path=>kind==='instruction'?/\.md$/i.test(path):/\.(?:[cm]?[jt]s|py|sh|ps1)$/i.test(path));
    const classes=target.split(' ');
    if(!files.length||(defect?!classes.includes(defect):layers.length>0&&!layers.some(l=>codes.includes(l)))){
      excluded.push({id,reason:files.length?'mechanism':'scope'});continue;
    }
    selected.push({id,classes,files,effect,risk});
  }
  return {selected,excluded};
}

export function operatorInput(view:BatchView){
  const issue=view.findings.find(f=>f.id.startsWith('issue/'));
  if(!issue)return;
  const surface='surface' in view.materials?view.materials.surface:undefined;
  const paths=surface&&typeof surface==='object'&&'editable' in surface&&Array.isArray(surface.editable)?
    surface.editable.filter((s):s is string=>typeof s==='string'):[];
  const choices=operators(view.tree?.editable??paths,issue.layers??[],issue.defect);
  return {issue:issue.id,flaws:issue.flaws,program:issue.program,...choices,
    instruction:'Choose optional operators by mechanism and permitted path. Return operators as distinct IDs. Explain alternatives or an independent proposal in hypothesis. Include regression checks in counterexample. No writes or changes to independent scoring.'};
}
