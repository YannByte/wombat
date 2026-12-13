import assert from 'node:assert/strict';
import test from 'node:test';
import { object, assemblyFingerprint, mount, runRequest, validateCatalog, type Catalog } from '@wombat/runtime';
import { agentRequestSchema } from '@wombat/protocol';
import { publicOperations } from '../src/composition/index.js';

type Context=Parameters<typeof mount>[0];

test('Cordis resolves unordered providers once per request and disposes consumers first', async () => {
  const events:string[]=[];
  const agent={name:'test.agent',revision:1,apply(ctx:Context) {
    events.push('agent');
    ctx.provide('testAgent',Symbol());
    ctx.effect(()=>()=>{events.push('-agent');});
  }};
  const workspace={name:'test.workspace',revision:1,inject:['testAgent'],apply(ctx:Context) {
    events.push('workspace');
    ctx.provide('testWorkspace',{agent:ctx.get('testAgent')});
    ctx.effect(()=>()=>{events.push('-workspace');});
  }};
  const evaluation={name:'test.evaluation',revision:1,inject:['testAgent','testWorkspace'],apply(ctx:Context) {
    assert.deepEqual(ctx.get('testWorkspace'),{agent:ctx.get('testAgent')});
    events.push('evaluation');
    ctx.effect(()=>()=>{events.push('-evaluation');});
  }};
  const selected=[evaluation,agent,workspace];
  const invoke=()=>runRequest(undefined,async ctx=>{
    await mount(ctx,selected);
    return ctx.get('testAgent');
  });
  assert.notEqual(await invoke(),await invoke());
  const expected=['agent','workspace','evaluation','-evaluation','-workspace','-agent'];
  assert.deepEqual(events,[...expected,...expected]);
  assert.equal(assemblyFingerprint(selected),assemblyFingerprint([agent,workspace,evaluation]));
  assert.notEqual(assemblyFingerprint(selected),assemblyFingerprint([{...agent,revision:2},workspace,evaluation]));
});

test('missing, duplicate and cyclic providers prevent dispatch',async()=>{
  const a={name:'a',revision:1,inject:['b'],apply(ctx:Context){ctx.provide('a',1);}};
  const b={name:'b',revision:1,inject:['a'],apply(ctx:Context){ctx.provide('b',2);}};
  const value={...a,inject:[]};
  await assert.rejects(runRequest(undefined,ctx=>mount(ctx,[a])),/Unresolved Cordis dependencies/);
  await assert.rejects(runRequest(undefined,ctx=>mount(ctx,[a,b])),/Unresolved Cordis dependencies/);
  await assert.rejects(runRequest(undefined,ctx=>mount(ctx,[value,{...value,name:'other'}])),/registered/);
});

test('activation failure and cancellation release resources once', async () => {
  let count=0;
  const a={name:'a',revision:1,inject:['requestSignal'],apply(ctx:Context) {
    ctx.effect(()=>()=>{count++;});
    ctx.provide('a',ctx.requestSignal);
  }};
  const b={name:'b',revision:1,inject:['a'],apply(){throw Error('setup failed');}};
  await assert.rejects(runRequest(undefined,ctx=>mount(ctx,[a,b])),/setup failed/);
  assert.equal(count,1);
  const controller=new AbortController();
  await assert.rejects(runRequest(controller.signal,async ctx=>{
    await mount(ctx,[a]);
    controller.abort();
    assert.equal(ctx.requestSignal.aborted,true);
  }),/Cancelled/);
  assert.equal(count,2);
});

test('request and provider cleanup report every failure once and preserve the primary error', async () => {
  const primary=new Error('invoke');
  const sync=new Error('release provider');
  const asyncFailure=new Error('release request');
  for (const fail of [false,true]) {
    const released:string[]=[];
    const a={name:'a',revision:1,apply(ctx:Context) {
      ctx.effect(()=>()=>{released.push('provider');throw sync;});
      ctx.effect(()=>()=>{released.push('other');});
    }};
    await assert.rejects(runRequest(undefined,async ctx=>{
      await mount(ctx,[a]);
      ctx.effect(()=>async()=>{released.push('request');throw asyncFailure;});
      if (fail) throw primary;
    }),error=>{
      assert.ok(error instanceof AggregateError);
      assert.equal(error.cause,fail?primary:undefined);
      assert.equal(error.errors.length,fail?3:2);
      if (fail) assert.equal(error.errors[0],primary);
      assert.ok(error.errors.includes(sync)&&error.errors.includes(asyncFailure));
      return true;
    });
    assert.deepEqual(released.sort(),['other','provider','request']);
  }
});

test('each declared action has one immutable descriptor and nonempty effects', () => {
  const {definitions}=agentRequestSchema;
  assert.ok(object(definitions) && object(definitions.Request) && Array.isArray(definitions.Request.oneOf));
  const actions = new Set(definitions.Request.oneOf.map((item:unknown)=>{
    assert.ok(object(item) && object(item.properties) && object(item.properties.action));
    assert.equal(typeof item.properties.action.const,'string');
    return item.properties.action.const;
  }));
  assert.deepEqual(new Set(publicOperations.map(item=>item.input)),actions);
  assert.equal(publicOperations.length,actions.size);
  const registered = Object.fromEntries(publicOperations.map(o=>[o.input,o])) as Catalog;
  assert.throws(()=>validateCatalog({...registered,check:{...registered.check,effects:[]}}),/Invalid operation/);
  assert.throws(()=>validateCatalog({...registered,check:{...registered.check,name:registered.recheck.name}}),/Invalid operation/);
});
