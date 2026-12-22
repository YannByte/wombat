import path from 'node:path';
import {evidence} from '@wombat/workspace';
import {definition,type Subject,type RuleFacts} from '../domain/rule.js';
import {subjectFor} from './native.js';
import {group,rule} from './rule.js';

export const instructions=group(
  rule('config.structure','configuration',{ causeSource:true, revision: '1', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'parsed agent settings' },
    facts=>facts.map(item=>subjectFor('config.structure',item))),
  rule('instruction.entry','instructions',{ revision: '6', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'precedence and workspace file inventory' },
    instructionEntries),
  rule('instruction.import','imports',{ revision: '2', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'native imports and target locations' },
    facts=>facts.map(item=>subjectFor('instruction.import',item))),
);

function instructionEntries({required,observed,instructions,dependencies,uncertain:uncertainSelection}:RuleFacts['instructions']) {
  const effective=new Set(instructions.map(file=>file.source));
  const subjects:Subject[]=[];
  if (!required.length) {
    const uncertain = observed.filter(file => file.state === 'unknown');
    for (const file of uncertain) {
      subjects.push(definition('instruction.entry', file, 'unknown', 'The discovered instruction entry could not be checked.'));
    }
    if (instructions.length || !uncertain.length) {
      const file = instructions[0] ?? observed[0]!;
      const state = uncertainSelection ? 'unknown' : instructions.length ? 'present' : 'irrelevant';
      subjects.push(definition('instruction.entry', file, state,
        uncertainSelection ? 'The configuration does not establish which instruction entry is selected.' :
        instructions.length ? 'An applicable workspace instruction entry was found.' : 'No workspace instruction entry was required.'));
    }
  }
  for (const {entry,file,equivalent:other,truncated,omitted,reason} of required) {
    const candidate = observed.find(item => item.source === file.source);
    const selected = effective.has(file.source) || (!!other && effective.has(other.source));
    const hasUncertainty = !candidate || uncertainSelection || (!selected &&
      observed.some(item => path.dirname(item.source) === path.dirname(file.source) && item.state === 'unknown'));
    const state = hasUncertainty ? 'unknown' : selected ? 'present' :
      file.state === 'missing' ? 'missing' : 'shadowed';
    const message = state === 'present' ? 'The required or an equivalent instruction entry is selected.' :
      !candidate ? 'The required entry is outside the instruction search for this working directory.' :
      state === 'unknown' ? (reason ?? 'The required instruction entry selection is unconfirmed.') :
        state === 'missing' ? 'The required instruction entry is absent.' :
          truncated ? (reason ?? 'The required entry exceeds the agent byte budget and is truncated.') :
            omitted ? (reason ?? 'The required entry exceeds the agent byte budget and is omitted.') :
              (reason ?? 'The required instruction entry is shadowed or empty.');
    const result = definition('instruction.entry', file, state, message, entry);
    if (state!=='present') result.observation={
      constraint:!candidate?'outside':truncated?'truncated':omitted?'omitted':undefined};
    if (other) result.evidence.push(evidence(other));
    subjects.push(result);
  }
  for (const subject of subjects) {
    for (const file of dependencies) subject.evidence.push(evidence(file));
  }
  return subjects;
}
