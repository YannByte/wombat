import {nativeArgs,type OperationInput} from '../commands.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import type { CheckResult, ImprovementResult, ChangeResult } from '@wombat/host/contracts';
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
    const response:unknown=exit?envelope:params.action==='check'?envelope.data.check:
      params.action==='check_findings'||params.action==='recheck'?envelope.data:envelope;
    if (!exit) assert.ok(validate(response), JSON.stringify(validate.errors));
    return response;
  };
  const report = (summary: CheckResult) => {
    assert.ok(summary.summary?.reportPath);
    const { result } = JSON.parse(readFileSync(summary.summary.reportPath, 'utf8')) as { result: CheckResult };
    assert.ok(validate(result), JSON.stringify(validate.errors));
    return result;
  };
  return { root, project, data, write, call, report };
}

test('workspace check reviews, applies and rechecks the same release instruction, then undoes it', t => {
  const { project, data, write, call } = setup(t);
  const rules = ['workflow.entry'];
  const before = '# Release\n\n1. Run `pnpm run verify:installation`.\n\n## Example\n\n```sh\npnpm run imaginary\n```\n';
  write('AGENTS.md', before);
  write('package.json', { scripts: { 'verify:install': 'touch unexpected', prepare: 'touch unexpected' } });
  const check = call({ action: 'check', project, rules }) as CheckResult;
  assert.equal(check.findings.length, 1);
  const [broken] = check.findings;
  assert.equal(broken?.status, 'issue');
  assert.ok(broken.repairable);
  assert.equal('changeId' in broken,false);
  const request={action:'improvement_start' as const,project,checkId:check.checkId,findingId:broken.id};
  const attempt=call(request) as ImprovementResult;
  assert.equal(attempt.reason,'RECHECK_PASSED',JSON.stringify(attempt));
  assert.ok(attempt.candidates[0] && attempt.attempts[0].recheckId);
  assert.equal(attempt.decision,'review');
  assert.equal(attempt.method,'rules');
  assert.equal(attempt.verification?.kind,'static');
  assert.equal(attempt.verification?.status,'passed');
  assert.equal(attempt.verification?.recheckId,attempt.attempts[0].recheckId);
  assert.equal(attempt.runState?.usage.sessions,0);
  assert.ok(!('recommendation' in attempt));
  assert.deepEqual(call(request),attempt);
  assert.deepEqual(call({action:'improvement_resume',project,explorationId:attempt.explorationId,segmentId:attempt.segmentId!}),attempt);
  const command=(...args:string[])=>{
    const child=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),...args,'--json'],{
      cwd:project,env:{...process.env,WOMBAT_DATA_HOME:data},encoding:'utf8',timeout:12000});
    assert.equal(child.status,0,child.stdout+child.stderr);
    return JSON.parse(child.stdout).data;
  };
  assert.deepEqual(call({action:'improvement_status',project,explorationId:attempt.explorationId}),attempt);
  assert.deepEqual(command('status',attempt.explorationId),{...attempt,attempts:attempt.attempts.length});
  const brief=command('status',attempt.explorationId,'--brief');
  assert.equal(brief.id,attempt.explorationId);
  assert.equal(brief.state,attempt.status);
  assert.equal(brief.reason,attempt.reason);
  assert.equal(brief.attempts,undefined);
  const source=check.checkId+':'+broken.id;
  assert.equal(command('view',source).findings[0].id,broken.id);
  assert.equal(command('improve','--from',source).explorationId,attempt.explorationId);
  assert.deepEqual(command('improve','--method','rules','--from',source).candidates[0],attempt.candidates[0]);
  assert.equal(command('diagnose','recheck','--check-id',check.checkId,'--finding-id',broken.id).findings[0].status,'issue');
  const proof=call({action:'check_findings',project,checkId:attempt.attempts[0].recheckId,findingId:broken.id}) as CheckResult;
  assert.equal(proof.findings[0].status,'passed');
  assert.deepEqual(proof.candidate,attempt.candidates[0]);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),before);
  const first = call({ action: 'change_review', ...attempt.candidates[0] }) as ChangeResult;
  const alternative = call({ action: 'propose', changeId: first.changeId, activationVersion: first.activationVersion,
    content: before.replace('verify:installation', 'custom-check') }) as ChangeResult;
  assert.equal(alternative.activationVersion, first.activationVersion + 1);
  assert.notEqual(alternative.revision, first.revision);
  assert.equal(alternative.checkEvidence, undefined);
  const historical = call({ action: 'change_review', changeId: first.changeId, revision: first.revision }) as ChangeResult;
  assert.equal(historical.activeRevision, alternative.revision);
  assert.deepEqual(historical.checkEvidence, { checkId: check.checkId, findingId: broken.id });
  const rollback = { action: 'change_reselect' as const, changeId: first.changeId, revision: first.revision,
    activationVersion: alternative.activationVersion, reason: 'Use the repair supported by the original Check.', requestId: 'release-rollback-1' };
  const change = call(rollback) as ChangeResult;
  assert.equal(change.activeRevision, first.revision);
  assert.equal(change.activationVersion, alternative.activationVersion + 1);
  assert.deepEqual(call(rollback), change);
  assert.equal((call({ ...rollback, revision: alternative.revision, activationVersion: change.activationVersion,
    requestId: 'unverified-reselection' }, 1) as { error: { code: string } }).error.code, 'CHANGE_UNVERIFIED');
  assert.equal((call({ ...rollback, reason: 'Different retry input.' }, 1) as { error: { code: string } }).error.code, 'CHANGE_CONFLICT');
  assert.equal((call({ action: 'change_apply', changeId: first.changeId, revision: first.revision,
    activationVersion: first.activationVersion }, 1) as { error: { code: string } }).error.code, 'CHANGE_CONFLICT');
  assert.match(change.diff, /\+1\. Run `pnpm run verify:install`/);
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), before);
  assert.equal(existsSync(path.join(project, 'unexpected')), false);
  using journal = changeRecord(data,change.changeId);
  const stored = journal.read();
  const unsupported = JSON.stringify({ ...JSON.parse(stored), version: 99 });
  journal.write(unsupported);
  assert.equal((call({ action: 'change_review', changeId: change.changeId }, 1) as { error: { code: string } }).error.code,
    'CHANGE_STORAGE_UNSUPPORTED');
  assert.equal(journal.read(), unsupported);
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), before);
  journal.write(stored);

  write('package.json', { scripts: { 'verify:install': 'touch unexpected', prepare: 'echo changed' } });
  assert.deepEqual((call({ action: 'change_apply', changeId: change.changeId, revision: change.revision, activationVersion: change.activationVersion }, 1) as {error:{code:string}}).error.code, 'CHANGE_CONFLICT');
  write('package.json', { scripts: { 'verify:install': 'touch unexpected', prepare: 'touch unexpected' } });
  const key = createHash('sha256').update(project).digest('hex');
  const lease = new DatabaseSync(path.join(data, 'workspace-locks-v1', key + '.sqlite'));
  try {
    lease.exec('BEGIN IMMEDIATE');
    const busy = call({ action: 'change_apply', changeId: change.changeId, revision: change.revision, activationVersion: change.activationVersion }, 1) as {error:{code:string}};
    assert.equal(busy.error.code, 'WORKSPACE_BUSY');
  } finally { lease.close(); }
  const applied = call({ action: 'change_apply', changeId: change.changeId, revision: change.revision, activationVersion: change.activationVersion }) as ChangeResult;
  assert.ok(applied.receiptId);
  assert.equal(applied.status, 'applied');
  const again = call({ action: 'change_apply', changeId: change.changeId, revision: change.revision, activationVersion: change.activationVersion }) as ChangeResult;
  assert.equal(again.receiptId, applied.receiptId);
  assert.ok(applied.appliedAt&&Number.isFinite(Date.parse(applied.appliedAt)));
  assert.equal(again.appliedAt,applied.appliedAt);
  // No real home or history. A receipt alone is not a successful retest.
  const agentHome=path.join(data,'isolated-codex');
  mkdirSync(path.join(agentHome,'sessions'),{recursive:true});
  function followUp(exit=0){
    const child=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),'diagnose','--agent','codex',
      '--history','7d','--receipt',applied.receiptId!,'--json'],{cwd:project,timeout:12000,encoding:'utf8',
      env:{...process.env,CODEX_HOME:agentHome,WOMBAT_DATA_HOME:data,WOMBAT_ALLOWED_EFFECTS:'read,asset'}});
    assert.equal(child.status,exit,child.stderr+child.stdout.slice(0,350));
    return JSON.parse(child.stdout);
  }
  assert.deepEqual(followUp().data.behavior.followUp,{revision:applied.revision,appliedAt:applied.appliedAt,
    matched:0,recurred:0,unknown:0,status:'no_tasks'});

  const after = before.replace('verify:installation', 'verify:install');
  write('AGENTS.md', after.replace('1. Run', 'A release note.\n\n1. Run'));
  assert.equal(followUp(1).error.code,'CHANGE_CONFLICT');
  const rechecked = call({ action: 'recheck', project, checkId: check.checkId, findingId: broken.id }) as CheckResult;
  assert.equal(rechecked.findings[0]?.id, broken.id);
  assert.equal(rechecked.findings[0]?.status, 'passed');
  assert.equal(rechecked.findings[0]?.correspondence, 'matched');
  assert.deepEqual((call({ action: 'change_undo', receiptId: applied.receiptId }, 1) as {error:{code:string}}).error.code, 'CHANGE_CONFLICT');

  write('AGENTS.md', after);
  const pending = JSON.parse(journal.read());
  pending.applications[0].phase = 'applying';
  journal.write(JSON.stringify(pending));
  assert.equal((call({ action: 'change_review', changeId: change.changeId }) as ChangeResult).status, 'applied');
  assert.equal((call({ action: 'change_undo', receiptId: applied.receiptId }) as ChangeResult).status, 'undone');
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), before);
});

