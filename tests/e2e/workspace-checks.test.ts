import {nativeArgs,type OperationInput} from '../commands.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import type { ChangeResult } from '@wombat/host/contracts';
import { validateHarnessResult as validate } from '@wombat/host/contracts';

function changeRecord(data:string,id:string) {
  const base=path.join(data,'workspaces');
  const db=new DatabaseSync(path.join(base,readdirSync(base).find(name=>name.endsWith(id.slice(0,12)))!,'workspace.db'));
  const where=" WHERE owner='workspace' AND kind='change' AND id=?";
  return {
    read(){return db.prepare('SELECT body FROM records'+where).get(id)!.body as string;},
    write(text:string){db.prepare('UPDATE records SET body=?,sha256=?'+where).run(text,createHash('sha256').update(text).digest('hex'),id);},
    [Symbol.dispose](){db.close();},
  };
}

function setup(t: TestContext) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-checks-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'workspace');
  const data = path.join(root, 'data');
  mkdirSync(project);
  const write = (file: string, content: string | object) => {
    const full = path.join(project, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
  };
  const call = (params: OperationInput, exit = 0, effects?:string) => {
    const child = spawnSync(process.execPath, [path.resolve('dist/wombat.js'), ...nativeArgs(params,root)], {
      cwd: project, env: { ...process.env, WOMBAT_DATA_HOME: data, WOMBAT_ALLOWED_EFFECTS:effects },
      timeout: 12_000, encoding: 'utf8',
    });
    assert.ifError(child.error);
    assert.equal(child.status, exit, child.stderr + child.stdout);
    const envelope=JSON.parse(child.stdout);
    const response:unknown=envelope;
    if (!exit) assert.ok(validate(response), JSON.stringify(validate.errors));
    return response;
  };
  return { root, project, data, write, call };
}

test('a complete revision checks every target and resumes only a verified prefix of writes',t=>{
  const {project,write,call,data}=setup(t);
  const instruction=path.join(project,'AGENTS.md');
  const skill='.agents/skills/totals/SKILL.md';
  const extra={path:skill,expectedSha256:null,content:'---\nname: totals\ndescription: Show totals\n---\nReport totals.'};
  write('AGENTS.md','Original');
  const proposal={action:'propose' as const,project,path:'AGENTS.md',goal:'Check totals',
    expectedSha256:createHash('sha256').update('Original').digest('hex'),content:'Use totals.',additionalFiles:[extra]};
  call({...proposal,additionalFiles:[extra,extra]},1);
  call({...proposal,additionalFiles:[{...extra,path:'../AGENTS.md'}]},1);
  const original=call(proposal) as ChangeResult;
  const {changeId}=original;
  const revised=call({action:'propose',changeId,activationVersion:1,content:'Use totals for monthly reports.'}) as ChangeResult;
  assert.equal(revised.files.length,2);
  assert.equal(readFileSync(instruction,'utf8'),'Original');
  assert.ok(!existsSync(path.join(project,skill)));
  assert.ok(revised.diff.includes(skill));
  assert.equal(revised.parents?.[0].revision,original.revision);
  assert.notEqual(revised.treeSha256,original.treeSha256);
  const apply={action:'change_apply' as const,changeId,revision:revised.revision,activationVersion:revised.activationVersion};
  write(skill,'User created it.');
  call(apply,1);
  assert.equal(readFileSync(instruction,'utf8'),'Original');
  rmSync(path.join(project,skill));
  const done=call(apply) as ChangeResult;
  assert.ok(done.files.every(f=>f.written));
  using journal=changeRecord(data,changeId);
  const state=JSON.parse(journal.read());
  Object.assign(state.applications[0],{phase:'applying',written:1});
  journal.write(JSON.stringify(state));
  rmSync(path.join(project,skill));
  const partial=call({action:'change_review',changeId}) as ChangeResult;
  assert.equal(partial.status,'applying');
  assert.deepEqual(partial.files.map(f=>f.written),[true,false]);
  assert.equal((call(apply) as ChangeResult).receiptId,done.receiptId);
  const undo={action:'change_undo' as const,receiptId:done.receiptId!};
  write(skill,'Later user edit.');
  call(undo,1);
  assert.equal(readFileSync(instruction,'utf8'),'Use totals for monthly reports.');
  write(skill,extra.content);
  assert.equal((call(undo) as ChangeResult).status,'undone');
  assert.equal(readFileSync(instruction,'utf8'),'Original');
  assert.equal(existsSync(path.join(project,skill)),false);
});

