import {nativeArgs,type OperationInput} from '../commands.js';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { spawn,spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import type { ChangeResult, SkillEvaluation } from '@wombat/host/contracts';
import { validateHarnessResult as validate } from '@wombat/host/contracts';

const target = '.agents/skills/monthly-report/SKILL.md';
const original = '---\nname: monthly-report\ndescription: Summarize last month.\n---\n\nUse [sources](references/source.md).\n';
const improved = original.replace('Summarize last month.', 'Prepare a monthly report with a source appendix.');

function fixture(t: TestContext) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-skill-eval-test-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const project = path.join(directory, 'workspace');
  const agent = path.join(directory, 'agent.cjs');
  mkdirSync(project);
  const write = (name: string, contents: string) => {
    const file = path.join(project, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents);
  };
  writeFileSync(agent, [
    'const fs = require("node:fs");',
    'const path = require("node:path");',
    'const readline = require("node:readline");',
    'if (process.argv[2] === "--version") { console.log("codex-cli 0.177.0"); process.exit(0); }',
    'const cwd = process.cwd();',
    'const target = path.join(cwd, ".agents/skills/monthly-report/SKILL.md");',
    'const instructions = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;',
    'const config = fs.readFileSync(path.join(process.env.CODEX_HOME, "config.toml"), "utf8");',
    'if (!config.includes("enabled = false") || !config.includes("wombat_skill_read") || process.env.HOME !== process.env.CODEX_HOME) process.exit(1);',
    'if (!config.includes("shell_environment_policy.inherit = " + JSON.stringify("none")) || !config.includes("set = { PATH = ")) process.exit(1);',
    'const emit = (message) => process.stdout.write(JSON.stringify(message) + "\\n");',
    'const events = (method, params) => emit({ jsonrpc: "2.0", method, params });',
    'const input = readline.createInterface({ input: process.stdin });',
    'input.on("line", line => {',
    '  const { id, method, params } = JSON.parse(line);',
    '  const reply = (result) => emit({ jsonrpc: "2.0", id, result });',
    '  if (method === "initialize") reply({});',
    '  else if (method === "skills/list") {',
    '    reply({ data: [{ cwd, errors: [], skills: instructions ? [{ name: "monthly-report", path: target, enabled: true }] : [] }] });',
    '  } else if (method === "thread/start") {',
    '    reply({ thread: { id: "thread", ephemeral: true }, cwd, model: params.model, instructionSources: [],',
    '      approvalPolicy: "never", sandbox: { type: "readOnly", networkAccess: false }, activePermissionProfile: { id: "wombat_skill_read" } });',
    '  } else if (method === "turn/start") {',
    '    const hasSource = fs.existsSync(path.join(path.dirname(target), "references", "source.md"));',
    '    if (!hasSource) process.exit(1);',
    '    const text = params.input[0].text;',
    '    fs.appendFileSync(path.join(__dirname,"probes"),text+"\\n");',
    '    if (text==="Wait for interruption" && fs.existsSync(path.join(__dirname,"pause"))) return;',
    '    const improved = instructions?.includes("source appendix");',
    '    const explicit = params.input[1]?.type === "skill" && params.input[1].path === target;',
    '    const shouldRead = instructions && (explicit || (text.includes("Monthly task") && improved) || text.includes("Near miss with false trigger"));',
    '    reply({ turn: { id: "turn" } });',
    '    const scoped = { threadId: "thread", turnId: "turn" };',
    '    events("thread/tokenUsage/updated",{...scoped,tokenUsage:{total:{totalTokens:11}}});',
    '    if (text==="Timed probe" && fs.existsSync(path.join(__dirname,"pause"))) return;',
    '    if (shouldRead) {',
    '      const item = { id: "read", type: "commandExecution", status: "completed", exitCode: 0, aggregatedOutput: instructions, commandActions: [{ type: "read", path: target }] };',
    '      events("item/started", { ...scoped, item }); events("item/completed", { ...scoped, item });',
    '    }',
    '    if (text.includes("Unobservable")) events("item/completed", { ...scoped, item: { id: "opaque", type: "commandExecution" } });',
    '    events("item/completed", { ...scoped, item: { id: "answer", type: "agentMessage", text: "The Skill was used." } });',
    '    events("turn/completed", { threadId: "thread", turn: { id: "turn", status: "completed" } });',
    '  }',
    '});',
  ].join('\n'));
  const call = (params: OperationInput, status = 0): unknown => {
    const child = spawnSync(process.execPath, [path.resolve('dist/wombat.js'), ...nativeArgs(params,directory)], {
      cwd: project, env: { ...process.env, WOMBAT_DATA_HOME: path.join(directory, 'data'), WOMBAT_CODEX_BIN: agent },
       timeout: 35000, encoding: 'utf8',
    });
    assert.ifError(child.error);
    assert.equal(child.status, status, child.stderr + child.stdout);
    const result: unknown = JSON.parse(child.stdout);
    if (status === 0) assert.ok(validate(result), JSON.stringify(validate.errors));
    return result;
  };
  return { project, write, call, directory, agent };
}