test('static method yields to the step window and resumes with its frozen budget',t=>{
  const {project,write,call}=setup(t);
  write('AGENTS.md','Run `pnpm run verify:installation`.');
  write('package.json',{scripts:{'verify:install':'touch unexpected'}});
  const {checkId,findings}=call({action:'check',project,rules:['workflow.entry']}) as CheckResult;
  const start={action:'improvement_start' as const,project,checkId,findingId:findings[0].id,timeoutMs:45000,stepBudgetMs:1};
  const denied=(input:OperationInput)=>assert.equal((call(input,1,'read') as {error:{code:string}}).error.code,'POLICY_DENIED');
  denied(start);
  const paused=call(start,0,'read,asset') as ImprovementResult;
  assert.equal(paused.runState?.reason,'step_budget_too_small');
  assert.equal(paused.attempts.length,0);
  const resume={action:'improvement_resume' as const,project,explorationId:paused.explorationId,segmentId:paused.segmentId!};
  assert.deepEqual(call({...resume,continueToken:'0'.repeat(64)}),paused);
  denied(resume);
  const done=call(resume,0,'read,asset') as ImprovementResult;
  assert.equal(done.runState?.budget.timeoutMs,45000);
  assert.equal(done.verification?.status,'passed');
  assert.equal(done.attempts.length,1);
  assert.deepEqual(call(resume),done);
});

test('a static recheck survives a lost checkpoint and resumes by exploration ID without a second revision', t=>{
  const {project,data,write,call}=setup(t);
  const before='Run `pnpm run verify:installation`.';
  write('AGENTS.md',before);
  write('package.json',{scripts:{'verify:install':'touch unexpected'}});
  const check=call({action:'check',project,rules:['workflow.entry']}) as CheckResult;
  const finding=check.findings.find(f=>f.repairable);
  assert.ok(finding);
  const start={action:'improvement_start' as const,project,checkId:check.checkId,findingId:finding.id};
  const root=path.join(data,'workspaces');
  using db=new DatabaseSync(path.join(root,readdirSync(root)[0],'workspace.db'));
  db.exec(`CREATE TRIGGER lost BEFORE UPDATE ON records
    WHEN OLD.owner='improvement' AND OLD.kind='exploration' AND
      json_type(NEW.body,'$.report.attempts[0].recheckId')='text'
    BEGIN SELECT RAISE(ABORT,'lost parent write'); END`);
  try { call(start,1); } finally { db.exec('DROP TRIGGER lost'); }
  const denied=(input:OperationInput)=>assert.equal((call(input,1,'read') as {error:{code:string}}).error.code,'POLICY_DENIED');
  denied(start);
  const paused=call(start,0,'read,asset') as ImprovementResult;
  assert.equal(paused.status,'paused');
  assert.equal(paused.runState?.status,'paused');
  assert.equal(paused.attempts.length,1);
  assert.equal(paused.candidates.length,0);
  const request={action:'improvement_resume' as const,project,explorationId:paused.explorationId,segmentId:paused.segmentId!};
  assert.deepEqual(call({...request,segmentId:'0'.repeat(64)}),paused);
  const count=()=>db.prepare("SELECT owner,kind,count(*) AS n FROM records GROUP BY owner,kind ORDER BY owner,kind").all();
  const records=count();
  const done=call(request) as ImprovementResult;
  assert.equal(done.decision,'review');
  assert.equal(done.verification?.status,'passed');
  assert.deepEqual(done.candidates,[paused.attempts[0].revision]);
  assert.equal(done.attempts[0].attemptId,paused.attempts[0].attemptId);
  assert.deepEqual(call(request),done);
  assert.deepEqual(count(),records);
  assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),before);
  assert.equal(existsSync(path.join(project,'unexpected')),false);
});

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
  const candidate={changeId,revision:revised.revision};
  const check=call({action:'check',project,candidate}) as CheckResult;
  assert.deepEqual(check.candidate,candidate);
  assert.ok(check.harnesses?.[0].assets.some(asset=>asset.path===skill && asset.availability==='expected'));
  assert.equal(readFileSync(instruction,'utf8'),'Original');
  assert.ok(!existsSync(path.join(project,skill)));
  call({action:'check',project,candidate,task:{hook:'SessionStart'}},1);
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