test('new Skill candidates create one reviewed file and undo only their own additions', t => {
  const { project, data, write, call } = setup(t);
  const skill = '.agents/skills/monthly-report/SKILL.md';
  const full = path.join(project, skill);
  const content = '---\nname: monthly-report\ndescription: Build a monthly report.\n---\n\nKeep the source appendix.\n';
  const proposed = call({ action: 'propose', project, path: skill, expectedSha256: null,
    goal: 'Review a monthly report workflow.', content }) as ChangeResult;
  const suggestion = call({ action: 'change_review', changeId: proposed.changeId }) as ChangeResult;
  assert.equal(suggestion.beforeHash, null);
  assert.equal(suggestion.activationVersion, 1);
  assert.match(suggestion.diff, /^--- \/dev\/null/m);
  assert.equal(existsSync(path.join(project, '.agents')), false);

  const apply = { action: 'change_apply' as const, changeId: suggestion.changeId,
    revision: suggestion.revision, activationVersion: suggestion.activationVersion };
  write(skill, 'Another editor created a file.');
  assert.equal((call(apply, 1) as { error: { code: string } }).error.code, 'CHANGE_CONFLICT');
  assert.equal(readFileSync(full, 'utf8'), 'Another editor created a file.');
  rmSync(path.join(project, '.agents'), { recursive: true });

  const applied = call(apply) as ChangeResult;
  assert.ok(applied.receiptId);
  assert.notEqual(applied.receiptId, suggestion.changeId);
  assert.equal(readFileSync(full, 'utf8'), content);
  write('.agents/skills/monthly-report/notes.md', 'A later user file.');
  const undone = call({ action: 'change_undo', receiptId: applied.receiptId }) as ChangeResult;
  assert.equal(undone.status, 'undone');
  assert.equal(existsSync(full), false);
  assert.equal(readFileSync(path.join(path.dirname(full), 'notes.md'), 'utf8'), 'A later user file.');
  assert.equal((call(apply, 1) as { error: { code: string } }).error.code, 'CHANGE_CONFLICT');
  assert.equal((call({ action: 'change_undo', receiptId: proposed.changeId }, 1) as { error: { code: string } }).error.code, 'CHANGE_NOT_FOUND');

  const other = call({ action: 'propose', project, path: '.claude/skills/monthly-report/SKILL.md', expectedSha256: null,
    goal: 'Review the same workflow for Claude Code.', content }) as ChangeResult;
  const otherApplied = call({ action: 'change_apply', changeId: other.changeId, revision: other.revision,
    activationVersion: other.activationVersion }) as ChangeResult;
  assert.ok(otherApplied.receiptId);
  using journal = changeRecord(data,other.changeId);
  const pending = JSON.parse(journal.read());
  const created = pending.applications[0].directories.at(-1);
  const info = lstatSync(created.path, { bigint: true });
  assert.equal(created.identity, String(info.dev) + ':' + String(info.ino));
  pending.applications[0].phase = 'undoing';
  journal.write(JSON.stringify(pending));
  rmSync(path.join(project, '.claude/skills/monthly-report/SKILL.md'));
  const recovered = call({ action: 'change_undo', receiptId: otherApplied.receiptId }) as ChangeResult;
  assert.equal(recovered.status, 'undone');
  assert.equal(existsSync(path.join(project, '.claude')), false);
});

test('undo preserves a replacement directory even when its recorded file ID exceeds 53 bits', t => {
  const { project, data, call } = setup(t);
  const skill = '.agents/skills/report/SKILL.md';
  const { changeId, revision, activationVersion } = call({ action: 'propose', project, path: skill,
    expectedSha256: null, content: 'Keep totals.', goal: 'Review totals.' }) as ChangeResult;
  const { receiptId } = call({ action: 'change_apply', changeId, revision, activationVersion }) as ChangeResult;
  assert.ok(receiptId);
  using journal = changeRecord(data,changeId);
  const stored = JSON.parse(journal.read());
  const created = stored.applications[0].directories.at(-1);
  const info = lstatSync(created.path, { bigint: true });
  created.identity = String(info.dev) + ':' + String(info.ino ^ (1n << 60n));
  journal.write(JSON.stringify(stored));
  assert.equal((call({ action: 'change_undo', receiptId }) as ChangeResult).status, 'undone');
  assert.equal(existsSync(path.join(project, skill)), false);
  assert.equal(existsSync(path.dirname(path.join(project, skill))), true);
});

