import path from 'node:path';
import {evidence} from '@wombat/workspace';
import {definition,type Subject,type RuleFacts} from '../domain/rule.js';
import {subjectFor} from './native.js';
import {group,rule} from './rule.js';

export const instructions=group(
  rule('config.structure','configuration',{ versionIndependent:true, causeSource:true, revision: '1', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'parsed agent settings' },
    facts=>facts.map(item=>subjectFor('config.structure',item))),
  rule('instruction.entry','instructions',{ revision: '3', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'precedence and workspace file inventory' },
    instructionEntries),
  rule('instruction.import','imports',{ revision: '1', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'native imports and target locations' },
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
      subjects.push(definition('instruction.entry', file, instructions.length ? 'present' : 'irrelevant',
        instructions.length ? 'An applicable workspace instruction entry was found.' : 'No workspace instruction entry was required.'));
    }
  }
  for (const {entry,file,equivalent:other,truncated} of required) {
    const candidate = observed.find(item => item.source === file.source);
    const hasUncertainty = !candidate || uncertainSelection ||
      observed.some(item => path.dirname(item.source) === path.dirname(file.source) && item.state === 'unknown');
    const state = hasUncertainty ? 'unknown' : effective.has(file.source) || other ? 'present' :
      file.state === 'missing' ? 'missing' : 'shadowed';
    const message = state === 'present' ? 'The required or an equivalent instruction entry is selected.' :
      state === 'unknown' ? 'The required instruction entry selection is unconfirmed.' :
        state === 'missing' ? 'The required instruction entry is absent.' :
          truncated ? 'The required entry exceeds the agent byte budget.' : 'The required instruction entry is shadowed or empty.';
    const result = definition('instruction.entry', file, state, message, entry);
    if (other) result.evidence.push(evidence(other));
    subjects.push(result);
  }
  for (const subject of subjects) {
    for (const file of dependencies) subject.evidence.push(evidence(file));
  }
  return subjects;
}
