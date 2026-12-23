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

test('Node test permissions are probed and carried into the same offline trial',{skip:process.platform!=='darwin'},async t=>{
  const {root,project,signal,probe,location}=fixture(t);
  const requirements=[{name:'node',source:'Task'}];
  process.env.WOMBAT_TOOLS=JSON.stringify({node:path.join(root,'missing','bin','node')});
  await assert.rejects(localEnvironment.bind({...probe('absent'),requirements}),{code:'ENVIRONMENT_UNAVAILABLE'});
  delete process.env.WOMBAT_TOOLS;
  const {binding}=await localEnvironment.bind({...probe('node'),requirements});
  assert.match(binding.tools[0].version,/^\d+\./);
  const trial=await localEnvironment.prepare(binding,{location:location('trial'),project,signal});
  try{
    trial.write('test.mjs',"import test from 'node:test'; test('sandbox',()=>{});",'input');
    const {exec,cwd}=trial.session;
    assert.ok(exec);
    let output='';
    const status=await exec(cwd,'node --test test.mjs',signal,(_channel,b)=>output+=Buffer.from(b).toString());
    assert.equal(status,0,output.slice(-400));
    assert.match(output,/sandbox/);
  }finally{trial.release();}
});

test('invalid overrides never fall back or run project code',async t=>{
  const {project,signal}=fixture(t);
  const bin=path.join(project,'bin');
  mkdirSync(bin);
  const program=path.join(bin,'python3');
  writeFileSync(program,'#!/bin/bash\nexit 0\n',{mode:0o700});
  for (const raw of ['','[]','{"python3":"relative"}',JSON.stringify({python3:program})])
    await assert.rejects(discover(project,signal,['python3'],raw),{code:'ENVIRONMENT_UNAVAILABLE'});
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
  await assert.rejects(localEnvironment.prepare({...a.binding,revision:a.binding.revision-1},
    {location:location('legacy'),project,signal}),{code:'CHANGE_CONFLICT'});
  assert.equal(existsSync(location('legacy').parent),false);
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
  const {binding}=await localEnvironment.bind({...probe('probe'),requirements:[{name:'pdfinfo',source:'Case'}]});
  assert.equal(binding.tools.find(t=>t.name==='pdfinfo')?.version,'1.0');
  writeFileSync(tool,'#!/bin/bash\nexit 1\n');
  await assert.rejects(localEnvironment.prepare(binding,{project,signal,location:location('changed')}),{code:'CHANGE_CONFLICT'});
});

test('unrequested tools never affect discovery, preflight or a prepared session',async t=>{
  const {root,project,signal,probe,location}=fixture(t);
  const first=await localEnvironment.bind(probe('first'));
  assert.deepEqual(first.binding.tools,[]);
  assert.equal(first.preview.tools,undefined);
  for (const [i,raw] of ['not json','{"pdfinfo":"relative"}','{"python3":"/bin/bash"}'].entries()) {
    process.env.WOMBAT_TOOLS=raw;
    const current=await localEnvironment.bind(probe('next-'+i));
    assert.deepEqual(current.binding,first.binding);
    const trial=await localEnvironment.prepare(first.binding,{location:location('trial-'+i),project,signal});
    try {assert.equal(trial.session.tools,undefined);} finally {trial.release();}
  }
  process.env.WOMBAT_TOOLS=JSON.stringify({pdfinfo:path.join(root,'missing','bin','pdfinfo')});
  await assert.rejects(localEnvironment.bind({...probe('required'),requirements:[{name:'pdfinfo',source:'Case'}]}),
    {code:'ENVIRONMENT_UNAVAILABLE',message:/Case requires pdfinfo/});
  const cancelled=AbortSignal.abort();
  await assert.rejects(localEnvironment.bind({...probe('cancelled'),signal:cancelled}),{name:'AbortError'});
});

test('only declared names are resolved and hashed, in stable order',async t=>{
  const {project,root,signal}=fixture(t);
  const bin=path.join(root,'bin');
  mkdirSync(bin);
  const program=path.join(bin,'python3');
  writeFileSync(program,'#!/bin/bash\necho 3.12.1\n',{mode:0o700});
  const raw=JSON.stringify({python3:program,python:program,pdfinfo:'relative',pdftotext:program,unknown:'/bin/bash'});
  const tools=await discover(project,signal,['python3','python','python3'],raw);
  assert.deepEqual(tools.map(tool=>tool.name),['python','python3']);
  assert.deepEqual(await discover(project,signal,['python3'],raw),[tools[1]]);
  await assert.rejects(discover(project,signal,['pdfinfo'],raw),{code:'ENVIRONMENT_UNAVAILABLE'});
});

test('a broken pdfinfo probe does not prevent Python from running in isolation',{skip:process.platform!=='darwin'},async t=>{
  const {root,project,signal,probe,location}=fixture(t);
  const bin=path.join(root,'bin');
  mkdirSync(bin);
  const pdfinfo=path.join(bin,'pdfinfo'),python3=path.join(bin,'python3');
  writeFileSync(pdfinfo,'#!/bin/bash\nexit 1\n',{mode:0o700});
  writeFileSync(python3,'#!/bin/bash\necho 3.12.1\n',{mode:0o700});
  process.env.WOMBAT_TOOLS=JSON.stringify({python3,pdfinfo});
  const {binding}=await localEnvironment.bind({...probe('optional'),requirements:[{name:'python3',source:'Task'}]});
  assert.deepEqual(binding.tools.map(t=>t.name),['python3']);
  writeFileSync(pdfinfo,'#!/bin/bash\necho 1.0\n');
  assert.equal(binding.tools.find(tool=>tool.name==='python3')?.version,'3.12.1');
  assert.ok(!binding.tools.some(tool=>tool.name==='pdfinfo'));
  const trial=await localEnvironment.prepare(binding,{location:location('trial'),project,signal});
  try {
    const {exec,tools,cwd}=trial.session;
    assert.ok(exec && tools);
    assert.ok(!tools.read.includes(pdfinfo));
    assert.ok(!existsSync(path.join(tools.dir,'pdfinfo')));
    assert.equal(await exec(cwd,'python3 -V',signal,()=>{}),0);
  } finally {trial.release();}
  writeFileSync(pdfinfo,'#!/bin/bash\nexit 1\n');
  await assert.rejects(localEnvironment.bind({...probe('required'),requirements:[{name:'pdfinfo',source:'Task'}]}),
    {code:'ENVIRONMENT_UNAVAILABLE',message:/Task requires pdfinfo/});
});
