import assert from 'node:assert/strict';
import test from 'node:test';
import {assemblyFingerprint} from '@wombat/runtime';
import {workspacePlugin} from '@wombat/workspace';
import {assessmentComponents} from '../src/composition/harness.js';

test('scoring fingerprints use the mounted review adapter and exclude unrelated execution settings',()=>{
  const a=assessmentComponents('codex',{models:['reviewer'],effort:'high'});
  const b=assessmentComponents('codex',{models:['other'],effort:'high'});
  assert.equal(a.scoring(true,'codex'),assemblyFingerprint(a.components(true)));
  assert.ok(a.components(true).includes(a.reader));
  assert.equal(a.reader.bindings[0].port,'reviewAgent');
  assert.notEqual(a.scoring(true,'codex'),b.scoring(true,'codex'));
  assert.equal(a.scoring(false,'codex'),b.scoring(false,'codex'));
  assert.throws(()=>a.scoring(true,'dsh'),{code:'CHANGE_CONFLICT'});
});

test('workspace configuration fingerprints reflect the effective layout union',()=>{
  const a={instructionTarget:'AGENTS.md',skillDirectories:['.agents/skills']};
  const b={instructionTarget:'CLAUDE.md',skillDirectories:['.claude/skills']};
  const id=(...layouts:typeof a[])=>assemblyFingerprint([workspacePlugin(()=>assert.fail(),layouts)]);
  assert.equal(id(a,b),id(b,a,a));
  assert.notEqual(id(a),id(a,b));
});
