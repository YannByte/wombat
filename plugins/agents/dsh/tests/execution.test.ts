import {accountModels,dshLogin} from '../src/account.js';
import { shellRequest } from '../src/shell.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { zstdCompressSync } from 'node:zlib';
import { digest } from '@wombat/runtime';
import { locateNativeSession, parseNdjsonLines, verifyDshTurn } from '../src/evidence.js';
import { parseDshModelRoute, validateDshModelSettings } from '../src/model.js';
import { dshIsolationFingerprint, trustedGateway, trustedHeadlessPatch, requireIsolatedWorkspace } from '../src/isolation.js';
import { inspectDshLauncher } from '../src/launcher.js';
import { dshSessions } from '../src/session.js';
import { gatewayModels } from '../src/process.js';
import { createServer } from 'node:http';

const route = parseDshModelRoute('deepseek-official/deepseek-flash');
const sessionId = 'session-1099064f-768c-4295-bf42-0699a91d9771';
const cwd = realpathSync(process.cwd());
const original = 'Check inputs.\n';
const config = {provider:route.provider,model:route.model,reasoningEffort:'high'};
const reason = {kind:'completed'};
const input = {
  cwd, expectedRoute:route, expectedEffort:'high', exitCode:0, cancelled:false, timedOut:false,
  frozenInstructions:new Map([['AGENTS.md',original]]),
  stream:parseNdjsonLines([
    {type:'session',sessionId,cwd},
    {type:'tool_result',callId:'one',status:'completed',result:'short',truncated:true},
    {type:'final',sessionId,reason,text:'Done'},
  ].map(item=>JSON.stringify(item))),
};

function native() {
  const changes = [{action:'set',path:'AGENTS.md',digest:createHash('sha1').update(original).digest('hex')}];
  const source = {kind:'model',provider:config.provider,model:config.model};
  const rows: [string,Record<string,unknown>][] = [
    ['turn/start',{turn:1}],
    ['user/message',{source:{kind:'agent-instructions',form:'instructions',baseline:true,changes},
      content:[{type:'text',text:'<system-reminder>\n\nInstructions from: AGENTS.md\n\n'+original+'\n</system-reminder>'}]}],
    ['request/header',{header:{config}}],
    ['request/context',{provider:config.provider,model:config.model}],
    ['assistant/message',{message:{source,content:[{type:'reasoning',text:'hidden'}]},usage:{inputTokens:10,outputTokens:4,totalTokens:14}}],
    ['tool/call',{callId:'one',name:'bash',arguments:JSON.stringify({command:'exit 7'})}],
    ['job/settled',{toolCall:{callId:'one'},kind:'bash',status:'completed',detail:'exit code: 7'}],
    ['tool/result',{message:{source:{kind:'tool',callId:'one'},toolCallId:'one',content:[{type:'text',text:'long output'}]}}],
    ['assistant/message',{message:{source,content:[{type:'text',text:'Done'}]},usage:{inputTokens:12,outputTokens:2,totalTokens:14}}],
    ['turn/end',{turn:1,reason}],
  ];
  const events=rows.map(([type,data],seq)=>({seq,type,data}));
  const header={type:'session',version:4,id:sessionId,isSeeded:false,cwd};
  return {sessionId,cwd,header,events,file:'session.v4.jsonl.zstd'};
}

test('binds the native terminal, model context, full instruction and tool job to the same turn',()=>{
  const result=verifyDshTurn({...input,nativeRecord:native()});
  assert.equal(result.status,'completed');
  assert.equal(result.traceComplete,true);
  assert.equal(result.commands.at(-1)?.exitCode,7);
  assert.equal(result.details?.commands[0]?.output,'long output');
  assert.equal(result.usage?.total,28);
  assert.equal(result.actual?.model,route.canonical);
  assert.deepEqual(result.instructionSources,[{path:'AGENTS.md',sha256:digest(original)}]);
  assert.doesNotMatch(JSON.stringify(result),/hidden/);
});

