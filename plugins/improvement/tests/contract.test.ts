import test from 'node:test';
import assert from 'node:assert/strict';
import {validate as validateCommand} from '../src/generated/validate-command.js';
import {trialRequest} from '../src/services/plan-exploration.js';
import {planMethod,runImprover,validateOutcome} from '../src/engine.js';
import type {ImprovementContext,ImprovementRequest,Improver,Attempt,ImprovementOutcome} from '../src/improver.js';

const request:ImprovementRequest={
  workspace:'/work',target:'AGENTS.md',scope:{editable:['AGENTS.md']},feedback:[],lessons:[],
  goal:{description:'Cite evidence',preserve:'Keep figures'},budget:{maxSessions:8,timeoutMs:10000},verification:'behavioral',
};
const noop:ImprovementOutcome={decision:{kind:'no_change'},reason:'No evidence',candidates:[],gaps:[]};
const method:Improver={
  id:'trim',revision:'1',improve:()=>noop,
  plan:()=>({capabilities:['evidence.read','revision.register','evaluation.execute'],estimate:{sessions:2},
    verification:'behavioral',roles:[],deliveryRoles:[],probeOnly:false,blind:false}),
};
const binding={...planMethod(method,request),method:method.id,methodRevision:method.revision};
const trial={evaluationId:'evaluation',runId:'run',trialId:'trial'};
const attempt:Attempt={attemptId:'a',revision:{changeId:'change',revision:'1'},role:'compose',reason:'Edited',evidence:trial};
const verify:ImprovementOutcome={...noop,candidates:['a'],decision:{kind:'verify',attempt:'a'}};
const invalid={code:'CHANGE_UNVERIFIED'};

test('feedback uses frozen Case inputs and exact task and assessment references',()=>{
  const assessment={...trial,assessmentId:'assessment'};
  const fixture={caseId:'monthly',revision:'r',inputs:[{path:'ledger',sha256:'f',executable:false}],
    provenance:{taskId:'t',trial:assessment}};
  const input=trialRequest({project:'/work',target:'AGENTS.md'},
    {goal:'Cite',preserve:'Keep figures',maxSessions:8,timeoutMs:10000},undefined,fixture);
  fixture.inputs[0].path='changed';
  assert.deepEqual(input.feedback,[
    {kind:'execution',ref:{taskId:'t'}},{kind:'evaluation',ref:assessment},
    {kind:'artifact',ref:{caseId:'monthly',revision:'r',path:'ledger',sha256:'f'}},
  ]);
});

test('method contract rejects unavailable requirements and changed bindings before dispatch',async()=>{
  assert.throws(()=>planMethod(method,{...request,verification:'static'}),{code:'CAPABILITY_UNAVAILABLE'});
  assert.throws(()=>planMethod({...method,plan:()=>({...binding,roles:['writer']})},request),{code:'CAPABILITY_UNAVAILABLE'});
  const context:ImprovementContext={
    exploration:{...structuredClone(request),id:'one',options:{}},signal:new AbortController().signal,
    evidence:{list:()=>[],history:()=>[]},attempts:{progress:()=>assert.fail()},
    revisions:{register:async()=>assert.fail()},budget:{remaining:()=>({timeMs:1,sessions:0})},
    checkpoint:{save:()=>assert.fail(),load:()=>({closed:false,completedSteps:0})},
  };
  await assert.rejects(runImprover(method,binding,context),{code:'CAPABILITY_UNAVAILABLE'});
  await assert.rejects(runImprover({...method,revision:'2'},binding,context),{code:'CHANGE_CONFLICT'});
  const evaluation={baseline:async()=>assert.fail(),probe:async()=>assert.fail()};
  const cancelled=AbortSignal.abort();
  await assert.rejects(runImprover({...method,improve:()=>assert.fail()},binding,{...context,evaluation,signal:cancelled}),{code:'CANCELLED'});
  await assert.rejects(runImprover({...method,improve(ctx){
    assert.ok(Object.isFrozen(ctx.evidence));
    const local=ctx.evidence.history() as Attempt[];
    local.push(attempt);
    return verify;
  }},binding,{...context,evaluation}),invalid);
});

