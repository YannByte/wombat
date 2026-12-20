import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {test,type TestContext} from 'node:test';
import {existsSync,mkdirSync,mkdtempSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {localEnvironment} from '../src/index.js';
import {discover} from '../src/tools.js';

function fixture(t:TestContext) {
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-local-')));
  const project=path.join(root,'project');
  const signal=AbortSignal.timeout(20000);
  mkdirSync(project);
  const old=process.env.WOMBAT_TOOLS;
  delete process.env.WOMBAT_TOOLS;
  t.after(()=>{
    if (old===undefined) delete process.env.WOMBAT_TOOLS;
    else process.env.WOMBAT_TOOLS=old;
    rmSync(root,{recursive:true,force:true});
  });
  function location(name:string) {
    const parent=path.join(root,name);
    return {parent,home:path.join(parent,'agent'),workspace:path.join(parent,'workspace')};
  }
  function probe(name:string) {
    const {parent,home,workspace:cwd}=location(name);
    for (const dir of [parent,home,cwd]) mkdirSync(dir);
    return {home,cwd,project,signal,requirements:[]};
  }
  return {project,root,probe,signal,location};
}

test('invalid overrides never fall back or run project code',async t=>{
  const {project,signal}=fixture(t);
  const bin=path.join(project,'bin');
  mkdirSync(bin);
  const program=path.join(bin,'python3');
  writeFileSync(program,'#!/bin/bash\nexit 0\n',{mode:0o700});
  for (const raw of ['','[]','{"python3":"relative"}',JSON.stringify({python3:program}),'{"unknown":"/bin/bash"}'])
    await assert.rejects(discover(project,signal,raw),{code:'ENVIRONMENT_UNAVAILABLE'});
});

test('requirements report the source before a session can start',async t=>{
  const {probe}=fixture(t);
  await assert.rejects(localEnvironment.bind({...probe('missing'),requirements:[{name:'absent',source:'Case'}]}),
    /Case requires absent/);
});

test('only portable facts survive a probe, each copy and command remains confined',async t=>{
  const {project,root,location,probe,signal}=fixture(t);
  const a=await localEnvironment.bind(probe('a'));
  const b=await localEnvironment.bind(probe('b'));
  assert.deepEqual(a.binding,b.binding);
  assert.ok(!JSON.stringify(a.binding).includes(root));
  assert.ok(!('exec' in a.preview));
  const prepare=(name:string)=>localEnvironment.prepare(a.binding,{location:location(name),project,signal});
  const left=await prepare('left'),right=await prepare('right');
  left.write('folder/file','left','input');
  assert.equal(Buffer.from(left.read('folder/file')).toString(),'left');
  assert.throws(()=>right.read('folder/file'));
  assert.throws(()=>right.write('../other','bad','input'));
  symlinkSync(left.session.cwd,path.join(right.session.cwd,'link'),'dir');
  assert.throws(()=>right.write('link/nested/out','bad','input'));
  assert.throws(()=>right.read('link/folder/file'));
  const {exec,cwd}=left.session;
  if (process.platform==='darwin') {
    assert.ok(exec);
    assert.ok(left.session.isolateCommand);
    const secret=path.join(project,'canary');
    writeFileSync(secret,'outside');
    const wrapped=left.session.isolateCommand('cat; printf "%s" "a\'b"; test -z "$SECRET" && ! cat "'+secret+'"');
    const result=spawnSync('/bin/sh',['-c',wrapped],{cwd,timeout:5000,input:'stdin:',encoding:'utf8',env:{SECRET:'not forwarded'}});
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout,"stdin:a'b");
    assert.throws(()=>left.session.isolateCommand!('bad\0command'));
    assert.throws(()=>exec(right.session.cwd,'true',signal,()=>{}));
    const seen={stdout:'',stderr:''};
    const code=await exec(cwd,'printf ok; printf error >&2; exit 17',signal,(key,data)=>seen[key]+=Buffer.from(data).toString());
    assert.equal(code,17);
    assert.deepEqual(seen,{stdout:'ok',stderr:'error'});
  }
  await assert.rejects(localEnvironment.prepare({...a.binding,fingerprint:'changed'},
    {location:location('changed'),project,signal}),{code:'CHANGE_CONFLICT'});
  assert.equal(existsSync(location('changed').parent),false);
  right.release();
  assert.equal(existsSync(location('right').parent),false);
  assert.equal(Buffer.from(left.read('folder/file')).toString(),'left');
  left.release();
  assert.equal(existsSync(location('left').parent),false);
});

test('replacing an approved executable blocks a frozen binding',{skip:process.platform!=='darwin'},async t=>{
  const {project,root,location,probe,signal}=fixture(t);
  const bin=path.join(root,'bin');
  mkdirSync(bin);
  const tool=path.join(bin,'pdfinfo');
  writeFileSync(tool,'#!/bin/bash\necho 1.0\n',{mode:0o700});
  process.env.WOMBAT_TOOLS=JSON.stringify({pdfinfo:tool});
  const {binding}=await localEnvironment.bind(probe('probe'));
  assert.equal(binding.tools.find(t=>t.name==='pdfinfo')?.version,'1.0');
  writeFileSync(tool,'#!/bin/bash\necho 2.0\n');
  await assert.rejects(localEnvironment.prepare(binding,{project,signal,location:location('changed')}),{code:'CHANGE_CONFLICT'});
});