test('rejects missing records, terminal failures, mismatched identity, model drift and incomplete evidence',()=>{
  const record=native();
  function check() {return verifyDshTurn({...input,nativeRecord:record});}
  assert.equal(verifyDshTurn(input).reason,'DSH_NATIVE_RECORD_MISSING');
  assert.equal(verifyDshTurn({...input,nativeRecord:{...record,sessionId:'different'}}).reason,'DSH_SESSION_MISMATCH');
  assert.equal(verifyDshTurn({...input,nativeRecord:record,stream:{...input.stream,finalReasonKind:'failed'}}).status,'failed');
  record.events[9]!.data.reason={kind:'interrupted'};
  assert.equal(check().status,'interrupted');
  record.events[9]!.data.reason=reason;
  record.events[3]!.data.model='other';
  assert.equal(check().actual,undefined);
  assert.equal(check().traceComplete,false);
  record.events[3]!.data.model=route.model;
  record.events[1]!.data.content=[{type:'text',text:'Workspace instruction budget 65536 bytes: truncated AGENTS.md'}];
  assert.equal(check().instructionSources,undefined);
  assert.equal(verifyDshTurn({...input,nativeRecord:native(),frozenInstructions:new Map([['AGENTS.md','Changed']])}).instructionSources,undefined);
  record.events[6]!.data.detail='no exit code';
  assert.equal(check().commands.at(-1)?.exitCode,undefined);
  assert.equal(check().traceComplete,false);
  record.events[6]!.data.detail='exit code: 0';
  record.events[0]!.seq=99;
  assert.equal(check().traceComplete,false);
});

test('reads the exact versioned multi-frame session and rejects torn, ambiguous and wrong-workspace logs',t=>{
  const home=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-dsh-logs-')));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const record=native();
  const dir=path.join(home,'sessions','--project--',sessionId);
  mkdirSync(dir,{recursive:true});
  const bytes=Buffer.concat([record.header,...record.events].map(item=>zstdCompressSync(Buffer.from(JSON.stringify(item)+'\n'))));
  const file=path.join(dir,record.file);
  writeFileSync(file,bytes.subarray(0,-3));
  assert.equal(locateNativeSession(home,sessionId,cwd),undefined);
  writeFileSync(file,bytes);
  assert.deepEqual(locateNativeSession(home,sessionId,cwd)?.events,record.events);
  assert.equal(locateNativeSession(home,sessionId,home),undefined);
  writeFileSync(path.join(dir,'session.v3.jsonl.zstd'),bytes);
  assert.equal(locateNativeSession(home,sessionId,cwd),undefined);
});

test('validates application bundle identity, profile override and gateway drift',async t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-dsh-profile-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const binary=path.join(root,'Resources/runtime/cli/bin/dsh');
  const target=path.join(root,'MacOS/DeepSeek Harness');
  const archive=path.join(root,'Resources/app.asar');
  for (const file of [target,binary]) mkdirSync(path.dirname(file),{recursive:true});
  writeFileSync(target,'runtime');
  writeFileSync(archive,'release');
  writeFileSync(binary,'#!/bin/sh\nexecutable="$resources/../MacOS/DeepSeek Harness"\nELECTRON_RUN_AS_NODE=1 exec "$executable" "$resources/app.asar/dsh/bin"');
  const signal=AbortSignal.timeout(5000);
  const launcher=await inspectDshLauncher(binary,signal);
  assert.equal(launcher.targetBinary,target);
  assert.equal(launcher.archive,archive);
  const url=trustedGateway('http://127.0.0.1:2000');
  const shell={socket:'/tmp/example.sock',identity:{}};
  const patch=trustedHeadlessPatch(route,url,shell.socket,'high');
  assert.deepEqual(JSON.parse(patch)[0],{id:'agent-default-model',config});
  const fingerprint=(gateway:URL,entry=launcher)=>dshIsolationFingerprint(entry,'v',gateway,patch,[],shell);
  assert.notEqual(fingerprint(url),fingerprint(trustedGateway('http://127.0.0.1:3000')));
  writeFileSync(archive,'different');
  assert.notEqual(fingerprint(url),fingerprint(url,await inspectDshLauncher(binary,signal)));
  writeFileSync(path.join(root,'.env'),'');
  assert.throws(()=>requireIsolatedWorkspace(root,cwd),{code:'ISOLATION_UNCONFIRMED'});
});