test('an agent resolves static assets consistently and keeps execution evidence separate',t=>{
  const {project,write,call,report}=setup(t);
  write('AGENTS.md','Lower priority');
  write('AGENTS.override.md','Use [monthly](.agents/skills/monthly/SKILL.md).');
  write('.agents/skills/monthly/SKILL.md','---\nname: monthly\ndescription: Report\n---\nRead [guide](guide.md).');
  write('.agents/skills/monthly/guide.md','Keep formulas.');
  write('.codex/hooks.json',{hooks:{SessionStart:[{hooks:[{type:'command',command:'node scripts/start.js'}]}]}});
  write('scripts/start.js','throw Error("Do not execute")');
  const read=()=>report(call({action:'check',project,configurationAgents:['codex']}) as CheckResult).harnesses![0];
  const first=read();
  assert.deepEqual(first,read());
  assert.equal(first.assets.find(a=>a.path==='AGENTS.md')?.availability,'shadowed');
  assert.equal(first.assets.find(a=>a.kind==='hook')?.availability,'unconfirmed');
  for (const kind of ['triggers','overrides','contains']) assert.ok(first.relations.some(r=>r.kind===kind),kind);
  write('.agents/skills/monthly/guide.md','Keep formulas and units.');
  assert.notEqual(read().fingerprint,first.fingerprint);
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

test('static findings follow evidence across Agent versions and working directories', t => {
  const { project, write, call, report } = setup(t);
  write('AGENTS.md', 'Root');
  write('sub/AGENTS.md', 'Nested');
  write('.agents/skills/check/SKILL.md', '---\nname: check\ndescription: Inspect a report\n---\n');
  write('.agents/skills/broken/SKILL.md', '---\nname: broken\n---\n');
  write('.codex/hooks.json', {hooks:{UnknownEvent:[{hooks:[{type:'command',command:'true'}]}]}});
  const inspect = (version?:string, cwd=project) => report(call({
    action:'check', project, cwd, configurationAgents:['codex'],
    agentVersions:version ? {codex:version} : {}, requiredInstructions:['AGENTS.md','sub/AGENTS.md'],
    rules:['instruction.entry','skill.manifest','hook.definition'],
  }) as CheckResult);
  const current = inspect('0.178.0-alpha.5');
  const facts = (result:CheckResult) => result.findings.map(f => [f.subject,f.status,f.message]);
  assert.deepEqual(facts(current),facts(inspect()));
  assert.deepEqual(facts(current),facts(inspect('99.0.0')));
  assert.equal(current.agentVersions.codex,'0.178.0-alpha.5');
  assert.equal(current.findings.find(f=>f.subject.endsWith('#AGENTS.md'))?.status,'passed');
  assert.equal(current.findings.find(f=>f.subject.endsWith('#sub/AGENTS.md'))?.status,'unconfirmed');
  assert.equal(inspect('0.178.0-alpha.5','sub').findings.find(f=>f.subject.endsWith('#sub/AGENTS.md'))?.status,'passed');
  for (const [name,status,availability] of [['check','passed','expected'],['broken','issue','blocked']]) {
    const file = '.agents/skills/'+name+'/SKILL.md';
    assert.equal(current.findings.find(f=>f.evidence[0]?.source===path.join(project,file))?.status,status);
    assert.equal(current.harnesses?.[0]?.assets.find(a=>a.path===file)?.availability,availability);
  }
  assert.equal(current.findings.find(f=>f.rule==='hook.definition')?.status,'unconfirmed');
  assert.equal(current.harnesses?.[0]?.assets.find(a=>a.kind==='hook')?.availability,'unconfirmed');
  write('AGENTS.override.md','Different instructions');
  const shadowed = inspect('0.178.0-alpha.5');
  assert.equal(shadowed.findings.find(f=>f.subject.endsWith('#AGENTS.md'))?.status,'issue');
  assert.equal(shadowed.harnesses?.[0]?.assets.find(a=>a.path==='AGENTS.md')?.availability,'shadowed');
  write('.codex/config.toml','project_doc_max_bytes = "unknown"');
  const uncertain = inspect('0.178.0-alpha.5');
  assert.equal(uncertain.findings.find(f=>f.subject.endsWith('#AGENTS.md'))?.status,'unconfirmed');
  assert.equal(uncertain.harnesses?.[0]?.assets.find(a=>a.path==='AGENTS.md')?.availability,'unconfirmed');
  assert.ok(uncertain.findings.some(f=>f.rule==='skill.manifest' && f.status==='issue'));
  write('.codex/config.toml','project_doc_max_bytes = 32768');
  write('.codex/hooks.json','{');
  assert.equal(inspect('0.178.0-alpha.5').findings.find(f=>f.subject.endsWith('#AGENTS.md'))?.status,'issue');
});

test('unreadable override keeps precedence uncertain without hiding Skill checks', {skip:process.platform==='win32'}, t=>{
  const {project,write,call,report}=setup(t);
  write('AGENTS.md','Root instructions');
  symlinkSync('AGENTS.md',path.join(project,'AGENTS.override.md'));
  write('.agents/skills/report/SKILL.md','---\nname: report\ndescription: Prepare a report\n---\n');
  const result=report(call({action:'check',project,configurationAgents:['codex'],agentVersions:{codex:'0.178.0-alpha.5'},
    requiredInstructions:['AGENTS.md']}) as CheckResult);
  assert.equal(result.findings.find(f=>f.rule==='instruction.entry')?.status,'unconfirmed');
  assert.equal(result.harnesses?.[0]?.assets.find(a=>a.path==='AGENTS.md')?.availability,'unconfirmed');
  assert.equal(result.findings.find(f=>f.rule==='skill.manifest')?.status,'passed');
});

test('both agent scopes report independent facts, and explicit observations stay separate from declarations', t => {
  const { project, write, call, report } = setup(t);
  write('AGENTS.md', '# Release\n\n1. Run `npm run verify:install`.\n');
  write('AGENTS.override.md', readFileSync(path.join(project, 'AGENTS.md'), 'utf8'));
  write('CLAUDE.md', '# Release\n\n@./rules/release.md\n\n@./missing.md\n');
  write('rules/release.md', '# Release\n\n@../CLAUDE.md\n');
  write('.claude/skills/release/SKILL.md', '---\nname: release\ndescription: Release the project.\n---\n\n1. Read [the checklist](checklist.md).\n');
  write('.claude/settings.json', {
    permissions: { allow: ['Bash'] },
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: './missing.sh' }, { type: 'command', command: './$BOOTSTRAP.sh' }] }] },
  });
  write('.codex/config.toml', 'project_doc_max_bytes = 32768\n');
  const scope = { project, configurationAgents: ['codex', 'claude-code'] as ('codex'|'claude-code')[],
    agentVersions: { codex: '0.178.0-alpha.5', 'claude-code': '3.0.0' } };
  const task = { hook: 'SessionStart/1/1', requiredOperation: 'Bash' };
  const requested = ['instruction.entry', 'instruction.import', 'skill.manifest', 'skill.reference', 'hook.definition', 'hook.target', 'hook.activation', 'permission.task'];
  const check = report(call({ action: 'check', ...scope, requiredInstructions: ['AGENTS.md', 'CLAUDE.md'], task, rules: requested }) as CheckResult);
  assert.ok(check.findings.some(f => f.rule === 'instruction.entry' && f.agent === 'codex' && f.subject.endsWith('#AGENTS.md') && f.status === 'passed'));
  assert.ok(check.findings.some(f => f.rule === 'instruction.import' && f.message.includes('cycle') && f.status === 'issue'));
  assert.ok(check.findings.some(f => f.rule === 'instruction.import' && f.message.includes('absent') && f.status === 'issue'));
  assert.ok(check.findings.some(f => f.rule === 'skill.manifest' && f.status === 'passed'));
  assert.ok(check.findings.some(f => f.rule === 'skill.reference' && f.status === 'issue'));
  assert.ok(check.findings.some(f => f.rule === 'hook.definition' && f.status === 'passed'));
  const hook = check.findings.find(f => f.rule === 'hook.target' && f.agent === 'claude-code' && f.subject.endsWith('SessionStart/1/1'))!;
  assert.equal(hook.status, 'issue');
  assert.ok(check.findings.some(f => f.rule === 'hook.target' && f.status === 'unconfirmed'));
  assert.ok(check.findings.some(f => f.rule === 'hook.activation' && f.status === 'unconfirmed'));
  assert.ok(check.findings.some(f => f.rule === 'permission.task' && f.status === 'unconfirmed'));

  write('agent.json', { project, cwd: project, agents: {
    'claude-code': { version: '3.0.0', hooks: { [task.hook]: 'unregistered' },
      permissions: { Bash: { decision: 'deny', source: 'managed-settings.json' } } },
  } });
  const stale = report(call({ action:'check', ...scope, agentVersions:{'claude-code':'3.0.1'}, task, evidenceFile:'agent.json' }) as CheckResult);
  for (const rule of ['hook.activation','permission.task']) {
    const finding = stale.findings.find(f=>f.agent==='claude-code' && f.rule===rule);
    assert.equal(finding?.status,'unconfirmed');
    assert.ok(finding?.evidence.every(e=>e.basis!=='agent_observation'));
  }
  const observed = report(call({ action: 'check', ...scope, task, evidenceFile: 'agent.json' }) as CheckResult);
  const permission = observed.findings.find(f => f.rule === 'permission.task' && f.agent === 'claude-code');
  assert.equal(permission?.status, 'issue');
  assert.deepEqual(permission?.evidence.map(e => e.basis), ['static', 'agent_observation']);
  assert.ok(observed.findings.some(f => f.rule === 'hook.activation' && f.agent === 'claude-code' && f.status === 'issue'));

  write('fixed.sh', 'touch unexpected\n');
  const settings = path.join(project, '.claude/settings.json');
  const updated = readFileSync(settings, 'utf8').replace('./missing.sh', './fixed.sh');
  write('.claude/settings.json', '\n' + updated);
  const rechecked = call({ action: 'recheck', project, checkId: check.checkId, findingId: hook.id }) as CheckResult;
  assert.equal(rechecked.findings[0]?.correspondence, 'matched');
  assert.equal(rechecked.findings[0]?.status, 'passed');
  assert.equal(existsSync(path.join(project, 'unexpected')), false);
});

