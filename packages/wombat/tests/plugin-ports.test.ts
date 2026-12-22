import {harness2Plugin,harness2Binding} from '@wombat/improver-harness2';
import {sessionsFor,readSessionsFor} from '../src/composition/agents.js';
import {callPlugin} from '@wombat/runtime';
import assert from 'node:assert/strict';
import test from 'node:test';
import {mount, runRequest} from '@wombat/runtime';
import {workspacePlugin} from '@wombat/workspace';
import {diagnosisReaderPlugin} from '@wombat/diagnosis';
import {evaluationEvidencePlugin,evaluationLookupPlugin,evaluationPlugin,evaluationNeeds, type DeterministicScorer} from '@wombat/evaluation';
import {type Improver,improvementEvidencePlugin,improvementPlugin, improvementServicePlugin} from '@wombat/improvement';
import {providers, workspaceAgents} from '../src/composition/agents.js';
import {localEnvironmentPlugin} from '@wombat/environment-local';
import {standardPlugin} from '@wombat/evaluator-standard';
import {trialPlugin,skillProbePlugin} from '@wombat/evaluation';
import {deterministicPlugin,contentPlugin,blindPlugin} from '@wombat/scorer-standard';

const denied=():never=>assert.fail('Unexpected access to storage, an approval or a native process');
const memory=Object.assign(denied,{
  files:{canonical:denied,stat:denied,entries:denied,probe:denied,trialFile:denied,trialSandbox:denied,skillSandbox:denied,publishTrial:denied,clearTrial:denied,saveSkillReport:denied,userHome:denied,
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
const trials=[callPlugin,standardPlugin,localEnvironmentPlugin(true),trialPlugin,contentPlugin,blindPlugin,store('evaluation'),evaluationPlugin(denied,()=>denied,evaluationNeeds({task:true,skill:false,content:true,blind:true}),{methodSha256:"m",scoring:()=>"d"})];
const loop=[handoff,store('improvement'),improvementServicePlugin,improvementPlugin(denied,false,true,denied)];

test('planning and Skill discovery never receive the writable trial service',async()=>{
  for (const skill of [false,true]) await runRequest(undefined,async ctx=>{
    await mount(ctx,[...workspaceAgents(['codex']),sessionsFor('codex',{},{task:false,skill}),...skill?[skillProbePlugin]:[]]);
    assert.ok(ctx.sessionChecks.canProbeSkill('codex'));
    assert.equal(ctx.get('agentSessions'),undefined);
    assert.equal(ctx.get('runTrial'),undefined);
    assert.equal(!!ctx.get('openSkill'),skill);
    assert.equal(!!ctx.get('skillSessions'),skill);
  });
});

test('trial dispatch fails closed without Agent sessions',async()=>{
  await assert.rejects(runRequest(undefined,ctx=>mount(ctx,[
    ...workspaceAgents(['codex']),localEnvironmentPlugin(true),trialPlugin,
  ])),/agentSessions/);
});

test('only trial execution receives environment preparation',async()=>{
  await runRequest(undefined,async ctx=>{
    await mount(ctx,[localEnvironmentPlugin(false)]);
    assert.equal(typeof ctx.environmentCheck.bind,'function');
    assert.equal(ctx.get('environment'),undefined);
  });
  await assert.rejects(runRequest(undefined,async ctx=>{
    await mount(ctx,[...workspaceAgents(['dsh']),sessionsFor('dsh'),trialPlugin]);
  }),/environment/);
});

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
      assert.equal(typeof ports.childUsage,'function');
      assert.deepEqual(Object.keys(ctx.evaluation.evidence).sort(),['lessonTrials','trialEvidence']);
      assert.ok(!('role' in ports) && !('probe' in ports));
      if (agent==='claude-code') assert.equal(ctx.agentSessions.session(agent),undefined);
      else assert.equal(typeof ctx.agentSessions.session(agent)?.open,'function');
      assert.equal(ctx.agentSessions.discovery(agent),undefined);
      assert.equal(ctx.reviewAgent(agent),undefined);
      assert.equal(typeof w.source?.(agent)?.resolve,'function');
      assert.ok(!('agent' in ports) && !('evaluator' in ports) && !('execute' in ports));
      assert.equal(ctx.get('improvement'),undefined);
    });
  }
});