test('preflight has no fallback for an absent binary, invalid gateway, model or incompatible role',async t=>{
  const saved=process.env.WOMBAT_DSH_BIN;
  process.env.WOMBAT_DSH_BIN=path.join(tmpdir(),'absent-wombat-dsh-executable');
  t.after(()=>{if(saved===undefined) delete process.env.WOMBAT_DSH_BIN; else process.env.WOMBAT_DSH_BIN=saved;});
  const signal=AbortSignal.timeout(5000);
  await assert.rejects(dshSessions.bind('workspace-write',cwd,cwd,route.canonical,signal),{code:'AGENT_UNAVAILABLE'});
  await assert.rejects(dshSessions.bind('read-only',cwd,cwd,route.canonical,signal),{code:'CAPABILITY_UNAVAILABLE'});
  assert.throws(()=>parseDshModelRoute('deepseek-flash'),{code:'MODEL_PROFILE_UNSUPPORTED'});
  assert.throws(()=>validateDshModelSettings({speed:'fast'}),{code:'MODEL_PROFILE_UNSUPPORTED'});
  for (const value of ['http://remote.invalid:3000','http://user@127.0.0.1:3000','http://127.0.0.1:3000?token=x'])
    assert.throws(()=>trustedGateway(value),{code:'ISOLATION_UNCONFIRMED'});
  const server=createServer((req,res)=>{
    assert.equal(req.url,'/models');
    res.end(JSON.stringify({data:[{id:'other',available:false},{id:'incompatible'},{id:'served',api_capabilities:{anthropic_messages:{}}}]}));
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close();});
  const addr=server.address();
  assert.ok(addr && typeof addr!=='string');
  const url=trustedGateway('http://127.0.0.1:'+addr.port);
  assert.deepEqual(await gatewayModels(url,signal,['high']),[{model:'deepseek-official/served',efforts:['high'],fast:'unsupported'}]);
});

test('DSH runner accepts only a single native workspace-write grant and Bash argv',()=>{
  const root=realpathSync(tmpdir());
  const policy=[root,'--ro-bind','/','/','--dev','/dev','--unshare-pid','--proc','/proc','--die-with-parent',
    '--tmpfs','/tmp','--bind',root,root];
  const argv=['--','bash','-c','echo ok'];
  assert.deepEqual(shellRequest(root,[...policy,...argv]),{cwd:root,command:'echo ok'});
  for (const request of [[...policy,'--bind','/','/',...argv], [...policy,'--','sh','-c','true'],
      [...policy.slice(0,-1),'/',...argv], ['/',...policy.slice(1),...argv], [...policy,...argv,'extra']]) {
    assert.throws(()=>shellRequest(root,request),{code:'ISOLATION_UNCONFIRMED'});
  }
});

test('DSH account execution binds only the model socket and a single model',()=>{
  const patch=trustedHeadlessPatch(parseDshModelRoute('deepseek-account/deepseek-flash'),
    undefined,'/private/turn','high','/isolated/client.mjs');
  const rows=JSON.parse(patch);
  assert.deepEqual(rows[1],{id:'llm-deepseek-account',disabled:true});
  assert.deepEqual(rows[2].insert[0].config,{socket:'/private/turn-model',model:'deepseek-flash'});
  assert.doesNotMatch(patch,/credentials|apiKey|baseURL/);
});

test('DSH reports signed out without a store and never falls back from an invalid gateway',async t=>{
  const home=mkdtempSync(path.join(tmpdir(),'dsh-login-'));
  const env=process.env;
  process.env={...env,DSH_HOME:home};
  delete process.env.WOMBAT_DSH_MODEL_GATEWAY;
  t.after(()=>{process.env=env;rmSync(home,{recursive:true,force:true});});
  const signal=new AbortController().signal;
  assert.equal(await dshLogin(home,cwd,signal),'signed_out');
  await assert.rejects(accountModels(home,signal),{code:'LOGIN_REQUIRED'});
  process.env.WOMBAT_DSH_MODEL_GATEWAY='https://example.invalid';
  await assert.rejects(dshLogin(home,cwd,signal),{code:'ISOLATION_UNCONFIRMED'});
  process.env.WOMBAT_DSH_MODEL_GATEWAY='http://127.0.0.1:23456';
  assert.equal(await dshLogin(home,cwd,signal),'gateway');
});
