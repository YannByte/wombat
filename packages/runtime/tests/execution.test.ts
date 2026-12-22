import assert from 'node:assert/strict';
import test from 'node:test';
import {assemblyFingerprint,runRequest,type Binding} from '@wombat/runtime';

test('concurrent child fibers isolate cancellation and release each resource once',async()=>{
  const releases:string[]=[];
  const parent=new AbortController();
  await runRequest(parent.signal,async ctx=>{
    const cancelled=new AbortController();
    const deadline=performance.now()+10000;
    const waiting=Promise.withResolvers<void>();
    const other=Promise.withResolvers<void>();
    const a=ctx.executionScope({signal:cancelled.signal,deadline},async child=>{
      waiting.resolve();
      await other.promise;
      assert.equal(child.signal.aborted,true);
      throw Error('interrupted');
    },()=>{releases.push('a');});
    const b=ctx.executionScope({signal:parent.signal,deadline},async child=>{
      await waiting.promise;
      cancelled.abort();
      other.resolve();
      await assert.rejects(a,/interrupted/);
      assert.equal(child.signal.aborted,false);
      assert.equal(child.deadline,deadline);
      return child.signal;
    },()=>{releases.push('b');});
    assert.equal((await b).aborted,true);
    assert.equal(ctx.requestSignal.aborted,false);
    const failure=Error('work'),cleanup=Error('cleanup');
    await assert.rejects(ctx.executionScope({signal:parent.signal,deadline},async()=>{
      throw failure;
    },()=>{throw cleanup;}),error=>{
      assert.ok(error instanceof AggregateError);
      assert.deepEqual(error.errors,[failure,cleanup]);
      return true;
    });
    await ctx.executionScope({signal:parent.signal,deadline:performance.now()-1},async child=>{
      assert.equal(child.signal.aborted,true);
    });
  });
  assert.deepEqual(releases,['a','b']);
});

test('binding identity preserves role, selected port and ordered model choices',()=>{
  const selected:Binding={consumer:'reader',port:'read',role:'review',provider:'agent',models:['a','b']};
  const id=(binding:Binding)=>assemblyFingerprint([{
    name:'adapter',revision:1,inject:['agent'],bindings:[binding],apply(){},
  }]);
  assert.equal(id(selected),id({...selected}));
  assert.notEqual(id(selected),id({...selected,role:'proposal'}));
  assert.notEqual(id(selected),id({...selected,port:'write'}));
  assert.notEqual(id(selected),id({...selected,models:['b','a']}));
  assert.throws(()=>id({...selected,provider:'unbound'}));
});
