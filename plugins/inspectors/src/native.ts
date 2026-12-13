import type {NativeFact} from '@wombat/workspace';
import type {Subject} from '@wombat/inspection';

export function subjectFor(rule:string,fact:NativeFact):Subject {
  return {rule,identity:fact.identity,state:fact.state,message:fact.detail,evidence:fact.evidence};
}
