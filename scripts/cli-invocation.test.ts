import test from 'node:test';
import assert from 'node:assert/strict';
import {cliInvocation} from './cli-invocation.ts';
import {spawnSync} from 'node:child_process';

test('verification sends Harness operations as one structured request',()=>{
  const request={method:'harness',params:{action:'change_review',changeId:'synthetic'}} as const;
  assert.deepEqual(cliInvocation(request),{args:['system','call'],input:JSON.stringify(request)});
  const args=['system','api','harness','--json'];
  assert.deepEqual(cliInvocation(args),{args});
});

test('verification transport loads in native Node without a TypeScript loader or build',()=>{
  const moduleUrl=new URL('./cli-invocation.ts',import.meta.url).href;
  const run=spawnSync(process.execPath,['--input-type=module','-e',`const {cliInvocation}=await import(${JSON.stringify(moduleUrl)});process.stdout.write(cliInvocation({method:'harness',params:{action:'change_review',changeId:'synthetic'}}).args[0]);`],{encoding:'utf8',timeout:5000,maxBuffer:4096});
  assert.ifError(run.error);assert.equal(run.status,0,run.stderr);assert.equal(run.stdout,'system');
});
