import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';

test('the built support library works without loading Cordis or a business plugin',async()=>{
  const hooks=registerHooks({resolve(name,context,next){
    if (/^(?:cordis|@cordisjs|@wombat\/workspace)(?:\/|$)/.test(name)) assert.fail('Unexpected dependency '+name);
    return next(name,context);
  }});
  try {
    const support=await import('@wombat/agent-support');
    assert.deepEqual(support.parseJsonStrict('{}'),{ok:true,value:{}});
    assert.equal(typeof support.taskSource,'function');
  } finally {hooks.deregister();}
});
