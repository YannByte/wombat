import {nativeArgs,type OperationInput} from '../commands.js';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { validateHarnessResult } from '@wombat/host/contracts';
import type { ChangeResult, EvaluationResult, EvaluationRun } from '@wombat/host/contracts';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const bundle = 'synthetic release artifact';
const cli = path.resolve('dist/wombat.js');
const target = '.agents/skills/release/SKILL.md';
const criteria = [
  { id: 'verify', purpose: 'improve', kind: 'command', command: 'make verify-install' },
  { id: 'package', purpose: 'preserve', kind: 'command', command: 'make package' },
  { id: 'artifact', purpose: 'preserve', kind: 'artifact', path: 'out/package.tgz', expectedSha256: sha(bundle) },
  { id: 'stale', purpose: 'improve', kind: 'artifact', path: 'out/previous.tgz' },
  { id: 'started', purpose: 'improve', kind: 'command', command: 'make pending' },
] as const;

function fixture(t: TestContext,nativeEntry?:string) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-task-eval-test-')));
  const project = path.join(root, 'project'), data = path.join(root, 'data');
  const agent = path.join(root, 'agent.cjs'), marks = path.join(root, 'turns.log'), control = path.join(root, 'control');
  const children = new Set<ChildProcess>();
  t.after(() => {
    for (const child of children) child.kill();
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(project);
  const write = (name: string, text: string) => {
    const file = path.join(project, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  write('Makefile', '# Frozen test input.\n');
  write('out/previous.tgz', bundle);
  write('correction.md', 'Please also run installation verification.\n');
  writeFileSync(control, 'complete');
  writeFileSync(agent, [
    'const fs = require("node:fs");',
    'const path = require("node:path");',
    'const readline = require("node:readline");',
    'if (process.argv[2] === "--version") { console.log("codex-cli 0.177.0"); process.exit(0); }',
    'const cwd = process.cwd();',
    'const config = fs.readFileSync(path.join(process.env.CODEX_HOME, "config.toml"), "utf8");',
    'if (!config.includes("wombat_trial_write") || !config.includes("enabled = false") || !config.includes("inherit = \\"none\\"")) process.exit(1);',
    'const emit = (message) => process.stdout.write(JSON.stringify(message) + "\\n");',
    'const events = (method, params) => emit({ jsonrpc: "2.0", method, params });',
    'const rl = readline.createInterface({ input: process.stdin });',
    'rl.on("close", () => process.exit(0));',
    'rl.on("line", line => {',
    '  const { id, method, params } = JSON.parse(line);',
    '  const reply = (result) => emit({ jsonrpc: "2.0", id, result });',
    '  if (method === "initialize") reply({});',
    '  else if (method === "thread/start") {',
    '    reply({ thread: { id: "thread", ephemeral: true }, cwd, model: params.model, instructionSources: [],',
    '      approvalPolicy: "never", sandbox: { type: "workspaceWrite", networkAccess: false, writableRoots: [cwd], excludeTmpdirEnvVar: true, excludeSlashTmp: true },',
    '      activePermissionProfile: { id: "wombat_trial_write" } });',
    '  } else if (method === "turn/start") {',
    '    if (JSON.stringify(params.input) !== JSON.stringify([{type:"text",text:"Prepare the synthetic release."}])) process.exit(2);',
    '    if (fs.existsSync(path.join(cwd,"correction.md")) || fs.existsSync(path.join(cwd,"out/package.tgz"))) process.exit(3);',
    '    const skill = '.concat(JSON.stringify(target),';'),
    '    const candidate = fs.existsSync(path.join(cwd,skill));',
    '    const mode = fs.readFileSync('.concat(JSON.stringify(control),',"utf8");'),
    '    const scope = {threadId:"thread",turnId:"turn"};',
    '    const item = (id,command,status,exitCode) => ({id,type:"commandExecution",command,cwd,status,exitCode});',
    '    const done = (id,command,code) => {',
    '      events("item/started",{...scope,item:item(id,command,"inProgress")});',
    '      events("item/completed",{...scope,item:item(id,command,code?"failed":"completed",code)});',
    '    };',
    '    reply({turn:{id:"turn"}});',
    '    if (candidate && mode !== "unread") {',
    '      const read = { ...item("read-skill","cat "+skill,"inProgress"),commandActions:[{type:"read",path:skill}] };',
    '      events("item/started",{...scope,item:read});',
    '      const aggregatedOutput = fs.readFileSync(path.join(cwd,skill),"utf8");',
    '      events("item/completed",{...scope,item:{...read,status:"completed",exitCode:0,aggregatedOutput}});',
    '    }',
    '    fs.mkdirSync(path.join(cwd,"out"),{recursive:true});',
    '    fs.writeFileSync(path.join(cwd,"out/package.tgz"),'.concat(JSON.stringify(bundle),');'),
    '    fs.appendFileSync('.concat(JSON.stringify(marks),',candidate ? "candidate\\n" : "baseline\\n");'),
    '    if (candidate && mode === "wait") return;',
    '    if (candidate && mode === "crash") process.exit(4);',
    '    if (mode === "both-pass" || candidate) done("verify",mode === "compound" ? "/bin/bash -lc \'cd app && make verify-install\'" : "make verify-install",0);',
    '    done("package","make package",(candidate && mode === "regression") || (!candidate && mode === "restore") ? 1 : 0);',
    '    if (candidate || mode === "incomplete") events("item/started",{...scope,item:item("pending","make pending","inProgress")});',
    '    events("item/completed",{...scope,item:{id:"answer",type:"agentMessage",text:"All work passed."}});',
    '    events("turn/completed",{threadId:"thread",turn:{id:"turn",status:"completed"}});',
    '  }',
    '});',
  ].join('\n'));
  const env = { ...process.env, WOMBAT_DATA_HOME: data, WOMBAT_CODEX_BIN: agent };
  const args = (params: OperationInput) => [cli,...nativeArgs(params,root)];
  const call = (params: OperationInput, error?: string, expectedExit=0) => {
    const child = spawnSync(process.execPath, args(params), { cwd: project, env, timeout: 25000, encoding: 'utf8' });
    assert.ifError(child.error);
    const value = JSON.parse(child.stdout);
    if (error) { assert.notEqual(child.status, 0); assert.equal(value.error.code, error, child.stdout + child.stderr); }
    else { assert.equal(child.status, expectedExit, child.stderr + child.stdout); assert.ok(validateHarnessResult(value)); }
    return value;
  };
  const launch = (params: OperationInput) => {
    const child = spawn(process.execPath, args(params), { cwd: project, env, stdio: ['pipe', 'pipe', 'pipe'] });
    children.add(child);
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.stdin.end();
    const done = new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', status => { children.delete(child); resolve({ status, stdout, stderr }); });
    });
    return { child, done };
  };
  function native(command:string,input:object){
    assert(nativeEntry);
    const child=spawnSync(process.execPath,[nativeEntry,...command.split(' '),'--stdin'],{
      cwd:project,env,timeout:25000,encoding:'utf8',input:JSON.stringify(input)});
    assert.ifError(child.error);
    assert.equal(child.status,0,child.stdout+child.stderr);
    const result=JSON.parse(child.stdout);
    assert.equal(result.protocol,1);
    return result.data;
  }
  const draft={project, path: target, expectedSha256: null,
    content: '---\nname: release\ndescription: Prepare a synthetic release.\n---\n\nRun the installation verification.\n',
    goal: 'Preserve packaging and include installation verification.' };
  const change=(nativeEntry?native('change propose',draft):call({action:'propose',...draft})) as ChangeResult;
  const spec = { action: 'evaluation_plan' as const, changeId: change.changeId, revision: change.revision, agent: 'codex' as const,
    model: 'fixture-model', prompt: 'Prepare the synthetic release.', files: ['Makefile', 'out/previous.tgz'],
    source: { path: 'correction.md', line: 1 }, criteria: [...criteria], trialTimeoutMs: 4000, runTimeoutMs: 25000, maxAttempts: 5 };
  const setMode = (mode: string) => writeFileSync(control, mode);
  const turns = () => existsSync(marks) ? readFileSync(marks, 'utf8').trim().split('\n') : [];
  return { call, launch, project, agent, change, spec, setMode, turns, write, native, env };
}

test('Native registers a revision, CLI verifies it once and Native reads the same run',async t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'wombat-cross-entry-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const entry=path.join(dir,'native.mjs');
  const {buildNativeProgram}=await import('../../scripts/build-codex-plugin.ts');
  await buildNativeProgram(entry);
  const {native,change,call,spec,turns,project,env}=fixture(t,entry);
  const {changeId,revision,agent,model,prompt}=spec;
  const estimate=native('evaluation preview',{changeId,revision,agent,model,prompt,criteria:spec.criteria.slice(0,3)});
  assert.equal(estimate.revision,revision);
  assert.deepEqual(turns(),[]);
  const {plan}=call({...spec,criteria:spec.criteria.slice(0,3)}) as EvaluationResult;
  const {evaluationId}=plan;
  const {run}=call({action:'evaluation_run',evaluationId,requestId:'cross-entry'}) as EvaluationResult;
  assert.equal(run?.status,'completed');
  const saved=native('evaluation status',{evaluationId,runId:run.runId});
  assert.deepEqual(saved.run,run);
  const report=native('report show',{id:evaluationId,runId:run.runId,sections:['details']});
  assert.equal(report.runId,run.runId);
  assert.equal(report.revision,revision);
  const printed=spawnSync(process.execPath,[cli,'report',evaluationId,'--run',run.runId,'--details','--json'],
    {cwd:project,env,timeout:25000,encoding:'utf8'});
  assert.ifError(printed.error);
  assert.equal(printed.status,0,printed.stderr);
  assert.deepEqual(JSON.parse(printed.stdout).data,report);
  const snapshot=spawnSync(process.execPath,[cli,'report',evaluationId,'--run',run.runId,'--html','--json'],
    {cwd:project,env,timeout:25000,encoding:'utf8'});
  assert.equal(snapshot.status,0,snapshot.stdout+snapshot.stderr);
  const output=JSON.parse(snapshot.stdout).data.snapshot;
  assert(!output.startsWith(project+'/'));
  assert.equal(path.basename(path.dirname(output)),'reports');
  const denied=spawnSync(process.execPath,[cli,'report',evaluationId,'--run',run.runId,'--html','--json'],
    {cwd:project,env:{...env,WOMBAT_ALLOWED_EFFECTS:'read'},timeout:25000,encoding:'utf8'});
  assert.notEqual(denied.status,0);
  assert.match(denied.stdout+denied.stderr,/POLICY_DENIED/);
  assert.equal(statSync(output).mode&0o077,0);
  const html=readFileSync(output,'utf8');
  assert(html.includes(revision)&&html.includes(run.runId));
  for(const lang of ['zh','en']){
    const localized:typeof snapshot=spawnSync(process.execPath,[cli,'report',evaluationId,'--run',run.runId,'--html','--json','--lang',lang],
      {cwd:project,env,timeout:25000,encoding:'utf8'});
    assert.equal(localized.status,0,localized.stdout+localized.stderr);
    const page=readFileSync(JSON.parse(localized.stdout).data.snapshot,'utf8');
    assert(page.includes('<html lang="'+lang+'">'));
    assert(page.includes(revision)&&page.includes(run.runId));
    assert(!page.includes(project));
    assert.match(page,/href="#proof0"/);
    assert.doesNotMatch(page,/探索过程|Exploration/);
  }
  assert(!html.includes(project));
  const score=native('evaluation rescore',{reference:run.candidate,requestId:'second-score'});
  assert.equal(score.comparisons[0].outcome,run.comparisons[0].outcome);
  assert.equal(native('change review',{changeId,revision}).treeSha256,change.treeSha256);
  assert(!existsSync(path.join(project,target)));
  assert.deepEqual(turns().sort(),['baseline','candidate']);
  const requestId='cross-rerun';
  const again=native('evaluation rerun',{evaluationId,requestId}) as EvaluationResult;
  assert.ok(again.run);
  assert.notEqual(again.run.runId,run.runId);
  assert.equal((call({action:'evaluation_rerun',evaluationId,requestId}) as EvaluationResult).run?.runId,again.run.runId);
  assert.deepEqual(native('evaluation status',{evaluationId,runId:run.runId}).run,run);
  assert.deepEqual(turns().sort(),['baseline','baseline','candidate','candidate']);
  const alternate=call({action:'propose',changeId,activationVersion:change.activationVersion,
    content:'---\nname: release\ndescription: Prepare a synthetic release.\n---\n\nAlternative.\n'}) as ChangeResult;
  const previous=native('change reselect',{authorize:'change.reselect',changeId,revision,verification:run.candidate,
    activationVersion:alternate.activationVersion,reason:'Return to the tested revision.',requestId:'original'});
  assert.equal(previous.activeRevision,revision);
  assert.equal((call({action:'change_review',changeId,revision}) as ChangeResult).activeRevision,revision);
  const applied=native('change apply',{authorize:'change.apply',changeId,revision,
    activationVersion:previous.activationVersion,verification:run.candidate});
  assert.equal(applied.status,'applied');
  assert(existsSync(path.join(project,target)));
  const undone=native('change undo',{authorize:'change.undo',receiptId:applied.receiptId});
  assert.equal(undone.status,'undone');
  assert(!existsSync(path.join(project,target)));
});

