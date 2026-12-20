import assert from 'node:assert/strict';
import test from 'node:test';
import {CoreError} from '@wombat/protocol/contracts';
import {executionCandidate} from '../src/services/prerequisite.js';
import {archivedContent} from '../src/services/batch-context.js';

test('proposal history uses the exact archived revision, even with a missing required file',()=>{
  const scope={project:'/project',target:'ENTRY.md'};
  const ref={changeId:'change',revision:'rejected'};
  const archived={...scope,after:'Read [guide](guide.md)',before:null,multiple:false,files:undefined,baseline:undefined,parents:[],phase:undefined,
    guards:[{path:'/project/guide.md',sha256:null,required:true}]};
  const read=(changeId:string,revision:string)=>{
    assert.deepEqual({changeId,revision},ref);
    return archived;
  };
  assert.equal(archivedContent(read,scope,ref),archived.after);
  for (const difference of [{project:'/other'},{target:'other.md'},{multiple:true}])
    assert.throws(()=>archivedContent(()=>({...archived,...difference}),scope,ref),{code:'CHANGE_CONFLICT'});
});

test('missing dependencies exclude only a new draft and never authorize execution or mask drift',()=>{
  const draft={changeId:'change',revision:'draft',eligible:false,reason:'PENDING_EXECUTION'};
  const missing=():never=>{throw new CoreError('CHANGE_UNVERIFIED','Missing dependency');};
  const conflict=():never=>{throw new CoreError('CHANGE_CONFLICT','Changed revision');};
  assert.equal(executionCandidate(missing,draft),undefined);
  assert.equal(draft.reason,'CHANGE_UNVERIFIED');
  assert.equal(draft.eligible,false);
  assert.throws(()=>executionCandidate(missing,{...draft,evaluationId:'frozen'}),{code:'CHANGE_UNVERIFIED'});
  assert.throws(()=>executionCandidate(conflict,draft),{code:'CHANGE_CONFLICT'});
});

test('a view shares bytes across trials, preserving events, failure locations and full source text',async ()=>{
  const {materialCatalog,changedLines}=await import('../src/services/materials.js');
  const files:Record<string,string>={};
  const catalog=materialCatalog(files);
  const text='unabridged'.repeat(25000);
  const encoded=(value:string)=>Buffer.from(value).toString('base64');
  const read=(name:string)=>JSON.parse(Buffer.from(files[name],'base64').toString());
  for (const id of ['base','left','right']) {
    const file=id+'-0.txt',trace=id+'-trace.json';
    catalog.add(id,{[file]:encoded(text),[id+'-index.json']:encoded(JSON.stringify({trace,documents:[{name:id,file}]})),
      [trace]:encoded(JSON.stringify({events:[],timeline:[{callId:id,tool:'run',exitCode:1,output:text}],
        commands:[{itemId:id,exitCode:1,output:text}]}))});
    const index=read(id+'-index.json');
    assert.equal(index.documents[0].name,id);
    assert.equal(index.documents[0].file,'base-0.txt');
    assert.equal(index.steps[0].callId,id);
    assert.equal(index.failures[0].itemId,id);
    assert.equal(read(trace).timeline[0].output.file,'base-0.txt');
    assert.equal(read(trace).commands[0].output.file,'base-0.txt');
  }
  assert.equal(Object.values(files).filter(v=>v===encoded(text)).length,1);
  assert.deepEqual(changedLines('a\nb\nc','a\nc'),{line:2,removed:1,added:0});
});
