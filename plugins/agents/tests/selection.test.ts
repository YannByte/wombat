import assert from 'node:assert/strict';
import test from 'node:test';
import {mount,runRequest,readSessions,selectAgent,type SessionProvider} from '@wombat/runtime';
import {readSessionsFor,sessionsFor,providers} from '../src/plugin.js';
import {listModels} from '../src/codex/models.js';

test('selection cannot carry a model across products or settings across models',()=>{
  const execution={agent:'codex',model:'task',effort:'medium',speed:'fast'} as const;
  assert.deepEqual(selectAgent(execution,{}),execution);
  assert.throws(()=>selectAgent(execution,{agent:'dsh'}),{code:'INVALID_ARGUMENT'});
  assert.deepEqual(selectAgent(execution,{agent:'dsh',model:'task'}),
    {agent:'dsh',model:'task',effort:undefined,speed:undefined});
  assert.deepEqual(selectAgent(execution,{model:'writer',effort:'high'}),
    {agent:'codex',model:'writer',effort:'high',speed:undefined});
});

test('a separately injected read-only Agent can propose without access to the executing Agent',async()=>{
  const calls:string[]=[];
  const adapter:SessionProvider={
    async bind(access,home,cwd,model) {
      calls.push(access,model);
      return {binary:'test',version:'1',isolation:'isolated'};
    },
    async open(){throw new Error('Unexpected session');},
  };
  await runRequest(undefined,async ctx=>{
    await mount(ctx,[providers.codex]);
    const readonly={...ctx['agent.codex'],id:'dsh' as const,readOnly:readSessions(adapter),sessions:undefined};
    await mount(ctx,[{name:'agent.dsh',revision:1,apply(scope:typeof ctx){scope.provide('agent.dsh',readonly);}},
      sessionsFor('codex',{models:['task']}),readSessionsFor('dsh','proposal',{models:['writer']}),
      readSessionsFor('codex','review',{models:['grader']})]);
    assert.equal(ctx.readAgent('codex'),undefined);
    assert.equal(ctx.reviewAgent('dsh'),undefined);
    assert.equal(ctx.agentSessions.session('dsh'),undefined);
    assert.equal(ctx.sessionChecks.binding('dsh'),undefined);
    assert.ok(ctx.agentSessions.session('codex'));
    await ctx.readAgent('dsh')!.bind('home','cwd','writer',ctx.requestSignal);
    assert.deepEqual(calls,['read-only','writer']);
  });
});

test('model discovery refuses repeated cursors and keeps an unknown tier distinct from unsupported',async()=>{
  const model={model:'task',supportedReasoningEfforts:[{reasoningEffort:'low'}]};
  const rows=await listModels({request:async()=>({data:[model,{...model,model:'writer',serviceTiers:[]}]})});
  assert.deepEqual(rows.map(row=>row.fast),['unknown','unsupported']);
  await assert.rejects(listModels({request:async()=>({data:[],nextCursor:'stuck'})}),{code:'NATIVE_PROTOCOL_ERROR'});
});