test('a behavioral method can combine checks and trials without granting undeclared ports',async()=>{
  const calls:string[]=[];
  const mixed:Improver={...method,
    plan:()=>({...binding,capabilities:[...binding.capabilities,'check.recheck']}),
    async improve(ctx){
      assert.ok(ctx.checks?.recheck(attempt.attemptId));
      await ctx.evaluation!.probe();
      return verify;
    },
  };
  const plan={...planMethod(mixed,request),method:mixed.id,methodRevision:mixed.revision};
  const context:ImprovementContext={
    exploration:{...request,id:'mixed',options:{}},signal:new AbortController().signal,
    evidence:{list:()=>[],history:()=>[attempt]},attempts:{progress:()=>assert.fail()},
    revisions:{register:async()=>assert.fail()},budget:{remaining:()=>({timeMs:1,sessions:2})},
    checkpoint:{save:()=>assert.fail(),load:()=>({closed:false,completedSteps:0})},
    checks:{inspect:()=>false,recheck(id){calls.push(id);return true;}},
    evaluation:{baseline:async()=>assert.fail(),async probe(){calls.push('probe');return undefined;}},
  };
  await assert.rejects(runImprover(mixed,plan,{...context,checks:undefined}),{code:'CAPABILITY_UNAVAILABLE'});
  await assert.rejects(runImprover(method,binding,context),{code:'CAPABILITY_UNAVAILABLE'});
  assert.deepEqual(calls,[]);
  assert.deepEqual(await runImprover(mixed,plan,context),verify);
  assert.deepEqual(calls,['a','probe']);
});

test('one decision names committed attempts with appropriate evidence',()=>{
  assert.equal(validateOutcome(binding,[attempt],verify),verify);
  assert.equal(validateOutcome(binding,[],noop),noop);
  for (const history of [[],[{...attempt,evidence:undefined}],[{...attempt,revision:undefined}],[attempt,attempt]])
    assert.throws(()=>validateOutcome(binding,history,verify),invalid);
  const conflicting={...verify,deliveries:[trial]};
  assert.throws(()=>validateOutcome(binding,[attempt],conflicting),invalid);
  assert.throws(()=>validateOutcome(binding,[attempt],{...verify,candidates:['a','a']}),invalid);
  const review:ImprovementOutcome={...verify,decision:{kind:'review',attempt:'a'}};
  const checks={...binding,verification:'static' as const};
  assert.throws(()=>validateOutcome(binding,[attempt],review),invalid);
  assert.throws(()=>validateOutcome(checks,[attempt],review),invalid);
  assert.throws(()=>validateOutcome(checks,[attempt],verify),invalid);
  assert.equal(validateOutcome(checks,[{...attempt,evidence:undefined,recheckId:'receipt'}],review),review);
});

test('selection requires the full allowed pool, including an unchanged control',()=>{
  const other={...trial,trialId:'control'};
  const history=[attempt,{...attempt,attemptId:'b',revision:undefined,evidence:other}];
  const selection={...binding,deliveryRoles:['compose']};
  const select=(deliveries:typeof trial[])=>validateOutcome(selection,history,{...verify,decision:{kind:'select',deliveries}});
  assert.equal(select([trial,other]).decision.kind,'select');
  for (const pool of [[trial],[other,other],[trial,{...other,runId:'elsewhere'}]])
    assert.throws(()=>select(pool),invalid);
  assert.throws(()=>validateOutcome(selection,history,verify),invalid);
});

test('resume resolves a single exploration identity and rejects mixed or obsolete inputs',()=>{
  const id='1'.repeat(64);
  const accepts=(params:object)=>validateCommand(params);
  const resume={action:'improvement_resume',project:'/work',explorationId:id,segmentId:id};
  assert.ok(accepts(resume));
  assert.ok(!accepts({...resume,baseline:trial}));
  const source={project:'/work',checkId:'check',findingId:id};
  assert.ok(accepts({action:'improvement_start',...source}));
  assert.ok(!accepts({action:'improvement_start',...source,baseline:trial,requestId:'r'}));
  assert.ok(!accepts({action:'improvement_repair',...source}));
  assert.ok(!accepts({action:'exploration_run',baseline:{...trial,assessmentId:id},requestId:'r'}));
});