test('removing an Agent or model reviewer preserves remaining capabilities and never silently substitutes',async()=>{
  const reduced={codex:providers.codex,'claude-code':providers['claude-code']};
  assert.throws(()=>workspaceAgents(['dsh'],reduced),{code:'CAPABILITY_UNAVAILABLE'});
  await runRequest(undefined,async ctx=>{
    const workspaceId=await mount(ctx,assets);
    await mount(ctx,workspaceAgents(['codex','claude-code'],reduced));
    assert.ok(ctx.workspaceAgent.static.directories('codex').length);
    assert.ok(ctx.workspaceAgent.static.directories('claude-code').length);
    assert.throws(()=>ctx.workspaceAgent.static.directories('dsh'),{code:'CAPABILITY_UNAVAILABLE'});
    // Deterministic checks work without content or blind review plugins.
    await mount(ctx,[deterministicPlugin],workspaceId);
    const results=ctx.judge(
      [{id:'a',purpose:'improve',kind:'artifact',path:'out.txt'}],
      {status:'completed',traceComplete:true,commands:[]},
      [{path:'out.txt',status:'new',partial:false,sha256:'abc'}],
    );
    assert.equal(results[0]?.status,'pass');
  });
});

test('DSH execution binds independently from Codex improvement and Codex review',async()=>{
  await runRequest(undefined,async ctx=>{
    await mount(ctx,[providers.dsh,providers.codex]);
    await mount(ctx,[
      sessionsFor('dsh',{models:['deepseek-official/deepseek-flash']}),
      readSessionsFor('codex','proposal',{models:['gpt-6.3-astra'],effort:'high',speed:'fast'}),
      readSessionsFor('codex','review',{models:['gpt-6.3-astra'],effort:'high',speed:'fast'}),
    ]);
    assert.ok(ctx.agentSessions.session('dsh'));
    assert.equal(ctx.agentSessions.session('codex'),undefined);
    assert.ok(ctx.readAgent('codex'));
    assert.equal(ctx.readAgent('dsh'),undefined);
    assert.ok(ctx.reviewAgent('codex'));
    assert.equal(ctx.reviewAgent('dsh'),undefined);
  });
});

test('Antigravity mounts static, trace, execution and read-only review capabilities independently',async()=>{
  await runRequest(undefined,async ctx=>{
    const workspaceId=await mount(ctx,assets);
    await mount(ctx,workspaceAgents(['antigravity']));
    assert.ok(ctx.workspaceAgent.static.directories('antigravity').includes('.agents/skills'));
    assert.equal(ctx.workspaceAgent.static.supportsOverlay('antigravity'),false);
    assert.equal(typeof ctx.workspaceAgent.source?.('antigravity')?.resolve,'function');
    await mount(ctx,[
      ...trials,
      sessionsFor('antigravity',{models:['gemini-4-neon']}),
      readSessionsFor('antigravity','review',{models:['gemini-4-neon']}),
      deterministicPlugin,
    ],workspaceId);
    assert.equal(typeof ctx.agentSessions.session('antigravity')?.open,'function');
    assert.ok(ctx.reviewAgent('antigravity'));
    assert.equal(ctx.agentSessions.discovery('antigravity'),undefined);
  });
});

