import type {Inspector,Rule,InspectionFacts,Subject} from '@wombat/inspection';

type Definition=Omit<Rule,'id'|'input'|'inspect'|'judge'>;
const assess:Rule['judge']=fact=>fact.state==='present'?'passed':fact.state==='irrelevant'?'not_applicable':
  fact.state==='unknown'?'unconfirmed':'issue';

export function rule<K extends keyof InspectionFacts>(id:string,input:K,definition:Definition,
    inspect:(data:InspectionFacts[K])=>readonly Subject[]):Rule<K> {
  return {id,input,...definition,judge:assess,inspect};
}

export function group(...rules:Rule[]):Inspector {
  return {rules};
}
