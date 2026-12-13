import {evidence,type Source,type FactState,type WorkspaceFacts} from '@wombat/workspace';
import { CoreError, type Evidence,type Finding } from '@wombat/protocol/contracts';

export type Fact = Readonly<{
  state:FactState;
  evidence:readonly Readonly<Evidence>[];
}>;
export type InspectionFacts=WorkspaceFacts;
export type Rule<K extends keyof InspectionFacts=keyof InspectionFacts> = {
  [P in K]:Readonly<Pick<Finding,'revision'|'scope'|'effect'|'maturity'> & {
    id:string;
    facts:string;
    input:P;
    inspect(data:InspectionFacts[P]):readonly Subject[];
    versionIndependent?:boolean;
    causeSource?:boolean;
    judge(fact:Fact):Finding['status'];
  }>
}[K];

export function inspectRule<K extends keyof InspectionFacts>(rule:Rule<K>,inputs:InspectionFacts) {
  if (!Object.hasOwn(inputs,rule.input)) throw new CoreError('INVALID_ARGUMENT','Unknown inspection fact source.');
  return rule.inspect(inputs[rule.input]);
}

export type Subject = {
  rule: string; identity: string; state: FactState; message: string; evidence: Evidence[];
  edit?: { file: Source; start: number; end: number; replacement: string; guards: Source[] };
  cause?: string; approval?: boolean;
};
export const definition = (rule: string, source: Source, state: FactState, message: string, key = '', location?: number): Subject => ({
  rule, identity: source.source + '#' + key, state, message, evidence: [evidence(source, location)],
});

export interface Inspector {
  readonly rules:readonly Rule[];
}

export function ruleIndex(inspectors: readonly Inspector[]):ReadonlyMap<string,Rule> {
  const index=new Map<string,Rule>();
  for (const inspector of inspectors) for (const rule of inspector.rules) {
    if (!rule.id.trim() || !rule.revision.trim() || !rule.facts.trim() || !rule.input ||
        typeof rule.inspect!=='function' || typeof rule.judge!=='function')
      throw new CoreError('INVALID_ARGUMENT','Invalid inspection rule.');
    if (index.has(rule.id)) throw new CoreError('INVALID_ARGUMENT','Duplicate inspection rule: '+rule.id);
    index.set(rule.id,rule);
  }
  return index;
}