test('read-only checks preserve unknown and inapplicable states and report scope or rule drift', t => {
  const { project, data, write, call } = setup(t);
  write('sub/AGENTS.md', '# Release\n\n1. Run `pnpm run verify`.\n');
  const empty = call({ action: 'check', project, rules: ['workflow.entry'] }) as CheckResult;
  assert.equal(empty.summary?.totals.not_applicable, 1);
  assert.deepEqual(empty.findings, []);
  const sub = call({ action: 'check', project, cwd: 'sub', rules: ['workflow.entry'] }) as CheckResult;
  assert.equal(sub.findings[0]?.status, 'unconfirmed');
  const db=new DatabaseSync(path.join(path.dirname(sub.summary!.reportPath),'..','workspace.db'));
  const record=JSON.parse(readFileSync(sub.summary!.reportPath,'utf8'));
  record.result.findings[0].revision='0';
  const body=JSON.stringify(record);
  db.prepare("UPDATE records SET body=?,sha256=? WHERE owner='diagnosis' AND kind='check' AND id=?")
    .run(body,createHash('sha256').update(body).digest('hex'),sub.checkId);
  db.close();
  writeFileSync(sub.summary!.reportPath,'untrusted edited report');
  assert.equal((call({ action: 'check_findings', project, checkId: sub.checkId, status: 'unconfirmed' }) as CheckResult).findings.length, 1);
  const revision = call({ action: 'recheck', project, checkId: sub.checkId }) as CheckResult;
  assert.equal(revision.findings[0]?.correspondence, 'revision_changed');
  renameSync(path.join(project, 'sub'), path.join(project, 'elsewhere'));
  const scope = call({ action: 'recheck', project, checkId: sub.checkId }) as CheckResult;
  assert.equal(scope.findings[0]?.correspondence, 'scope_changed');

  write('.claude/settings.json', '{"hooks": }');
  const invalid = call({ action: 'check', project, configurationAgents: ['claude-code'] }) as CheckResult;
  assert.equal(invalid.findings.find(f => f.rule === 'config.structure')?.status, 'issue');
  assert.equal(invalid.findings.find(f => f.rule === 'hook.target')?.causedBy,
    invalid.findings.find(f => f.rule === 'config.structure')?.id);
});

