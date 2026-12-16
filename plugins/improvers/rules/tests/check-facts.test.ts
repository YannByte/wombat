import {collectFiles,commandFact} from '@wombat/workspace';
import {evaluate as judge} from '../src/domain/rules.js';
import {ruleIndex} from '../src/domain/rule.js';
import assert from 'node:assert/strict';
import { lstatSync, readdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';

import {commandSubject} from '../src/groups/commands.js';
import {ruleGroups} from '../src/groups/index.js';
const io={stat:lstatSync,canonical:realpathSync,entries:(dir:string)=>readdirSync(dir,{withFileTypes:true}),readRegular:(file:string)=>({text:readFileSync(file,'utf8'),mode:0o600})};
const rules=ruleIndex(Object.values(ruleGroups));
const evaluate=(scope:Parameters<typeof judge>[0],subject:Parameters<typeof judge>[1])=>judge(scope,subject,rules.get(subject.rule)!);

test('rules reuse one observed package inventory and evaluate deterministic facts', t => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-facts-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const packageFile = path.join(project, 'package.json');
  const source = path.join(project, 'reference.md');
  writeFileSync(source, 'npm run verify');
  writeFileSync(packageFile, '{"scripts":{"verify":"test"}}');
  const scope = { project, cwd: project, agent: 'codex' as const };
  const ref = { locator: 'setup/1', command: readFileSync(source, 'utf8'), offset: 0, knownCwd: true };
  const files = collectFiles(io,project);
  const observed = files.file(source);
  const workflow = commandSubject(observed,commandFact(files,scope,observed,ref,{generated:new Set(),hook:false}),'workflow.entry');
  assert.equal(evaluate(scope, workflow).status, 'passed');
  assert.deepEqual(evaluate(scope, workflow), evaluate(scope, workflow));
  writeFileSync(packageFile, '{"scripts":{}}');
  const hook = commandSubject(observed,commandFact(files,scope,observed,ref,{generated:new Set(),hook:true}),'hook.target');
  assert.equal(evaluate(scope, hook).status, 'passed');
  assert.equal(hook.evidence[1]?.fingerprint, workflow.evidence[1]?.fingerprint);

  const fresh = commandSubject(observed,commandFact(collectFiles(io,project),scope,observed,ref,{generated:new Set(),hook:false}),'workflow.entry');
  assert.equal(evaluate(scope, fresh).status, 'issue');
  rmSync(packageFile);
  const unknown = commandSubject(observed,commandFact(collectFiles(io,project),scope,observed,ref,{generated:new Set(),hook:false}),'workflow.entry');
  assert.equal(evaluate(scope, unknown).status, 'unconfirmed');
});

test('staticCheck rejects duplicate rules and only hands frozen facts to each rule',()=>{
  assert.throws(()=>ruleIndex([ruleGroups.hooks,ruleGroups.hooks]),/Duplicate static rule/);
  const scope={agent:'codex' as const,project:'/project',cwd:'/project'};
  const rule=rules.get('hook.target')!;
  const finding=judge(scope,{identity:'hook',rule:rule.id,state:'unknown',evidence:[],message:'Unknown target'},{
    ...rule,judge(facts){
      assert.ok(Object.isFrozen(facts));
      assert.ok(Object.isFrozen(facts.evidence));
      assert.deepEqual(Object.keys(facts).sort(),['evidence','state']);
      return rule.judge(facts);
    },
  });
  assert.equal(finding.status,'unconfirmed');
});

test('script repairs use only the unique observed alternative and its version',t=>{
  const project=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-script-')));
  t.after(()=>rmSync(project,{recursive:true,force:true}));
  const command='node check-report.js';
  const reference={locator:'task',command,offset:0,knownCwd:true};
  const source=path.join(project,'guide.md');
  const candidate=path.join(project,'check_report.js');
  writeFileSync(source,command);
  writeFileSync(candidate,'first');
  const scope={project,cwd:project,agent:'codex' as const};
  const files=collectFiles(io,project);
  const file=files.file(source);
  const captured=commandFact(files,scope,file,reference,{generated:new Set()});
  writeFileSync(path.join(project,'checkreport.js'),'second');
  const repair=commandSubject(file,captured,'workflow.entry').edit;
  assert.equal(repair?.replacement,'check_report.js');
  assert.equal(repair?.guards[0].source,candidate);
  const fresh=commandFact(collectFiles(io,project),scope,file,reference,{generated:new Set()});
  assert.equal(commandSubject(file,fresh,'workflow.entry').edit,undefined);
});

test('each rule consumes only its declared facts and classifies its own subjects',()=>{
  const permission=rules.get('permission.task')!;
  const activation=rules.get('hook.activation')!;
  assert.equal(permission.input,'permissions');
  assert.equal(activation.input,'activation');
  const findings=permission.inspect({task:{requiredOperation:'write',permissionLimit:'network'},observations:[
    {kind:'policy',operation:'write',decision:'deny',evidence:[]},
    {kind:'policy',operation:'network',decision:'deny',evidence:[]},
  ]});
  assert.deepEqual(findings.map(item=>[item.rule,item.state]),[
    ['permission.task','blocked'],['permission.task','present'],
  ]);
  const [hook]=activation.inspect([{kind:'hook',declared:true,name:'Stop',evidence:[]}]);
  assert.equal(hook.state,'unknown');
  assert.equal(hook.rule,'hook.activation');
});