test('Native Skill probes require independent authorization and use the shared read-only Agent CLI',async t=>{
  const {project,write,call,directory,agent}=fixture(t);
  const bin=path.join(directory,'native.mjs');
  await (await import('../../scripts/build-codex-plugin.ts')).buildNativeProgram(bin);
  const source='.agents/skills/monthly-report/references/source.md';
  write(source,'Synthetic source only.');
  const {changeId,revision}=call({action:'propose',project,path:target,expectedSha256:null,
    content:improved,goal:'Verify Skill activation.'}) as ChangeResult;
  const probe=(extra:object,exit:number)=>{
    const child=spawnSync(process.execPath,[bin,'skill','evaluate','--stdin'],{cwd:project,encoding:'utf8',timeout:30000,
      env:{...process.env,WOMBAT_DATA_HOME:path.join(directory,'data'),WOMBAT_CODEX_BIN:agent},
      input:JSON.stringify({changeId,revision,agent:'codex',model:'test-model',files:[source],authorize:'skill.evaluate',
        cases:[{id:'hit',kind:'positive',prompt:'Monthly task with a source appendix.'}],...extra})});
    assert.equal(child.status,exit,child.stdout+child.stderr);
    return JSON.parse(child.stdout);
  };
  assert.equal(probe({},1).error.code,'AUTHORIZATION_REQUIRED');
  assert(!existsSync(path.join(directory,'probes')));
  const result=probe({authorizeAgentCli:'agent-cli',authorizeTransfer:'experiment.materials'},0);
  assert.equal(result.data.candidate.native,'present');
  assert.equal(result.data.agentVersion,'0.177.0');
});

test('a timed-out Skill probe keeps its cursor and counts both attempts',t=>{
  const {project,write,call,directory}=fixture(t);
  const source='.agents/skills/monthly-report/references/source.md';
  write(source,'Synthetic source only.');
  write(target,improved);
  call({action:'case_save',project,target,title:'Timeout',caseType:'skill_trigger',files:[source],
    probes:[{kind:'positive',prompt:'Monthly task',id:'first',split:'development'},
      {kind:'negative',prompt:'Timed probe',id:'second',split:'holdout'}]});
  const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',mode:'regression',model:'test-model',
    trialTimeoutMs:1800,maxSessions:3}) as import('@wombat/host/contracts').SuiteResult;
  const flag=path.join(directory,'pause');
  writeFileSync(flag,'');
  const paused=call({action:'suite_run',project,suiteRunId,requestId:'one'},1) as import('@wombat/host/contracts').SuiteResult;
  assert.equal(paused.status,'interrupted');
  assert.equal(paused.usage?.execution.total,22);
  rmSync(flag);
  const done=call({action:'suite_resume',project,suiteRunId,requestId:'two'}) as import('@wombat/host/contracts').SuiteResult;
  assert.equal(done.status,'completed');
  assert.equal(done.sessions,3);
  assert.equal(done.usage?.execution.total,33);
  assert.deepEqual(readFileSync(path.join(directory,'probes'),'utf8').trim().split('\n'),['Monthly task','Timed probe','Timed probe']);
});