test('source Skill roots report coverage, resolve nested Markdown links, and ignore non-command literals', t => {
  const { project, write, call, report } = setup(t);
  for (const name of ['tech', ...Array.from({ length: 14 }, (_, i) => 'skill-' + i)]) {
    write(`skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: Test fixture\n---\n`);
  }
  write('skills/tech/SKILL.md', [
    '---\nname: tech\ndescription: Test fixture\n---',
    'Status: `N/A` or `shipped/released`.',
    'Read `references/design-reference.md`.', '- Read `agents/inspector-context.md`.',
    'If present, read `.nova/dev-prep.json`.',
    '剖析 Agent 源码时，读取 [Agent 源码剖析](references/agent-source-reading.md)。',
    '生成后使用[报告](missing-report.md)。',
    '',
  ].join('\n\n'));
  write('skills/tech/references/design-reference.md', 'Design notes.');
  write('skills/tech/agents/inspector-context.md', 'Context notes.');
  write('skills/tech/references/agent-source-reading.md', [
    'Read [the nested notes][notes].',
    '',
    '- [Manifest](../SKILL.md).',
    '',
    '[notes]: nested%20notes.md',
  ].join('\n'));
  write('skills/tech/references/nested notes.md', 'Nested notes.');
  const input = { action: 'check' as const, project, rules: ['skill.manifest', 'skill.reference', 'workflow.entry'] };
  const intact = report(call(input) as CheckResult);
  assert.equal(intact.truncated, false);
  assert.equal(intact.findings.filter(f => f.rule === 'skill.manifest' && f.status === 'passed').length, 15);
  assert.equal(intact.findings.filter(f => f.rule === 'workflow.entry' && f.status !== 'not_applicable').length, 0);
  assert.equal(intact.findings.filter(f => f.status === 'issue').length, 0);
  assert.ok(intact.coverage?.skillRoots.some(root => root.origin === 'source' && root.status === 'scanned'));
  assert.ok(intact.coverage?.documents.includes(path.join(project, 'skills/tech/references/nested notes.md')));

  rmSync(path.join(project, 'skills/tech/references/nested notes.md'));
  const nested = report(call(input) as CheckResult);
  const chain = nested.findings.find(f => f.status === 'issue')!;
  assert.equal(chain.evidence[0]?.line, 1);
  assert.match(chain.evidence[1]?.source ?? '', /nested notes\.md$/);
  assert.match(chain.evidence[2]?.source ?? '', /SKILL\.md$/);
  rmSync(path.join(project, 'skills/tech/references/agent-source-reading.md'));
  const direct = report(call(input) as CheckResult);
  const broken = direct.findings.filter(f => f.status === 'issue');
  assert.equal(broken.length, 1);
  assert.match(broken[0]?.evidence[1]?.source ?? '', /agent-source-reading\.md$/);
  assert.ok(broken[0]?.evidence[0]?.line);
  write('skills/tech/references/agent-source-reading.md', 'Restored.');
  const restored = call({ action: 'recheck', project, checkId: direct.checkId, findingId: broken[0]!.id }) as CheckResult;
  assert.equal(restored.findings[0]?.status, 'passed');
  assert.equal(restored.findings[0]?.correspondence, 'matched');
  call({ ...input, sourceSkillRoots: ['../outside'] }, 1);
});

test('default workspace check finds DSH project instructions and the two native Skill roots', t => {
  const { project, write, call, report } = setup(t);
  const manifest = '---\nname: verify\ndescription: Verify the project.\n---\n';
  mkdirSync(path.join(project, '.git'));
  write('AGENTS.md', 'Run `make check`.');
  write('Makefile', 'check:\n\ttouch unexpected\n');
  write('.dsh/skills/verify.md', manifest);
  write('.agents/skills/verify/SKILL.md', manifest);
  const result = report(call({ action: 'check', project }) as CheckResult);
  assert.deepEqual(result.configurationAgents, ['dsh']);
  assert.deepEqual(result.capabilities, [{ agent: 'dsh', discovery: true, loadObservation: false, isolatedExecution: false }]);
  assert.ok(result.findings.some(item => item.rule === 'instruction.entry' && item.status === 'passed'));
  assert.ok(result.findings.some(item => item.rule === 'workflow.entry' && item.status === 'passed'));
  const shared = result.findings.find(item => item.subject.startsWith(path.join(project, '.agents/skills/verify/SKILL.md')))!;
  assert.equal(shared.status, 'passed');
  assert.match(shared.message, /takes precedence/);
  assert.equal(shared.evidence[1]?.source, path.join(project, '.dsh/skills/verify.md'));
  assert.equal(existsSync(path.join(project, 'unexpected')), false);
});

test('default workspace check follows a DSH Bundle manifest and reports static failures with their declarations', t => {
  const { project, write, call, report } = setup(t);
  const patch = "- insert:\n    - name: example\n      config: !!js (() => { throw new Error('unevaluated') })()\n";
  const manifest = (patch: string | string[]) => ({
    dsh: { bundle: { patch }, manifestVersion: 1 }, files: ['prompts', 'skills'], scripts: { check: 'touch unexpected' },
  });
  write('package.json', manifest('./bundle.yml'));
  write('bundle.yml', patch);
  write('prompts/team/notes.md', 'Team prompt.');
  write('skills/verify/SKILL.md', '---\nname: verify\ndescription: Verify the project.\n---\n\n读取[说明](references/guide.md)。');
  write('skills/verify/references/guide.md', 'Guide.');
  const input = { action: 'check' as const, project };
  const baseline = report(call(input) as CheckResult);
  assert.deepEqual(baseline.configurationAgents, ['dsh']);
  assert.equal(baseline.findings.filter(item => item.status === 'issue').length, 0);
  assert.ok(baseline.findings.some(item => item.subject.endsWith('#dsh.bundle.patch') && item.status === 'unconfirmed'));
  assert.ok(baseline.findings.some(item => item.subject.endsWith('#scripts.check') && item.status === 'passed'));
  assert.ok(baseline.coverage?.documents.includes(path.join(project, 'skills/verify/SKILL.md')));
  assert.ok(baseline.coverage?.documents.includes(path.join(project, 'prompts/team/notes.md')));
  assert.equal(existsSync(path.join(project, 'unexpected')), false);

  write('package.json', manifest(['./missing.yml', './bundle.yml', '../outside.yml']));
  write('bundle.yml', 'insert: []');
  rmSync(path.join(project, 'skills/verify/references/guide.md'));
  const broken = report(call(input) as CheckResult);
  const patches = broken.findings.filter(item => item.subject.includes('#dsh.bundle.patch/'));
  assert.deepEqual(patches.map(item => item.status), ['issue', 'issue', 'unconfirmed']);
  assert.equal(patches[0]?.evidence[0]?.source, path.join(project, 'package.json'));
  assert.equal(patches[0]?.evidence[0]?.line, 4);
  assert.equal(patches[0]?.evidence[1]?.source, path.join(project, 'missing.yml'));
  assert.equal(patches[2]?.evidence.length, 1);
  assert.ok(broken.findings.some(item => item.rule === 'skill.reference' && item.status === 'issue' &&
    item.evidence[1]?.source === path.join(project, 'skills/verify/references/guide.md')));
  write('missing.yml', '[]');
  const restored = call({ action: 'recheck', project, checkId: broken.checkId, findingId: patches[0]!.id }) as CheckResult;
  assert.equal(restored.findings[0]?.status, 'passed');
  assert.equal(restored.findings[0]?.correspondence, 'matched');
});