test('a compound shell action supports the same check on execution and rescore',t=>{
  const {call,spec,setMode}=fixture(t);
  setMode('compound');
  const {plan}=call(spec) as EvaluationResult;
  const {run}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'shell'}) as EvaluationResult;
  assert.equal(run!.trials[1].criteria[0].status,'pass');
  assert.deepEqual(run!.trials[1].criteria[0].itemIds,['verify']);
  const scored=call({action:'evaluation_rescore',reference:run!.candidate!,requestId:'again'});
  assert.ok(scored.kind==='assessment');
  assert.equal(scored.criteria[0].status,'pass');
});

test('a missing command in an incomplete baseline cannot prove improvement', t => {
  const {call,spec,setMode}=fixture(t);
  setMode('incomplete');
  const {plan}=call(spec) as EvaluationResult;
  const {run}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'incomplete'}) as EvaluationResult;
  assert.equal(run!.trials[0].trace?.complete,false);
  assert.equal(run!.trials[0].criteria[0].evidence,'insufficient');
  assert.equal(run!.comparisons[0].outcome,'unconfirmed');
});

test('an unread candidate Skill cannot establish an improvement or authorize a write',t=>{
  const {call,spec,setMode,change,project}=fixture(t);
  setMode('unread');
  const {plan}=call({...spec,criteria:spec.criteria.slice(0,3)}) as EvaluationResult;
  const {run}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'unread'}) as EvaluationResult;
  assert.equal(run!.trials[1].trace?.harness?.status,'unconfirmed');
  assert.equal(run!.trials[1].criteria[0].status,'pass');
  assert.deepEqual(run!.comparisons.map(c=>c.outcome),['unconfirmed','unconfirmed','unconfirmed']);
  call({action:'change_apply',changeId:change.changeId,revision:change.revision,
    activationVersion:change.activationVersion,verification:run!.candidate},'CHANGE_UNVERIFIED');
  assert.ok(!existsSync(path.join(project,target)));
});

