import {subjectFor} from './native.js';
import {evidence,lineAt} from '@wombat/workspace';
import {definition,type Subject,type RuleFacts} from '../domain/rule.js';
import {commandSubject} from './commands.js';
import {group,rule} from './rule.js';

export const skills=group(
  rule('skill.manifest','manifests',{ revision: '4', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'discovery and frontmatter' },
    facts=>facts.map(item=>{
      const result=subjectFor('skill.manifest',item);
      if (item.ignored) return {...result,state:'irrelevant' as const};
      const access=item.invocation;
      if (access) result.message+=' User invocation: '+(access.userInvocable?'yes':'no')+
        ', model invocation: '+(access.modelInvocable?'yes':'no')+'.';
      return result;
    })),
  rule('skill.reference','references',{ revision: '3', effect: 'defect', maturity: 'static', scope: 'workspace', facts: 'required materials and target locations' },
    references),
  rule('workflow.entry','workflows',{ revision: '4', effect: 'defect', maturity: 'static', scope: 'workspace', facts: 'literal workflow references and package scripts' },
    workflows),
);

function workflows({manifest,scripts,commands,guards}:RuleFacts['workflows']) {
  const findings:Subject[]=[];
  if (manifest && scripts && Object.hasOwn(scripts, 'check')) {
    const valid = typeof scripts.check === 'string' && Boolean(scripts.check.trim());
    const offset = manifest.text?.search(/"check"\s*:/) ?? -1;
    findings.push({...definition('workflow.entry', manifest, valid ? 'present' : 'invalid',
      valid ? 'Package script "check" is declared.' : 'Package script "check" must be a nonempty command.',
      'scripts.check', offset >= 0 ? lineAt(manifest.text ?? '', offset) : undefined),observation:{target:'package',name:'check'}});
  }
  for (const {file,fact,ancestors} of commands)
    findings.push(commandSubject(file,fact,'workflow.entry',[...ancestors,...guards]));
  return findings;
}

function references(links:RuleFacts['references']) {
  const findings:Subject[]=[];
  for (const {file,link,value,observed,generatedTarget,ancestors} of links) {
    const state = generatedTarget || !observed || (link.conditional && observed.state === 'missing') ? 'unknown' : observed.state;
    const item = definition('skill.reference', file, state,
      generatedTarget ? 'The reference target is expected to be generated.' :
          state === 'missing' ? `Local Skill reference "${value}" is absent.` :
            state === 'present' ? observed?.directory ? 'The local Skill reference points to a directory.' : 'The local Skill reference exists.' :
              link.conditional && observed?.state === 'missing' ? 'The reference is conditional and its target is absent.' : 'The Skill reference is unconfirmed.',
      link.locator, lineAt(file.text ?? '', link.offset));
    item.observation={target:'reference',name:value.slice(0,400)||undefined,
      constraint:generatedTarget?'generated':link.conditional && observed?.state==='missing'?'conditional':undefined};
    if (observed) item.evidence.push(evidence(observed));
    item.evidence.push(...ancestors.map(ancestor => ({ ...evidence(ancestor), detail: 'Ancestor in the Markdown reference chain.' })));
    findings.push(item);
  }
  return findings;
}
