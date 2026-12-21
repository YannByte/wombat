import assert from 'node:assert/strict';
import {appendFileSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {requestSessions} from '../src/session.js';

const launcher=`
const fs=require('node:fs'),path=require('node:path');
const version=process.argv[2]==='--version';
fs.appendFileSync(path.join(__dirname,'calls'),version?'V':'S');
if (version) { console.log('codex-cli 0.177.1'); process.exit(0); }
const read=fs.readFileSync(path.join(process.env.CODEX_HOME,'config.toml'),'utf8').includes('wombat_advice_read');
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const {id,method,params}=JSON.parse(line);
  const reply=result=>console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
  if (method==='initialize') return reply({});
  if (method==='thread/start') reply({
    thread:{id:'test',ephemeral:true},model:params.model,cwd:process.cwd(),approvalPolicy:'never',instructionSources:[],
    activePermissionProfile:{id:read?'wombat_advice_read':'wombat_trial_write'},
    sandbox:{type:read?'readOnly':'workspaceWrite',networkAccess:fs.existsSync(path.join(__dirname,'unsafe')),
      writableRoots:[process.cwd()],excludeTmpdirEnvVar:true,excludeSlashTmp:true}
  });
});`;

test('Codex coalesces equivalent probes and drops failed, changed or expired checks',async t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-probe-')));
  const binary=path.join(root,'agent.cjs'),previous=process.env.WOMBAT_CODEX_BIN;
  t.after(()=>{
    if (previous===undefined) delete process.env.WOMBAT_CODEX_BIN;
    else process.env.WOMBAT_CODEX_BIN=previous;
    rmSync(root,{recursive:true,force:true,maxRetries:5});
  });
  writeFileSync(binary,launcher);
  process.env.WOMBAT_CODEX_BIN=binary;
  const temp=()=>mkdtempSync(path.join(root,'probe-'));
  const calls=()=>readFileSync(path.join(root,'calls'),'utf8');
  const sessions=requestSessions(),signal=new AbortController().signal;
  const read=(model='fixture',owner=sessions,token=signal)=>owner.bind('read-only',temp(),temp(),model,token);
  const write=(fingerprint?:string)=>sessions.bind('workspace-write',temp(),temp(),'fixture',signal,undefined,{
    permissions:{network:'none',write:'trial-only'},delegated:false,tools:{dir:temp(),read:[]},fingerprint,
  });

  writeFileSync(path.join(root,'unsafe'),'');
  await assert.rejects(read(),{code:'ISOLATION_UNCONFIRMED'});
  rmSync(path.join(root,'unsafe'));
  const [first,second]=await Promise.all([read(),read()]);
  assert.deepEqual(first,second);
  await assert.rejects(read('fixture',sessions,AbortSignal.abort()),{name:'AbortError'});
  assert.deepEqual(await read(),first);
  assert.equal(calls(),'VSVS');
  await read('other');
  await write('one');
  await write('one');
  await write('two');
  await write();
  await write();
  assert.equal(calls(),'VSVS'+'SSSSS');
  appendFileSync(binary,'\n// updated');
  assert.notEqual((await read()).isolation,first.isolation);
  await read('fixture',requestSessions());
  assert.equal(calls(),'VSVS'+'SSSSS'+'VSVS');
});
