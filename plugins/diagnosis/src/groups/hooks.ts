import {lineAt} from '@wombat/workspace';
import {definition,type RuleFacts,type Subject} from '../domain/rule.js';
import {commandSubject} from './commands.js';
import {group,rule} from './rule.js';

export const hooks=group(
  rule('hook.definition','hooks',{ causeSource:true, revision: '1', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'parsed hook declarations' },
    definitions),
  rule('hook.target','hookTargets',{ revision: '2', effect: 'defect', maturity: 'documented', scope: 'workspace', facts: 'hook project variables, literal references and package scripts' },
    targetsForHooks),
  rule('hook.activation','activation',{ revision: '1', effect: 'policy', maturity: 'observed', scope: 'task', facts: 'read-only agent registration observation' },
    activation),
);

function unavailable(config:RuleFacts['hooks'],rule:'hook.definition'|'hook.target') {
  const findings:Subject[]=[];
  for (const fact of config.facts) {
    const record=config.records.find(item=>item.source.source===fact.evidence[0]?.source);
    if (record && record.invalid!=='hooks') continue;
    findings.push({rule,identity:fact.identity,
      cause:fact.identity,state:'unknown',evidence:fact.evidence,message:record?'The hook block cannot be inspected.':
        'The hook declaration depends on this configuration.'});
  }
  return findings;
}

function definitions(config:RuleFacts['hooks']) {
  const findings=unavailable(config,'hook.definition');
  for (const hook of config.hooks) {
    const line = lineAt(hook.source.text ?? '', hook.offset);
    findings.push(definition('hook.definition', hook.source, !hook.supported ? 'unknown' : hook.valid ? 'present' : 'invalid',
      !hook.supported ? 'This hook event is unconfirmed for the selected agent.' :
        hook.valid ? 'The hook event, matcher and handler are structurally valid.' :
        'The hook event, matcher or handler has an invalid declaration.', hook.name, line));
  }
  return findings;
}

function targetsForHooks({config,targets}:RuleFacts['hookTargets']) {
  const findings=unavailable(config,'hook.target');
  for (const [index,hook] of config.hooks.entries()) {
    const line = lineAt(hook.source.text ?? '', hook.offset);
    if (!hook.supported || !hook.valid) {
      findings.push({ ...definition('hook.target', hook.source, 'unknown', 'The target depends on an unconfirmed hook declaration.', hook.name, line),
        cause: hook.source.source + '#' + hook.name });
    } else if (hook.foreignProjectVariable) {
      const {name,provider,host}=hook.foreignProjectVariable;
      findings.push({...definition('hook.target',hook.source,'invalid',
        host+' does not guarantee '+provider+"'s "+name+'. The hook may resolve the wrong path. '+
        'Supply the project root explicitly or use git rev-parse --show-toplevel inside a Git worktree.',hook.name,line),
        observation:{target:'variable',name,provider,host}});
    } else if (hook.command) {
      const fact=targets[index];
      if (fact) findings.push(commandSubject(hook.source,fact,'hook.target'));
    }
  }
  return findings;
}

function activation(observations:RuleFacts['activation']) {
  const findings:Subject[]=[];
  for (const item of observations) {
    const state=item.status==='active'?'present':item.status && item.declared?'blocked':'unknown';
    findings.push({rule:'hook.activation',identity:'task/hook/'+item.name,state,evidence:item.evidence,
      message:state==='unknown'?'The selected hook has no matching read-only registration or trust evidence.':
        'Observed hook state: '+item.status+'.'});
  }
  return findings;
}
