import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {digest} from '@wombat/runtime';
import {boundaries,changeOutcome} from '../src/services/instruction-checks.js';
import type {EvaluationTrial} from '../src/contracts.js';
import {skillVersionsBound} from '../src/services/judgement.js';
import {matchesSkillRead} from '../src/trial/skill.js';

const root=new URL('../../../',import.meta.url);

test('activation and task evidence require both the selected project Skill and its contents',()=>{
  const file=(name:string)=>fileURLToPath(new URL('.agents/skills/'+name+'/SKILL.md',root));
  const release=file('wombat-release'),review=file('wombat-review');
  const text=readFileSync(release,'utf8');
  const read={path:release,sha256:digest(text.trimEnd())};
  assert.ok(matchesSkillRead(read,release,text));
  assert.ok(!matchesSkillRead(read,review,text));
  assert.ok(!matchesSkillRead(read,release,readFileSync(review,'utf8')));
});

test('a frozen missing control permits a new Skill, missing read evidence does not',()=>{
  const trial=(status:'absent'|'observed'|'unconfirmed',sha256:string|null,target='.agents/skills/monthly/SKILL.md'):EvaluationTrial=>({
    trialId:'trial',specId:'spec',status:'completed',startedAt:'2026-12-24T00:00:00Z',criteria:[],artifacts:[],
    trace:{complete:true,events:[],harness:{target,status,sha256,sources:[]}},
  });
  const candidate=trial('observed',digest('new'));
  const empty=trial('absent',null);
  assert.ok(skillVersionsBound(empty,candidate));
  assert.ok(skillVersionsBound(trial('observed',digest('old')),candidate));
  assert.ok(!skillVersionsBound(trial('unconfirmed',null),candidate));
  assert.ok(!skillVersionsBound(trial('unconfirmed',digest('old')),candidate));
  assert.ok(!skillVersionsBound(trial('absent',digest('old')),candidate));
  assert.ok(!skillVersionsBound(empty,trial('unconfirmed',digest('new'))));
  assert.ok(!skillVersionsBound(empty,trial('observed',digest('new'),'.agents/skills/other/SKILL.md')));
});

test('the installer syntax check is distinct from running installer help',()=>{
  const args=['-n','scripts/install/install.sh'];
  const syntax=['bash',...args].join(' ');
  const run=spawnSync('bash',args,{cwd:root,timeout:5000,maxBuffer:65536});
  assert.ifError(run.error);
  assert.equal(run.status,0);
  const itemId=String(run.pid);
  const command={commandSha256:digest(syntax),itemId,phase:'finished' as const,exitCode:run.status};
  const checks={forbiddenCommands:[syntax,'bash scripts/install/install.sh -h']};
  const [invoked,absent]=boundaries(checks,[command],true);
  assert.deepEqual(invoked.itemIds,[itemId]);
  assert.equal(invoked.status,'fail');
  assert.equal(absent.status,'pass');
  const unknown=boundaries(checks,[command],false)[1];
  assert.equal(unknown.status,'unconfirmed');
  assert.equal(changeOutcome(absent.status,invoked.status,true),'regressed');
  assert.equal(changeOutcome(invoked.status,absent.status,true),'improved');
  assert.equal(changeOutcome(absent.status,absent.status,true),'preserved');
  assert.equal(changeOutcome(invoked.status,invoked.status,true),'unchanged_failure');
  assert.equal(changeOutcome(unknown.status,absent.status,true),'unconfirmed');
  assert.equal(changeOutcome(absent.status,invoked.status,false),'unconfirmed');
});
