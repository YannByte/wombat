import {callPlugin} from '@wombat/runtime';
import assert from 'node:assert/strict';
import test from 'node:test';
import {mount, runRequest} from '@wombat/runtime';
import {workspacePlugin} from '@wombat/workspace';
import {inspectionReaderPlugin} from '@wombat/inspection';
import {evaluationEvidencePlugin,evaluationLookupPlugin,evaluationPlugin, type Evaluator} from '@wombat/evaluation';
import {improvementEvidencePlugin,improvementPlugin, improvementServicePlugin, type Strategy} from '@wombat/improvement';
import {workspaceAgents, sessionsFor, readSessionsFor} from '@wombat/agents';
import {executorPlugin} from '@wombat/executors';
import {deterministicPlugin,contentPlugin,blindPlugin} from '@wombat/evaluators';
import {parallelComposePlugin} from '@wombat/strategies';
import {proposerPlugin} from '@wombat/proposers';

const denied=():never=>assert.fail('Unexpected access to storage, an approval or a native process');
const memory=Object.assign(denied,{
  files:{canonical:denied,stat:denied,entries:denied,probe:denied,trialFile:denied,trialSandbox:denied,skillSandbox:denied,publishTrial:denied,clearTrial:denied,saveSkillReport:denied,userHome:denied,saveReport:denied,
    names:denied,createDirectory:denied,removeFile:denied,removeDirectory:denied,open:denied,locate:denied,lock:denied,
    readRegular:denied,readRegularBytes:denied,atomicWrite:denied,writeNewFile:denied,syncDirectory:denied,
    workspaceRecordId:denied,assertDataOutside:denied,projectRoot:denied,publishImmutable:denied,
    keepSnapshot:denied,privateDirectory:denied},
  leases:{live:denied,acquire:denied,release:denied},
});
type Context=Parameters<typeof mount>[0];
const store=(owner:string)=>({name:'test.'+owner,revision:1,apply(ctx:Context){ctx.provide(owner+'Storage',memory);}});
const handoff={name:'test.handoff',revision:1,apply(ctx:Context){ctx.provide('handoffFiles',{handoff:denied});}};
const assets=[store('workspace'),workspacePlugin(denied,[])];
const trials=[callPlugin,executorPlugin,contentPlugin,blindPlugin,store('evaluation'),evaluationPlugin(denied,()=>denied,{agent:true,execute:true,judge:true,grade:true,blind:true})];
const loop=[handoff,store('improvement'),proposerPlugin(false,true),improvementServicePlugin,improvementPlugin(denied,false,denied)];

test('Workspace and Evaluation resolve without Improvement or a model session',async()=>{
  for (const agent of ['dsh','claude-code'] as const) {
    await runRequest(undefined,async ctx=>{
      const workspaceId=await mount(ctx,assets);
      await mount(ctx,workspaceAgents(['codex','dsh','claude-code']));
      const w=ctx.workspaceAgent;
      assert.ok(w.static.directories('codex').length);
      assert.equal(w.static.supportsOverlay('dsh'),false);
      assert.equal(w.static.supportsOverlay('claude-code'),false);
      assert.equal(ctx.get('agentSessions'),undefined);
      await mount(ctx,[...trials,sessionsFor(agent),readSessionsFor(agent,'review'),deterministicPlugin],workspaceId);
      const ports=ctx.evaluation.client;
      assert.ok(!('ports' in ports) && !('service' in ctx.evaluation));
      assert.ok(!('readEvaluation' in ports));
      assert.equal(typeof ports.childSessions,'function');
      assert.deepEqual(Object.keys(ctx.evaluation.evidence).sort(),['lessonTrials','trialEvidence']);
      assert.ok(!('role' in ports) && !('probe' in ports));
      assert.equal(ctx.agentSessions.session(agent),undefined);
      assert.equal(ctx.agentSessions.discovery(agent),undefined);
      assert.equal(typeof w.source?.(agent)?.resolve,'function');
      assert.ok(!('agent' in ports) && !('evaluator' in ports) && !('execute' in ports));
      assert.equal(ctx.get('improvement'),undefined);
    });
  }
});

test('only the selected Evaluator and Strategy change their consumers’ fingerprints',async()=>{
  let calls=0;
  const replacement:Evaluator={grade:denied,blindReview:denied,judge(){calls++;return [];}};
  const fake={name:'test.judge',revision:1,apply(ctx:Context){ctx.provide('judge',replacement.judge);}};
  const sequential:Strategy={batch:({available})=>available.slice(0,1),next:()=>({kind:'stop',reason:'test'})};
  const alternative={name:'test.sequential',revision:1,apply(ctx:Context){ctx.provide('strategy',sequential);}};
  const bind=(judge:typeof deterministicPlugin|typeof fake,strategy:typeof parallelComposePlugin|typeof alternative)=>
    runRequest(undefined,async ctx=>{
      const workspace=await mount(ctx,assets);
      const evaluation=await mount(ctx,[...workspaceAgents(['dsh']),sessionsFor('dsh'),readSessionsFor('dsh','review'),...trials,judge],workspace);
      const improvement=await mount(ctx,[...loop,strategy],evaluation);
      if (judge===fake) ctx.judge([],{status:'completed',traceComplete:true,commands:[]},[]);
      return {workspace,evaluation,improvement};
    });
  const base=await bind(deterministicPlugin,parallelComposePlugin);
  const swapped=await bind(fake,parallelComposePlugin);
  assert.equal(calls,1);
  assert.equal(base.workspace,swapped.workspace);
  assert.notEqual(base.evaluation,swapped.evaluation);
  assert.notEqual(base.improvement,swapped.improvement);
  const changed=await bind(deterministicPlugin,alternative);
  assert.equal(base.workspace,changed.workspace);
  assert.equal(base.evaluation,changed.evaluation);
  assert.notEqual(base.improvement,changed.improvement);
  await assert.rejects(runRequest(undefined,ctx=>mount(ctx,[...assets,...workspaceAgents(['dsh']),sessionsFor('dsh'),readSessionsFor('dsh','review'),...trials])),/judge/);
});

test('committed evidence is readable without agents, rule groups, models or execution',async()=>{
  await runRequest(undefined,async ctx=>{
    await mount(ctx,[store('inspection'),inspectionReaderPlugin]);
    assert.equal(typeof ctx.inspectionReader.findings,'function');
    assert.equal(ctx.get('workspace'),undefined);
    await mount(ctx,[...assets,store('evaluation'),evaluationLookupPlugin,evaluationEvidencePlugin,
      store('improvement'),improvementEvidencePlugin]);
    assert.equal(typeof ctx.improvementEvidence.state,'function');
    for (const name of ['inspection','workspaceAgent','agentSessions','sessionChecks','reviewAgent','readAgent','structuredCall','executor','strategy','proposer'])
      assert.equal(ctx.get(name),undefined);
  });
});