test('Make rules are read statically, and missing workflow paths in a nested cwd stay unconfirmed', t => {
  const { project, write, call, report } = setup(t);
  write('AGENTS.md', [
    'Run `make test`.', 'Run `make absent-check`.', 'Run `make smoke-*`.',
    '执行 `python3 scripts/missing.py`。', 'Run `sh scripts/missing.sh`.',
    'Run `python3 scripts/verify_skills.py --root .`.',
  ].join('\n\n'));
  write('Makefile', 'test:\n\ttouch unexpected\n');
  write('scripts/verify_skills.py', 'raise RuntimeError("Do not run")');
  write('skills/tech/file.txt', 'Nested directory');
  const input = { action: 'check' as const, project, rules: ['workflow.entry'] };
  const normal = report(call(input) as CheckResult);
  assert.deepEqual(normal.findings.map(f => f.status), ['passed', 'issue', 'unconfirmed', 'issue', 'issue', 'passed']);
  assert.match(normal.findings[1]?.message ?? '', /absent-check/);
  assert.equal(existsSync(path.join(project, 'unexpected')), false);
  const nested = report(call({ ...input, cwd: 'skills/tech' }) as CheckResult);
  assert.equal(nested.findings[5]?.status, 'unconfirmed');
  assert.match(nested.findings[5]?.message ?? '', /working directory/);
  write('Makefile', 'include generated.mk\nsmoke-%:\n\ttouch unexpected\n');
  const dynamic = report(call(input) as CheckResult);
  assert.equal(dynamic.findings[1]?.status, 'unconfirmed');
  assert.match(dynamic.findings[1]?.message ?? '', /includes, patterns/);
});

test('declared directories and block-local cd distinguish missing scripts from unknown locations',t=>{
  const {project,write,call,report}=setup(t);
  write('.agents/skills/monthly/SKILL.md',[
    '---','name: monthly','description: Report','---','# 验证','',
    '请在 `app/` 目录执行以下命令。','','```bash','python scripts/check.py','node scripts/report.js','```','',
    '# Build','','```sh','cd app && npm run verify','cd scripts','python check.py','```','',
    '```sh','cd "$TARGET"','python scripts/check.py','```','',
    '```sh','cd ../outside && python unknown.py','```','',
    'Run `node scripts/report.js`.','','Working directory: `app/`','','Run `make test`.',
  ].join('\n'));
  write('app/scripts/check.py','pass');
  write('app/scripts/report.js','0');
  write('app/package.json',{scripts:{verify:'exit 1'}});
  write('app/Makefile','test:\n\texit 1\n');
  const scan=()=>report(call({action:'check',project,configurationAgents:['codex'],rules:['workflow.entry']}) as CheckResult);
  const findings=scan().findings;
  assert.deepEqual(findings.map(f=>f.status),['passed','passed','passed','passed','unconfirmed','unconfirmed','issue','passed']);
  assert.equal(findings[0].evidence[1]?.source,path.join(project,'app/scripts/check.py'));
  assert.equal(findings[2].evidence[0]?.line,17);
  rmSync(path.join(project,'app/scripts/check.py'));
  write('scripts/check.py','pass');
  assert.equal(scan().findings[0].status,'issue');
});

test('Codex hook targets flag required Claude project variables without executing shell syntax',t=>{
  const {project,write,call,report}=setup(t);
  const commands=['python "$CLAUDE_PROJECT_DIR/scripts/check.py"','sh ${CLAUDE_PROJECT_DIR}/check.sh',
    "echo '$CLAUDE_PROJECT_DIR'",'echo \\$CLAUDE_PROJECT_DIR','sh ${CLAUDE_PROJECT_DIR:-.}/check.sh',
    'echo $CLAUDE_PROJECT_DIR_SUFFIX','sh $CLAUDE_PLUGIN_ROOT/script.sh','sh $OTHER/script.sh',
    'CLAUDE_PROJECT_DIR=. && sh $CLAUDE_PROJECT_DIR/check.sh','echo ok # $CLAUDE_PROJECT_DIR',
    'sh "$(git rev-parse --show-toplevel)/check.sh"','sh scripts/check.sh'];
  write('scripts/check.sh','touch unexpected');
  write('.codex/hooks.json',{hooks:{PreToolUse:[{hooks:commands.map(command=>({type:'command',command}))}]}});
  write('.claude/settings.json',{hooks:{PreToolUse:[{hooks:[{type:'command',command:'sh "$CLAUDE_PROJECT_DIR/scripts/check.sh"'}]}]}});
  const result=report(call({action:'check',project,configurationAgents:['codex','claude-code'],rules:['hook.target']}) as CheckResult);
  const hooks=result.findings.filter(f=>f.agent==='codex');
  assert.deepEqual(hooks.map(f=>f.status),['issue','issue',...Array(9).fill('unconfirmed'),'passed']);
  for (const fact of hooks.slice(0,2)) {
    assert.match(fact.message,/Codex.*Claude Code.*CLAUDE_PROJECT_DIR.*git rev-parse/);
    assert.ok(!fact.repairable);
  }
  const config=readFileSync(path.join(project,'.codex/hooks.json'),'utf8');
  assert.equal(hooks[0].evidence[0].line,config.split('\n').findIndex(line=>line.includes('CLAUDE_PROJECT_DIR'))+1);
  assert.equal(result.findings.find(f=>f.agent==='claude-code')?.status,'passed');
  assert.equal(existsSync(path.join(project,'unexpected')),false);
});

test('list continuations set the working directory for subsequent commands in source order',t=>{
  const {project,write,call,report}=setup(t);
  const skill='.agents/skills/think-demo/SKILL.md';
  const command='bash scripts/do-release.sh --dev';
  const content=['---','name: think-demo','description: Release','---','## 执行','1. 确认当前版本。',
    '2. 选择目标平台。','工作目录：app/','- macOS 默认：`'+command+'`','- 工作目录：`other/`',
    '- Linux：`'+command+'`','','## 下一节','执行 `'+command+'`'].join('\r\n');
  write(skill,content);
  for (const dir of ['app','other']) write(dir+'/scripts/do-release.sh','exit 1');
  const result=report(call({action:'check',project,configurationAgents:['codex'],rules:['workflow.entry']}) as CheckResult);
  assert.deepEqual(result.findings.map(f=>[f.evidence[0]?.line,f.status,f.evidence[1]?.source]),[
    [9,'passed',path.join(project,'app/scripts/do-release.sh')],
    [11,'passed',path.join(project,'other/scripts/do-release.sh')],
    [14,'issue',path.join(project,'scripts/do-release.sh')],
  ]);
});

test('linked Skill references leave the mounted directory through its physical parent',{skip:process.platform==='win32'},t=>{
  const {project,write,call,report}=setup(t);
  const file='.agents/skills/think-demo/SKILL.md';
  const rule='.agents/rules/visual-explanation.md';
  write(file,'---\nname: think-demo\ndescription: Demo\n---\n[rule](../../rules/visual-explanation.md)\n\nRead [details](details.md).');
  write('.agents/skills/think-demo/details.md','Read [rules](../../rules/visual-explanation.md#example).');
  write(rule,'Read [child](extra.md).');
  write('.agents/rules/extra.md','Details');
  mkdirSync(path.join(project,'.claude'));
  symlinkSync('../.agents/skills',path.join(project,'.claude/skills'));
  const scan=()=>report(call({action:'check',project,configurationAgents:['codex','claude-code'],rules:['skill.reference']}) as CheckResult);
  const result=scan();
  for (const agent of ['codex','claude-code']) {
    const items=result.findings.filter(f=>f.agent===agent);
    assert.deepEqual(items.map(f=>f.status),Array(4).fill('passed'));
    assert.equal(items[0].evidence[0].source,path.join(project,agent==='codex'?file:'.claude/skills/think-demo/SKILL.md'));
    assert.equal(items[0].evidence[1].source,path.join(project,rule));
    assert.equal(items[3].evidence[1].source,path.join(project,'.agents/rules/extra.md'));
  }
  rmSync(path.join(project,rule));
  write('.claude/rules/visual-explanation.md','Wrong file');
  const broken=scan().findings.filter(f=>f.agent==='claude-code' && f.status==='issue');
  assert.equal(broken.length,2);
  assert.ok(broken.every(f=>f.evidence[1]?.source===path.join(project,rule)));
});