test('only the selected Scorer and Strategy change their consumers’ fingerprints',async()=>{
  let calls=0;
  const replacement:DeterministicScorer={judge(){calls++;return [];}};
  const fake={name:'test.judge',revision:1,apply(ctx:Context){ctx.provide('judge',replacement.judge);}};
  const parallelComposePlugin=harness2Plugin(true);
  const alternative=harness2Plugin(false);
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

test('a method mounts without model roles or delivery selection and cannot resume under another binding',async()=>{
  assert.throws(()=>harness2Binding({method:'simplify',budget:{goal:'Simplify',preserve:'Keep behavior',
    maxSessions:4,timeoutMs:30000,options:{trim:'space'}}}),{code:'CAPABILITY_UNAVAILABLE'});
  const simplify:Improver={
    id:'simplify',revision:'1',
    plan:()=>({roles:[],deliveryRoles:[],probeOnly:false,blind:false,verification:'behavioral',
      estimate:{sessions:2},capabilities:['revision.register','evidence.read','evaluation.execute']}),
    async improve(context) {
      const {evaluation,revisions}=context;
      assert.ok(evaluation);
      await revisions.register({role:'simplify',reserve:0,prepare(view) {
        const content=view.current?.trim();
        if (!content || content===view.current) return [];
        return [{decision:{kind:'edit',action:'trim',parents:[],reason:'Remove surrounding whitespace',
          edit:{content,evidence:view.task.id}}}];
      }});
      const attempt=(await evaluation.probe())?.verified[0];
      return {candidates:attempt?[attempt]:[],reason:'Trimmed',gaps:[],
        decision:attempt?{kind:'verify',attempt}:{kind:'no_change'}};
    },
  };
  await runRequest(undefined,async ctx=>{
    const workspace=await mount(ctx,assets);
    const evaluation=await mount(ctx,[...workspaceAgents(['dsh']),sessionsFor('dsh'),readSessionsFor('dsh','review'),
      ...trials,deterministicPlugin],workspace);
    const method={name:'test.simplify',revision:1,apply(ctx:Context){ctx.provide('improver',simplify);}};
    await mount(ctx,[store('improvement'),improvementServicePlugin,method,improvementPlugin(denied,false,false,denied)],evaluation);
    assert.equal(ctx.improver.id,'simplify');
    assert.equal(typeof ctx.improvement.invoke,'function');
    assert.equal(ctx.get('handoffFiles'),undefined);
    assert.equal(ctx.improver.instructions,undefined);
  });
});

test('committed evidence is readable without agents, rule groups, models or execution',async()=>{
  await runRequest(undefined,async ctx=>{
    await mount(ctx,[store('diagnosis'),diagnosisReaderPlugin]);
    assert.equal(typeof ctx.diagnosisReader.read,'function');
    assert.equal(ctx.get('workspace'),undefined);
    await mount(ctx,[...assets,store('evaluation'),evaluationLookupPlugin,evaluationEvidencePlugin,
      store('improvement'),improvementEvidencePlugin]);
    assert.equal(typeof ctx.improvementEvidence.state,'function');
    for (const name of ['diagnosis','workspaceAgent','agentSessions','sessionChecks','reviewAgent','readAgent','structuredCall','runTrial','evaluator','improver'])
      assert.equal(ctx.get(name),undefined);
  });
});

test('a required content or blind component must exist before dispatch',async()=>{
  for (const missing of [contentPlugin,blindPlugin]) {
    await assert.rejects(runRequest(undefined,ctx=>mount(ctx,[...assets,...workspaceAgents(['dsh']),
      sessionsFor('dsh'),readSessionsFor('dsh','review'),deterministicPlugin,...trials.filter(p=>p!==missing)])),
      missing===contentPlugin?/grade/:/blindReview|reviewPool/);
  }
});

test('the host binds each read role to its consumer without exposing a writer',()=>{
  for(const [role,consumer] of [['diagnoser','diagnosis'],['proposal','improvement'],
      ['reflection','improvement'],['review','evaluation'],['draft','evaluation']] as const) {
    const component=readSessionsFor('codex',role);
    assert.deepEqual(component.bindings,[{consumer,port:role==='review'?'reviewAgent':'readAgent',role,provider:'agent.codex'}]);
  }
});