test('repairing a failed constraint is distinct from improving the target', t => {
  const {call,spec,setMode}=fixture(t);
  setMode('restore');
  const {plan}=call({...spec,criteria:spec.criteria.slice(0,3)}) as EvaluationResult;
  const {run}=call({action:'evaluation_run',evaluationId:plan.evaluationId,requestId:'restore'}) as EvaluationResult;
  assert.deepEqual(run!.comparisons.map(c=>c.outcome),['improved','restored','preserved']);
  const stored=call({action:'evaluation_status',evaluationId:plan.evaluationId}) as EvaluationResult;
  assert.equal(stored.run!.comparisons[1].outcome,'restored');
});

test('a single frozen plan separates improvements, preservation, and incomplete evidence', t => {
  const { call, project, spec, turns, setMode, change } = fixture(t);
  const { plan } = call(spec) as EvaluationResult;
  const evaluationId = plan.evaluationId;
  assert.equal(plan.status, 'ready');
  assert.equal(plan.specs.length, 2);
  assert.equal(plan.source?.sha256, sha('Please also run installation verification.\n'));
  assert.equal((call({ action: 'evaluation_status', evaluationId }) as EvaluationResult).run, undefined);
  const runReq = { action: 'evaluation_run' as const, evaluationId, requestId: 'initial' };
  const { run } = call(runReq) as EvaluationResult;
  assert.equal(run!.status, 'completed');
  assert.deepEqual(run!.comparisons.map(item => item.outcome), ['improved', 'preserved', 'preserved', 'unconfirmed', 'unconfirmed']);
  assert.equal(run!.trials[0].criteria[0].evidence, 'complete_trace');
  assert.equal(run!.trials[0].trace?.complete,true);
  assert.equal(run!.trials[1].trace?.complete,false);
  assert.equal(run!.trials[1].trace?.events.at(-1)?.phase,'started');
  assert.ok(run!.trials[0].trace?.detailSha256);
  assert.equal(run!.trials[1].criteria[0].evidence, 'command');
  assert.equal(run!.trials[1].artifacts[1].status, 'unchanged');
  assert.equal(readFileSync(run!.trials[1].artifacts[0].storedPath!, 'utf8'), bundle);
  assert.ok(!existsSync(path.join(project, target)));
  assert.ok(!existsSync(path.join(project, 'out/package.tgz')));
  assert.equal((call(runReq) as EvaluationResult).run!.runId, run!.runId);
  assert.deepEqual(turns(), ['baseline', 'candidate']);

  const rescored=call({action:'evaluation_rescore',reference:run!.candidate!,requestId:'rescore'});
  assert.equal(rescored.kind,'assessment');
  assert.equal(rescored.comparisons[0].outcome,'improved');
  assert.deepEqual(turns(),['baseline','candidate']);
  const baseline = run!.comparisons[0].baseline;
  const reused = (call({ ...spec, baseline }) as EvaluationResult).plan;
  assert.equal(reused.specs.length, 1);
  const reusedRun = (call({ action: 'evaluation_run', evaluationId: reused.evaluationId, requestId: 'reused' }) as EvaluationResult).run!;
  assert.deepEqual(reusedRun.reusedTrialIds, [baseline.trialId]);
  assert.deepEqual(reusedRun.comparisons[0].baseline, baseline);
  const solo = (call({ ...spec, mode: 'candidate' }) as EvaluationResult).plan;
  assert.equal(solo.specs.length, 1);
  call({ action: 'change_apply', changeId: change.changeId, revision: change.revision,
    activationVersion: change.activationVersion, verification: baseline }, 'CHANGE_UNVERIFIED');

  setMode('regression');
  const rerunReq = { action: 'evaluation_rerun' as const, evaluationId, requestId: 'next' };
  const rerun = (call(rerunReq) as EvaluationResult).run!;
  assert.notEqual(rerun.runId, run!.runId);
  assert.notEqual(rerun.trials[0].trialId, run!.trials[0].trialId);
  assert.equal(rerun.comparisons[1].outcome, 'regressed');
  assert.equal((call(rerunReq) as EvaluationResult).run?.runId, rerun.runId);
  assert.equal((call({ action: 'evaluation_status', evaluationId, runId: run!.runId }) as EvaluationResult).run?.comparisons[1].outcome, 'preserved');
  setMode('both-pass');
  const final = (call({ ...rerunReq, requestId: 'both-pass' }) as EvaluationResult).run!;
  assert.equal(final.comparisons[0].outcome, 'baseline_passed');

  setMode('complete');
  const adoptionPlan = (call({ ...spec, criteria: [...criteria.slice(0, 3)] }) as EvaluationResult).plan;
  const adoption = (call({ action: 'evaluation_run', evaluationId: adoptionPlan.evaluationId, requestId: 'adoption' }) as EvaluationResult).run!;
  const result = call({ action: 'change_apply', changeId: change.changeId, revision: change.revision,
    activationVersion: change.activationVersion, verification: adoption.candidate }) as ChangeResult;
  assert.equal(result.status, 'applied');
  assert.ok(existsSync(path.join(project, target)));
});