test('linked Markdown files resolve native imports and Skill links beside the real file',{skip:process.platform==='win32'},t=>{
  const {project,write,call,report}=setup(t);
  write('shared/guide.md','@./instructions.md');
  write('shared/instructions.md','Instructions');
  write('shared/demo.md','Read [notes](notes.md).\n\nRead [outside](../../outside.md).');
  write('shared/notes.md','Notes');
  write('.claude/outside.md','Unrelated file');
  mkdirSync(path.join(project,'.claude/skills/demo'),{recursive:true});
  symlinkSync('shared/guide.md',path.join(project,'CLAUDE.md'));
  symlinkSync('../../../shared/demo.md',path.join(project,'.claude/skills/demo/SKILL.md'));
  const result=report(call({action:'check',project,configurationAgents:['claude-code'],rules:['instruction.import','skill.reference']}) as CheckResult);
  const imported=result.findings.find(f=>f.rule==='instruction.import');
  assert.equal(imported?.status,'passed');
  assert.equal(imported?.evidence[1]?.source,path.join(project,'shared/instructions.md'));
  const links=result.findings.filter(f=>f.rule==='skill.reference');
  assert.deepEqual(links.map(f=>f.status),['passed','unconfirmed']);
  assert.equal(links[0].evidence[1]?.source,path.join(project,'shared/notes.md'));
  assert.ok(!result.coverage?.documents.includes(path.join(project,'.claude/outside.md')));
});

test('shared instructions and Skill roots retain host evidence and never grant an edit',{skip:process.platform==='win32'},t=>{
  const {project,write,call,report}=setup(t);
  write('AGENTS.md','Run `npm run check-utils`.');
  write('package.json',{scripts:{'check:utils':'exit 1'}});
  write('.agents/skills/monthly/SKILL.md','---\nname: monthly\ndescription: Report\n---\nRead [notes](notes.md).');
  write('.agents/skills/monthly/notes.md','Notes');
  mkdirSync(path.join(project,'.claude'));
  symlinkSync('AGENTS.md',path.join(project,'CLAUDE.md'));
  symlinkSync('../.agents/skills',path.join(project,'.claude/skills'));
  const result=report(call({action:'check',project,configurationAgents:['codex','claude-code']}) as CheckResult);
  for (const agent of ['codex','claude-code']) {
    const facts=result.findings.filter(f=>f.agent===agent);
    for (const rule of ['instruction.entry','skill.manifest','skill.reference']) {
      assert.equal(facts.find(f=>f.rule===rule)?.status,'passed',agent+' '+rule);
    }
    const workflow=facts.find(f=>f.rule==='workflow.entry');
    assert.equal(workflow?.status,'issue');
    if (agent==='claude-code') assert.ok(!workflow?.repairable);
  }
  assert.ok(result.coverage?.documents.includes(path.join(project,'.claude/skills/monthly/notes.md')));
  assert.deepEqual(result.coverage?.excluded,[]);
});

test('Skill aliases deduplicate within an agent and reject cycles, dangling links and outside targets',{skip:process.platform==='win32'},t=>{
  const {project,write,call,report}=setup(t);
  write('skills/monthly/SKILL.md','Read [notes](notes.md).');
  write('skills/monthly/notes.md','Notes');
  write('../private/SKILL.md','Read [hidden](private.md).');
  const root=path.join(project,'.claude/skills');
  mkdirSync(root,{recursive:true});
  for (const [name,target] of Object.entries({monthly:'../../skills/monthly',copy:'monthly',bad:'../../../private',
    cycle:'loop',loop:'cycle',dangling:'missing',parent:'..'})) symlinkSync(target,path.join(root,name));
  const result=report(call({action:'check',project,configurationAgents:['claude-code']}) as CheckResult);
  assert.equal(result.findings.filter(f=>f.rule==='skill.manifest' && f.status==='passed').length,1);
  assert.equal(result.findings.filter(f=>f.rule==='skill.reference').length,1);
  assert.ok(result.coverage?.skillRoots.some(item=>item.path===root && item.status==='partial'));
  assert.equal(result.coverage?.excluded.filter(item=>item.path.startsWith(root+'/')).length,5);
  assert.doesNotMatch(JSON.stringify(result),/private\.md/);
});

test('unsafe links are visible and deep documents are still checked', { skip: process.platform === 'win32' }, t => {
  const { project, write, call, report } = setup(t);
  write('AGENTS.md', 'Project instructions');
  symlinkSync('AGENTS.md', path.join(project, 'CLAUDE.md'));
  symlinkSync('../outside.md', path.join(project, '.claude-link'));
  write('.claude/CLAUDE.local.md', 'Local notes');
  symlinkSync('../.claude-link', path.join(project, '.claude/CLAUDE.md'));
  write('.claude/skills/tech/SKILL.md', 'Read [notes](ref-0.md).');
  for (let i = 0; i < 11; i++) write(`.claude/skills/tech/ref-${i}.md`, `Read [next](ref-${i + 1}.md).`);
  const result = report(call({ action: 'check', project, configurationAgents: ['claude-code'] }) as CheckResult);
  assert.ok(result.findings.some(f => f.rule === 'instruction.entry' && f.status === 'passed' &&
    f.evidence[0]?.source === path.join(project, 'CLAUDE.md')));
  assert.equal(result.coverage?.excluded.filter(item => item.reason.includes('Symbolic links')).length, 1);
  assert.equal(result.truncated, false);
  assert.ok(result.findings.some(f => f.rule === 'skill.reference' && f.status === 'issue' && /ref-11.md/.test(f.message)));
});

