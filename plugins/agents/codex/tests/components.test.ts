import assert from 'node:assert/strict';
import test from 'node:test';
import {codexComponent} from '../src/components.js';

test('Codex restricts native trial files to command hooks and named roles',()=>{
  assert.equal(codexComponent('.codex/config.toml'),undefined);
  assert.equal(codexComponent('.codex/auth.json'),undefined);
  const role=codexComponent('.codex/agents/checker.toml')!;
  assert.equal(role.trial,'session');
  assert.equal(role.validate!('name="checker"'),false);
  assert.equal(role.validate!('name="checker"\ndescription="Check"\ndeveloper_instructions="Review the ledger"'),true);
  assert.equal(role.validate!('name="checker"\ndescription="Check"\ndeveloper_instructions="Review"\nsandbox_mode="danger-full-access"'),false);
  const portable=codexComponent('sub_agents/checker/AGENT.md')!;
  assert.equal(portable.validate!('---\ndescription: Check\n---\nReview'),true);
  assert.equal(portable.validate!('---\ndescription: Check\n---\n'),false);
  const hook=codexComponent('.codex/hooks.json')!;
  assert.equal(hook.trial,process.platform==='darwin'?'session':'unsupported');
  const valid=JSON.stringify({hooks:{PreToolUse:[{hooks:[{type:'command',command:'echo checked'}]}]}});
  assert.equal(hook.validate!(valid),true);
  for (const text of ['{}','{"hooks":{},"hooks":{}}',valid.replace('"type":','"async":true,"type":'),valid.replace('"type":','"timeout":0,"type":'),valid.replace('PreToolUse','Unknown'),
    valid.replace('echo checked',' '),valid.replace('command','prompt'),valid.replace('"hooks":[','"hooks":42,"x":[')])
    assert.equal(hook.validate!(text),false);
});