test('a paused Skill suite resumes at the first unfinished probe within its original session limit',async t=>{
  const {project,write,call,directory,agent}=fixture(t);
  const source='.agents/skills/monthly-report/references/source.md';
  write(source,'Synthetic source only.');
  write(target,improved);
  call({action:'case_save',project,target,title:'Resume activation',caseType:'skill_trigger',files:[source],
    probes:[{kind:'positive',prompt:'Monthly task',id:'first',split:'development'},
      {kind:'negative',prompt:'Wait for interruption',id:'second',split:'holdout'}]});
  const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',mode:'regression',model:'test-model',
    maxSessions:3}) as import('@wombat/host/contracts').SuiteResult;
  const key={project,suiteRunId};
  const cli=[path.resolve('dist/wombat.js')];
  const home=path.join(directory,'data');
  const options={cwd:project,env:{...process.env,WOMBAT_DATA_HOME:home,WOMBAT_CODEX_BIN:agent},timeout:20000};
  cli.push(...nativeArgs({action:'suite_run',...key,requestId:'start'},directory));
  const flag=path.join(directory,'pause'),log=path.join(directory,'probes');
  writeFileSync(flag,'');
  const worker=spawn(process.execPath,cli,options);
  const done=new Promise(resolve=>worker.once('close',resolve));
  t.after(()=>{if (worker.exitCode===null && !worker.killed) worker.kill();});
  worker.stdout.resume();
  worker.stdin.end();
  const deadline=Date.now()+12000;
  while (!existsSync(log)||!readFileSync(log,'utf8').includes('Wait for interruption')) {
    assert.ok(Date.now()<deadline,'Timed out waiting for the second probe');
    await pause(25);
  }
  const active=call({action:'suite_status',...key}) as import('@wombat/host/contracts').SuiteResult;
  call({action:'suite_cancel',...key,segmentId:active.segmentId!});
  assert.equal(await done,0);
  rmSync(flag);
  const interrupted=call({action:'suite_status',...key}) as import('@wombat/host/contracts').SuiteResult;
  assert.equal(interrupted.status,'interrupted');
  assert.equal(interrupted.sessions,2);
  const resume={action:'suite_resume' as const,...key,requestId:'continue'};
  const result=call(resume) as import('@wombat/host/contracts').SuiteResult;
  assert.equal(result.rows[0].status,'completed',JSON.stringify(result));
  assert.equal(result.sessions,3);
  assert.deepEqual(call(resume),result);
  assert.deepEqual(readFileSync(log,'utf8').trim().split('\n'),['Monthly task','Wait for interruption','Wait for interruption']);
});

test('Skill-only Suite reports holdout triggers, actual agent and zero grading calls',t=>{
  const {project,write,call,directory,agent}=fixture(t);
  const source='.agents/skills/monthly-report/references/source.md';
  write(source,'Synthetic source only.');
  write(target,improved);
  const prompt='Monthly task private text';
  call({action:'case_save',project,target,title:'Activation',caseType:'skill_trigger',files:[source],
    probes:[{kind:'positive',prompt,id:'monthly',split:'holdout'}]});
  const {suiteRunId}=call({action:'suite_plan',project,agent:'codex',mode:'regression',model:'test-model'}) as import('@wombat/host/contracts').SuiteResult;
  const suite=call({action:'suite_run',project,suiteRunId,requestId:'activate'}) as import('@wombat/host/contracts').SuiteResult;
  assert.equal(suite.rows[0].status,'completed',JSON.stringify(suite));
  assert.equal(suite.usage?.overhead.total,0);
  assert.equal(suite.agent,'codex');
  assert.equal(suite.rows[0].stats?.find(item=>item.split==='holdout'&&item.side==='baseline')?.hits,1);
  assert.ok(!JSON.stringify(suite.rows).includes(prompt));
  for(const lang of ['zh','en']){
    const snapshot=spawnSync(process.execPath,[path.resolve('dist/wombat.js'),'report',suiteRunId,'--html','--json','--lang',lang],
      {cwd:project,env:{...process.env,WOMBAT_DATA_HOME:path.join(directory,'data'),WOMBAT_CODEX_BIN:agent},timeout:25000,encoding:'utf8'});
    assert.equal(snapshot.status,0,snapshot.stdout+snapshot.stderr);
    const html=readFileSync(JSON.parse(snapshot.stdout).data.snapshot,'utf8');
    assert.match(html,/正例命中 1\/1|Positive hits 1\/1|Hits 1\/1/);
    assert.match(html,/产物质量未评测|quality unassessed/);
    assert.match(html,/Token · 0/);
    assert(!html.includes(prompt)&&!html.includes(project));
    assert.doesNotMatch(html,/No comparable pairs|没有可比较的成对结果/);
  }
  const change=call({action:'propose',project,path:target,expectedSha256:createHash('sha256').update(improved).digest('hex'),
    content:improved.replace('Prepare a monthly report with a','Monthly'),goal:'Shorten description'}) as ChangeResult;
  const pruning=call({action:'suite_plan',project,agent:'codex',mode:'harness_pruning',model:'test-model',
    changeId:change.changeId,revision:change.revision}) as import('@wombat/host/contracts').SuiteResult;
  const key={project,suiteRunId:pruning.suiteRunId};
  const completed=call({action:'suite_run',...key,requestId:'compare'});
  write(source,'Revised source');
  assert.deepEqual(call({action:'suite_status',...key}),completed);
});