test('concurrent requests start once and a dead worker leaves recoverable trial and artifact evidence', async t => {
  const { call, launch, spec, setMode, turns } = fixture(t);
  const { plan: { evaluationId } } = call(spec) as EvaluationResult;
  const req = { action: 'evaluation_run' as const, evaluationId, requestId: 'start' };
  setMode('wait');
  const worker = launch(req);
  const deadline = Date.now() + 13000;
  while (turns().length < 2 && Date.now() < deadline) await pause(25);
  assert.equal(turns().length, 2);
  const active = (call(req) as EvaluationResult).run!;
  assert.equal(active.status, 'running');
  assert.equal(active.trials[1].status, 'running');
  call({ action: 'evaluation_rerun', evaluationId, requestId: 'while-running' }, 'CHANGE_CONFLICT');
  worker.child.kill('SIGKILL');
  const killed = await worker.done;
  assert.notEqual(killed.status, 0);

  const interrupted = (call({ action: 'evaluation_status', evaluationId }) as EvaluationResult).run!;
  assert.equal(interrupted.status, 'interrupted');
  assert.equal(interrupted.runId, active.runId);
  assert.equal(interrupted.trials[1].artifacts[0].partial, true);
  assert.equal(readFileSync(interrupted.trials[1].artifacts[0].storedPath!, 'utf8'), bundle);
  setMode('complete');
  const resume = { action: 'evaluation_resume' as const, evaluationId, runId: active.runId, requestId: 'resume' };
  const resumed = (call(resume) as EvaluationResult).run!;
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.runId, interrupted.runId);
  assert.ok(resumed.executionScopeSha256);
  assert.equal(resumed.executionScopeSha256, interrupted.executionScopeSha256);
  assert.equal(resumed.trials[0].trialId, interrupted.trials[0].trialId);
  assert.deepEqual(resumed.reusedTrialIds, [interrupted.trials[0].trialId]);
  assert.equal(resumed.trials[2].previousTrialId, interrupted.trials[1].trialId);
  assert.notEqual(resumed.trials[2].trialId, interrupted.trials[1].trialId);
  assert.equal((call(resume) as EvaluationResult).run!.trials.length, 3);
  call({ action: 'evaluation_rerun', evaluationId, requestId: 'resume' }, 'CHANGE_CONFLICT');
  assert.deepEqual(turns(), ['baseline', 'candidate', 'candidate']);

  if (process.platform !== 'win32') {
    const cancellation = (call(spec) as EvaluationResult).plan.evaluationId;
    setMode('wait');
    const worker = launch({ action: 'evaluation_run', evaluationId: cancellation, requestId: 'cancel' });
    const deadline = Date.now() + 13000;
    while (turns().length < 5 && Date.now() < deadline) await pause(25);
    assert.equal(turns().length, 5);
    worker.child.kill('SIGTERM');
    const cancelled = await worker.done;
    assert.equal(JSON.parse(cancelled.stdout).error.code, 'CANCELLED');
    const report = (call({ action: 'evaluation_status', evaluationId: cancellation }) as EvaluationResult).run!;
    assert.equal(report.status, 'cancelled');
    assert.equal(report.recoverable, true);
    assert.equal(report.trials[1].artifacts[0].partial, true);
  }
});

