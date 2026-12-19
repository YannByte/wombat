import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {ExecutionContext,ExecutionSpec} from '@wombat/evaluation';
import {runRequest} from '@wombat/runtime';
import {localExecutor} from '../src/trial.js';

const spec:ExecutionSpec={
  agent:'codex',model:'fixed',settings:{},binding:{binary:'fake',version:'1',isolation:'test'},
  task:{prompt:'Prepare a report',inputs:[],outputs:['result.txt']},
  harness:{target:'AGENTS.md',text:'Use plain text.'},
  environment:{reviewInputs:false,overlay:[],timeoutMs:10000,project:'/project',binding:{provider:'fake',revision:1,
    platform:'test',arch:'test',isolation:'test',permissions:{write:'trial-only',network:'none'},tools:[],fingerprint:'test'}},
};

for (const mode of ['complete','cancel','seal-error','input-drift'] as const)
  test('local execution owns the copy and closes the session on '+mode,async t=>{
    const root=mkdtempSync(path.join(tmpdir(),'wombat-local-'));
    t.after(()=>rmSync(root,{recursive:true,force:true}));
    const parent=path.join(root,'one');
    const location={parent,home:path.join(parent,'home'),workspace:path.join(parent,'workspace')};
    const controller=new AbortController();
    const log:string[]=[];
    await runRequest(undefined,async ctx=>{
      const executor=localExecutor(id=>{
        assert.equal(id,spec.agent);
        return {
          async open(options) {
            log.push('open');
            assert.equal(options.access,'workspace-write');
            assert.equal(options.model,spec.model);
            const {cwd}=options.environment;
            assert.ok(!('exec' in options.environment));
            assert.equal(readFileSync(path.join(cwd,'AGENTS.md'),'utf8'),spec.harness.text);
            assert.ok(!('criteria' in options) && !('variant' in options) && !('files' in options));
            return {
              async send(message) {
                assert.deepEqual(message,{text:spec.task.prompt});
                writeFileSync(path.join(cwd,'result.txt'),'report');
                if (mode==='cancel') controller.abort();
                return {status:'completed',traceComplete:true,commands:[],response:'done'};
              },
              async *events(){},
              async close(){log.push('close');},
              async cancel(){controller.abort();},
            };
          },
        };
      },ctx.executionScope,{
        async prepare(binding,{location:{parent,home,workspace:cwd}}) {
          assert.equal(binding,spec.environment.binding);
          for (const dir of [parent,home,cwd]) mkdirSync(dir);
          return {
            fingerprint:binding.fingerprint,
            session:{cwd,home,tmp:home,permissions:binding.permissions,delegated:true,async exec(){throw new Error('unexpected');}},
            async views(){throw new Error('No input review was authorized.');},
            read:name=>readFileSync(path.join(cwd,name)),
            write:(name,bytes)=>writeFileSync(path.join(cwd,name),bytes),
          };
        },
      });
      const context:ExecutionContext={
        signal:controller.signal,deadline:performance.now()+10000,location,
        capture(name,partial) {
          log.push('capture');
          const file=path.join(location.workspace,name);
          if (mode!=='input-drift') assert.equal(readFileSync(file,'utf8'),'report');
          return {path:name,status:existsSync(file)?'new':'missing',partial};
        },
        seal(turn,environmentSha256) {
          assert.equal(environmentSha256,spec.environment.binding.fingerprint);
          log.push('seal');
          if (mode==='seal-error') throw new Error('cannot seal');
          return {complete:turn.traceComplete,events:[]};
        },
        clear() {log.push('clear');rmSync(parent,{recursive:true,force:true});},
      };
      const bad={path:'input.txt',executable:false,sha256:'wrong',bytes:Buffer.from('changed')};
      const result=executor.execute(mode==='input-drift'?{...spec,task:{...spec.task,inputs:[bad]}}:spec,context);
      if (mode==='seal-error') await assert.rejects(result,/cannot seal/);
      else {
        const execution=await result;
        assert.equal(execution.status,mode==='complete'?'completed':mode==='cancel'?'aborted':'failed');
        assert.equal(execution.artifacts[0].partial,mode!=='complete');
        assert.equal(execution.trace.complete,mode==='complete');
      }
      assert.deepEqual(log,[...mode==='input-drift'?[]:['open','close'],'capture','seal','clear']);
      assert.equal(existsSync(parent),false);
    });
  });