test('new Skill uses its native layout and tests natural hits, false triggers, and explicit loading separately', t => {
  const { project, write, call } = fixture(t);
  const source = '.agents/skills/monthly-report/references/source.md';
  write(source, 'Synthetic source only.');
  const change = call({ action: 'propose', project, path: target, expectedSha256: null,
    content: improved, goal: 'Evaluate the monthly report Skill.' }) as ChangeResult;
  const report = call({ action: 'skill_evaluate', changeId: change.changeId, revision: change.revision,
    agent: 'codex', model: 'test-model', files: [source], cases: [
      { id: 'hit', kind: 'positive', prompt: 'Monthly task with a source appendix.' },
      { id: 'safe', kind: 'negative', prompt: 'Edit just this paragraph.' },
      { id: 'wrong', kind: 'negative', prompt: 'Near miss with false trigger.' },
      { id: 'unknown', kind: 'negative', prompt: 'Unobservable command.' },
      { id: 'force', kind: 'explicit', prompt: 'Apply the selected Skill.' },
    ] }) as SkillEvaluation;
  assert.equal(report.agentVersion, '0.177.0');
  assert.equal(report.baseline.static, 'absent');
  assert.equal(report.baseline.native, 'absent');
  assert.equal(report.candidate.static, 'present');
  assert.equal(report.candidate.native, 'present');
  assert.deepEqual(report.cases.map(item => [item.baseline.outcome, item.candidate.outcome]), [
    ['missed_trigger', 'correct_trigger'], ['correct_non_trigger', 'correct_non_trigger'],
    ['correct_non_trigger', 'false_trigger'], ['unconfirmed', 'unconfirmed'], ['unconfirmed', 'explicit_load'],
  ]);
  assert.equal(report.cases[0].candidate.itemId, 'read');
  assert.equal(report.cases[1].candidate.evidence, 'complete_observation');
  assert.ok(!existsSync(path.join(project, target)));
  const reportText = readFileSync(report.reportPath, 'utf8');
  assert.ok(!reportText.includes('Monthly task with a source appendix.'));
});

test('description evaluation uses the existing Skill baseline and rejects other edits', t => {
  const { project, write, call } = fixture(t);
  const file = '.agents/skills/monthly-report/references/source.md';
  write(file, 'A synthetic source.');
  write(target, original);
  const expectedSha256 = createHash('sha256').update(original).digest('hex');
  const change = call({ action: 'propose', project, path: target, expectedSha256, content: improved, goal: 'Refine Skill routing.' }) as ChangeResult;
  const run = { action: 'skill_evaluate' as const, changeId: change.changeId, revision: change.revision,
    agent: 'codex' as const, descriptionOnly: true, files: [file], model: 'test-model',
    cases: [{ id: 'held-out', kind: 'positive' as const, split: 'holdout' as const, prompt: 'Monthly task for June.' }] };
  const report = call(run) as SkillEvaluation;
  assert.equal(report.baseline.native, 'present');
  assert.equal(report.candidate.native, 'present');
  assert.equal(report.cases[0].split, 'holdout');
  assert.equal(report.cases[0].baseline.outcome, 'missed_trigger');
  assert.equal(report.cases[0].candidate.outcome, 'correct_trigger');
  assert.equal(readFileSync(path.join(project, target), 'utf8'), original);
  const bodyEdit = call({ action: 'propose', changeId: change.changeId, activationVersion: change.activationVersion,
    content: improved + '\nAn extra behavior change.\n' }) as ChangeResult;
  assert.equal((call({ ...run, revision: bodyEdit.revision }, 1) as { error: { code: string } }).error.code, 'INVALID_ARGUMENT');
});

test('Claude Code and DSH report native-layout static findings without claiming runtime evidence', t => {
  const { project, call } = fixture(t);
  const contents = improved.replace('Use [sources](references/source.md).', 'Include a source appendix.');
  for (const [agent, root] of [['claude-code', '.claude/skills'], ['dsh', '.dsh/skills']] as const) {
    const file = root + '/monthly-report/SKILL.md';
    const change = call({ action: 'propose', project, path: file, expectedSha256: null, content: contents,
      goal: 'Verify static agent discovery.' }) as ChangeResult;
    const report = call({ action: 'skill_evaluate', changeId: change.changeId, revision: change.revision, agent }) as SkillEvaluation;
    assert.equal(report.baseline.static, 'absent');
    assert.equal(report.candidate.static, 'present');
    assert.equal(report.candidate.native, 'unconfirmed');
    assert.equal(report.staticOnly, true);
    assert.ok(!existsSync(path.join(project, file)));
  }
});