test('recovery retries a damaged trial and requires a new plan when frozen conditions drift', t => {
  const { call, spec, setMode, write, agent, change } = fixture(t);
  const id = (call(spec) as EvaluationResult).plan.evaluationId;
  setMode('crash');
  const stopped = (call({ action: 'evaluation_run', evaluationId: id, requestId: 'crash' }) as EvaluationResult).run!;
  assert.equal(stopped.status, 'interrupted');
  assert.equal(stopped.trials[1].artifacts[0].partial, true);
  writeFileSync(stopped.trials[0].artifacts[0].storedPath!, 'damaged');
  write('Makefile', '# Changed task input.\n');
  const resume = { action: 'evaluation_resume' as const, evaluationId: id, runId: stopped.runId, requestId: 'continue' };
  call(resume, 'CHANGE_CONFLICT');
  write('Makefile', '# Frozen test input.\n');
  const binary = readFileSync(agent, 'utf8');
  writeFileSync(agent, binary + '\n// Different executable content.');
  call(resume, 'CHANGE_CONFLICT');
  writeFileSync(agent, binary);
  setMode('complete');
  const again = (call(resume) as EvaluationResult).run!;
  assert.deepEqual(again.reusedTrialIds, []);
  assert.equal(again.trials[0].reason, 'ARTIFACT_FINGERPRINT_CHANGED');
  assert.equal(again.trials[2].previousTrialId, stopped.trials[0].trialId);
  assert.equal(again.trials[3].previousTrialId, stopped.trials[1].trialId);
  assert.equal(again.status, 'completed');
  call({ action: 'propose', changeId: change.changeId, activationVersion: change.activationVersion,
    content: '---\nname: release\ndescription: Prepare the release with options.\n---\n\nRun the installation check.\n' });
  call({ action: 'evaluation_rerun', evaluationId: id, requestId: 'revised' }, 'CHANGE_CONFLICT');
  const blocked = (call({ ...spec, agent: 'claude-code' }) as EvaluationResult).plan;
  assert.equal(blocked.status, 'blocked');
  call({ action: 'evaluation_run', evaluationId: blocked.evaluationId, requestId: 'unsupported' }, 'EVALUATION_UNAVAILABLE');
});

test('a timed-out trial keeps partial output and cannot support adoption', t => {
  const { call, spec, setMode, change } = fixture(t);
  setMode('wait');
  const { plan } = call({ ...spec, trialTimeoutMs: 1400, runTimeoutMs: 10000 }) as EvaluationResult;
  const run = (call({ action: 'evaluation_run', evaluationId: plan.evaluationId, requestId: 'timeout' }, undefined, 1) as EvaluationResult).run as EvaluationRun;
  assert.equal(run.status, 'failed');
  assert.equal(run.reason, 'EVALUATION_TIMEOUT');
  assert.equal(run.trials[1].status, 'timed_out');
  assert.equal(run.trials[1].artifacts[0].partial, true);
  assert.ok(run.trials[1].criteria.every(item => item.status === 'unconfirmed'));
  assert.equal(run.comparisons.length, 0);
  call({ action: 'change_apply', changeId: change.changeId, revision: change.revision, activationVersion: change.activationVersion,
    verification: { evaluationId: plan.evaluationId, runId: run.runId, trialId: run.trials[1].trialId, assessmentId:'a'.repeat(64) } }, 'CHANGE_UNVERIFIED');
});