test('large checks return a bounded summary and keep a queryable snapshot above the CLI byte limit', t => {
  const { project, write, call, report } = setup(t);
  for (let i = 0; i < 66; i++) {
    const name = 'fixture-' + i;
    write(`.agents/skills/${name}/SKILL.md`, `---\nname: ${name}\ndescription: Test fixture\n---\n`);
  }
  write('.claude/skills/tech/SKILL.md', 'Read [the first document](ref-0.md).');
  for (let i = 0; i < 310; i++) {
    write(`.claude/skills/tech/ref-${i}.md`, `Read [the next document](ref-${i + 1}.md).`);
  }
  const file = '.claude/skills/tech/ref-309.md';
  const failures = Array.from({ length: 1000 }, (_, i) => `Read [材料 ${i}](missing-${i}.md).`).join('\n\n');
  write(file, `[Return to the Skill](SKILL.md).\n\n[Browse the docs](navigation.md).\n\n${failures}`);
  write('.claude/skills/tech/navigation.md', 'Read [not a workflow dependency](unrelated-missing.md).');
  const result = call({ action: 'check', project, configurationAgents: ['codex', 'claude-code'],
    rules: ['skill.manifest', 'skill.reference'] }) as CheckResult;
  const full = report(result);
  assert.equal(result.truncated, false);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 16 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(full)) > 2 * 1024 * 1024);
  assert.equal(result.summary?.totals.issue, 1000);
  assert.equal(result.summary?.returned, result.findings.length);
  assert.ok(result.summary.matched > result.summary.returned);
  assert.equal(full.findings.filter(f => f.agent === 'codex' && f.rule === 'skill.manifest' && f.status === 'passed').length, 66);
  assert.ok((full.coverage?.documents.length ?? 0) > 300);
  assert.equal(result.summary.coverage.documents, full.coverage?.documents.length);
  assert.ok(!full.coverage?.documents.includes(path.join(project, '.claude/skills/tech/navigation.md')));
  assert.equal(new Set(full.findings.map(item => item.id)).size, full.findings.length);

  const request = { action: 'check_findings' as const, project, checkId: result.checkId };
  const query = call({ ...request, path: file, rule: 'skill.reference', status: 'issue' }) as CheckResult;
  assert.equal(query.summary?.matched, 1000);
  assert.ok(query.findings.every(item => item.status === 'issue' && item.evidence[0]?.source === path.join(project, file)));
  assert.ok(Buffer.byteLength(JSON.stringify(query)) < 16 * 1024);
  assert.equal((call({ ...request, path: '.claude/skills/other' }) as CheckResult).summary?.matched, 0);
  call({ ...request, path: '../outside' }, 1);
  call({ ...request, findingId: 'does-not-belong' }, 1);
  const broken = full.findings.find(f => f.status === 'issue' && /missing-999.md/.test(f.message))!;
  assert.ok(broken);
  assert.ok(!result.findings.some(f => f.id === broken.id));
  const detail = call({ ...request, findingId: broken.id }) as CheckResult;
  assert.deepEqual(detail.findings, [broken]);
  write('.claude/skills/tech/missing-999.md', 'Restored.');
  assert.deepEqual(call({ ...request, findingId: broken.id }), detail);

  const fixed = call({ action: 'recheck', project, checkId: result.checkId, findingId: broken.id }) as CheckResult;
  assert.equal(fixed.findings[0]?.status, 'passed');
  assert.equal(fixed.findings[0]?.correspondence, 'matched');
  const fresh = call({ action: 'recheck', project, checkId: result.checkId }) as CheckResult;
  assert.equal(fresh.previousCheckId, result.checkId);
  assert.deepEqual(fresh.changes, { new: 0, resolved: 1, removed: 0, open: 999, unmatched: 0 });
  assert.equal(fresh.summary?.totals.issue, 999);
});

test('a failed report write returns an error without a successful result or a workspace edit', t => {
  const { project, data, write, call } = setup(t);
  const original = 'Run `make test`.\n';
  write('AGENTS.md', original);
  mkdirSync(data);
  const blocked = path.join(data, 'workspaces');
  writeFileSync(blocked, 'occupied by a file');
  const error = call({ action: 'check', project }, 1) as { error: { code: string } };
  assert.equal(error.error.code, 'CHECK_CONFLICT');
  assert.equal(readFileSync(blocked, 'utf8'), 'occupied by a file');
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), original);
});

test('directory references pass without scanning their contents or accepting directories as scripts', t => {
  const { project, write, call, report } = setup(t);
  write('.agents/skills/test/SKILL.md', [
    '---\nname: test\ndescription: Directory fixture\n---',
    'Read [decision records](decisions/).',
    'Read [missing records](missing/).',
    'Run `python3 .agents/skills/test/decisions`.',
  ].join('\n\n'));
  write('.agents/skills/test/decisions/README.md', 'Read [missing](missing.md).');
  const view = call({ action: 'check', project, rules: ['skill.reference', 'workflow.entry'] }) as CheckResult;
  const result = report(view);
  const links = result.findings.filter(item => item.rule === 'skill.reference');
  assert.deepEqual(links.map(item => item.status), ['passed', 'issue']);
  assert.match(links[0]!.evidence[1]!.detail, /directory exists/);
  assert.ok(!result.coverage?.readFiles.some(file => file.endsWith('README.md')));
  assert.equal(result.findings.find(item => item.rule === 'workflow.entry')?.status, 'unconfirmed');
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

for (const added of ['run-job.js','runjob.js']) {
  test('recheck a unique workflow replacement before applying after adding '+added,t=>{
    const {project,write,call}=setup(t);
    const original='Run `node scripts/run-job.js`.';
    write('AGENTS.md',original);
    write('scripts/run_job.js','// Existing workflow');
    const check=call({action:'check',project,configurationAgents:['codex'],rules:['workflow.entry']}) as CheckResult;
    const finding=check.findings.find(row=>row.repairable);
    assert.ok(finding);
    const repair=call({action:'improvement_start',project,checkId:check.checkId,findingId:finding.id}) as ImprovementResult;
    assert.ok(repair.candidates[0]);
    const review=call({action:'change_review',...repair.candidates[0]}) as ChangeResult;
    write('scripts/'+added,'// User change');
    const result=call({action:'change_apply',...repair.candidates[0],activationVersion:review.activationVersion},1) as {error:{code:string}};
    assert.equal(result.error.code,'CHANGE_CONFLICT');
    assert.equal(readFileSync(path.join(project,'AGENTS.md'),'utf8'),original);
  });
}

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

test('diagnosis never imports, reads or overwrites checks owned by the previous plugin',t=>{
  const {call,project,write}=setup(t);
  write('AGENTS.md','Run `pnpm run verify:installation`.');
  write('package.json',{scripts:{'verify:install':'true'}});
  const query={action:'check' as const,project,rules:['workflow.entry']};
  const first=call(query) as CheckResult;
  const {checkId}=first;
  const db=new DatabaseSync(path.join(path.dirname(first.summary!.reportPath),'..','workspace.db'));
  t.after(()=>db.close());
  const old=db.prepare("UPDATE records SET owner='rules' WHERE owner='diagnosis' AND kind='check' AND id=? RETURNING *").get(checkId);
  assert.ok(old);
  const findingId=first.findings[0].id;
  call({action:'check_findings',project,checkId},1);
  call({action:'recheck',project,checkId},1);
  call({action:'improvement_start',project,checkId,findingId},1);
  const next=call(query) as CheckResult;
  assert.notEqual(next.checkId,checkId);
  assert.equal((call({action:'check_findings',project,checkId:next.checkId}) as CheckResult).findings.length,1);
  assert.deepEqual(db.prepare("SELECT * FROM records WHERE kind='check' AND id=?").all(checkId),[old]);
});
