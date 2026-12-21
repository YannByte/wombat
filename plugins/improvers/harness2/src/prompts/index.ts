import {fingerprint} from '@wombat/runtime';
import {instructions,rolePrefixes} from './assemble.js';
import {experiencePrompt} from './roles/experience.js';
import {select} from './roles/select.js';
import type {DomainPrompts} from './types.js';

export function createPrompts(bp:DomainPrompts) {
  const {prompts:reflectionText,reflection}=experiencePrompt(bp);
  const render=(role:string,data:object)=>instructions(bp,role,data);
  const deliveryInstructions=(count:number)=>select(bp,count);
  // Cover controls, parallel aggregation and sequential checkpoints. Only
  // the effective domain and lens participate in this assembly.
  const stages=[{}, {steps:1}, {steps:2,index:2}, {steps:2,round:1}, {steps:2,round:2}];
  const instructionPrefixes=[false,true].flatMap(joint=>Object.values(rolePrefixes(bp,joint)));
  const revision=fingerprint([bp,instructionPrefixes,render('proposer',{unverified:true,direction:'invariant'}),render('proposer',{unverified:true,direction:'domain-specific'}),reflectionText,deliveryInstructions(2),
    ...stages.flatMap(stage=>'steps' in stage?[stage,{...stage,surface:{files:[]}}]:[stage]).flatMap(stage=>[
      render('proposer',{...stage,direction:'invariant'}),
      render('proposer',{...stage,direction:'domain-specific'}),
      ...('steps' in stage?[render('composer',stage)]:[]),
    ])]);
  return {revision,instructionPrefixes,instructions:render,reflection,deliveryInstructions};
}
