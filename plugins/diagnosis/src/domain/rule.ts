import {evidence,type Source,type FactState,type WorkspaceFacts} from '@wombat/workspace';
import { CoreError, type Evidence,type Finding,type StaticObservation } from '../contracts.js';

export type Fact = Readonly<{
  state:FactState;
  evidence:readonly Readonly<Evidence>[];
}>;
export type RuleFacts=WorkspaceFacts;
export type Rule<K extends keyof RuleFacts=keyof RuleFacts> = {
  [P in K]:Readonly<Pick<Finding,'revision'|'scope'|'effect'|'maturity'> & {
    id:string;
    facts:string;
    input:P;
    inspect(data:RuleFacts[P]):readonly Subject[];
    causeSource?:boolean;
    judge(fact:Fact):Finding['status'];
  }>
}[K];

export function inspectRule<K extends keyof RuleFacts>(rule:Rule<K>,inputs:RuleFacts) {
  if (!Object.hasOwn(inputs,rule.input)) throw new CoreError('INVALID_ARGUMENT','Unknown rule fact source.');
  return rule.inspect(inputs[rule.input]);
}

export type Subject = {
  rule: string; identity: string; state: FactState; message: string; evidence: Evidence[];
  observation?:Omit<StaticObservation,'state'>;
  edit?: { file: Source; start: number; end: number; replacement: string; guards: Source[]; alternative?:{missing:string;replacement:string} };
  cause?: string; approval?: boolean;
};
export const definition = (rule: string, source: Source, state: FactState, message: string, key = '', location?: number): Subject => ({
  rule, identity: source.source + '#' + key, state, message, evidence: [evidence(source, location)],
});

export interface RuleGroup {
  readonly rules:readonly Rule[];
}

export function ruleIndex(groups: readonly RuleGroup[]):ReadonlyMap<string,Rule> {
  const index=new Map<string,Rule>();
  for (const group of groups) for (const rule of group.rules) {
    if (!rule.id.trim() || !rule.revision.trim() || !rule.facts.trim() || !rule.input ||
        typeof rule.inspect!=='function' || typeof rule.judge!=='function')
      throw new CoreError('INVALID_ARGUMENT','Invalid static rule.');
    if (index.has(rule.id)) throw new CoreError('INVALID_ARGUMENT','Duplicate static rule: '+rule.id);
    index.set(rule.id,rule);
  }
  return index;
}