test('writing and undoing enforce explicit scopes and version guards without an approval queue',t=>{
  const {call,project,write,data}=setup(t);
  const first=call({action:'propose',project,path:'AGENTS.md',goal:'Specify the release check',
    expectedSha256:null,content:'Run checks.'}) as ChangeResult;
  const apply={action:'change_apply' as const,changeId:first.changeId,revision:first.revision,activationVersion:1};
  call({...apply,approved:true} as typeof apply,1);
  const unpinned=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),'apply',first.changeId,'--revision',first.revision,'--json'],{
    cwd:project,env:{...process.env,WOMBAT_DATA_HOME:data},encoding:'utf8',timeout:12000});
  assert.equal(unpinned.status,1,unpinned.stdout+unpinned.stderr);
  assert.equal(JSON.parse(unpinned.stdout).data.code,'INVALID_DEFINITION');
  const denied=call(apply,1,'read') as {status:string;error:{code:string}};
  assert.equal(denied.status,'failed');
  assert.equal(denied.error.code,'POLICY_DENIED');
  assert.equal(existsSync(path.join(project,'AGENTS.md')),false);
  write('AGENTS.md','User edits');
  call(apply,1);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'User edits');
  rmSync(path.join(project,'AGENTS.md'));
  const applied=call(apply) as ChangeResult;
  assert.match(applied.executionScopeSha256!,/^[a-f0-9]{64}$/);
  assert.equal((call(apply) as ChangeResult).receiptId,applied.receiptId);
  const substituted=call({...apply,verification:{evaluationId:'other',runId:'other',trialId:'other',assessmentId:'0'.repeat(64)}},1) as {error:{code:string}};
  assert.equal(substituted.error.code,'CHANGE_CONFLICT');
  const undo={action:'change_undo' as const,receiptId:applied.receiptId!};
  call(undo,1,'read');
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'Run checks.');
  assert.notEqual((call(undo) as ChangeResult).undoScopeSha256,applied.executionScopeSha256);
  call(apply,1);
  assert.equal(existsSync(path.join(project,'AGENTS.md')),false);

});

test('both change entry points require the selected workspace before recovery or replay',t=>{
  const {project,root,write,data,call}=setup(t);
  const other=path.join(root,'unrelated');
  mkdirSync(other);
  write('AGENTS.md','before');
  const {changeId,revision}=call({action:'propose',project,path:'AGENTS.md',content:'after',
    expectedSha256:createHash('sha256').update('before').digest('hex'),goal:'Update guidance'}) as ChangeResult;
  const invoke=(args:string[],status=1)=>{
    const child=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),...args,'--json'],{
      cwd:other,env:{...process.env,WOMBAT_DATA_HOME:data},timeout:10000,encoding:'utf8'});
    assert.ifError(child.error);
    assert.equal(child.status,status,child.stdout+child.stderr);
    return JSON.parse(child.stdout);
  };
  const version=['--revision',revision,'--activation-version','1'];
  const apply=['change','apply','--change-id',changeId,...version];
  invoke(['apply',changeId,...version]);
  invoke(apply);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'before');
  const {receiptId}=invoke([...apply,'--project',project],0);
  using journal=changeRecord(data,changeId);
  const pending=JSON.parse(journal.read());
  pending.applications[0].phase='applying';
  journal.write(JSON.stringify(pending));
  invoke(['change','review','--change-id',changeId]);
  invoke(['undo',receiptId]);
  const undo=['change','undo','--receipt-id',receiptId];
  invoke(undo);
  assert.equal(journal.read(),JSON.stringify(pending));
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'after');
  assert.equal(invoke([...undo,'--project',project],0).status,'undone');
  invoke(undo);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),'before');
});
