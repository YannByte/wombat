import type {Reflector} from '@wombat/improvement';
import type {StructuredCall} from '@wombat/runtime';

const contract='Return exactly observation (supported fact or requested convention), evidence (one supplied ID), hypothesis (possible cause), nextTest and limitation. Each is a single line up to 512 characters. Do not infer causality or user approval.';

export const isolatedReflection=(advise:StructuredCall):Reflector=>(context,attempts,input,accept)=>
  advise(context,attempts,'reflector',input,contract,accept);
