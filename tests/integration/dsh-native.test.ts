import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { digest } from '../../packages/runtime/src/index.js';
import { dshModels, dshSessions } from '../../plugins/agents/dsh/src/index.js';
import {localEnvironment} from '../../plugins/environments/local/src/index.js';

// Opt in with an explicit native binary. Only the upstream Messages service
// is synthetic. The runner, profile, sandbox, tools and logs are real.
const binary = process.env.WOMBAT_TEST_DSH_BIN;
const model = 'deepseek-flash';
const route = 'deepseek-official/' + model;
const instruction = 'Write the requested report.\n';

function samplePdf() {
  const stream='BT /F1 12 Tf 24 96 Td (Rendered source) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf='%PDF-1.4\n%\xff\xff\xff\xff\n',table='xref\n0 6\n0000000000 65535 f \n';
  for (const [i,object] of objects.entries()) {
    table+=String(pdf.length).padStart(10,'0')+' 00000 n \n';
    pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n';
  }
  pdf+=table+'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n'+pdf.length+'\n%%EOF\n';
  return Buffer.from(pdf,'latin1');
}

function answer(res: ServerResponse, tool: boolean, wait: boolean, command?: string, delegate=false) {
  res.writeHead(200,{'content-type':'text/event-stream'});
  function event(type: string, body: object) {
    res.write('event: '+type+'\ndata: '+JSON.stringify({type,...body})+'\n\n');
  }
  event('message_start',{message:{id:'msg_test',role:'assistant',model,type:'message',content:[],usage:{input_tokens:17,output_tokens:0}}});
  event('content_block_start',{index:0,content_block:tool ? {type:'tool_use',id:'toolu_01',name:delegate?'delegate_checker':command?'bash':'write',input:{}} : {type:'text',text:''}});
  const args = JSON.stringify(delegate?{prompt:'Check the report.'}:command?{command}:{file_path:'report.txt',content:'produced'});
  event('content_block_delta',{index:0,delta:tool ? {type:'input_json_delta',partial_json:args} : {type:'text_delta',text:wait?'X'.repeat(128*1024):'Done'}});
  if (wait) return;
  event('content_block_stop',{index:0});
  event('message_delta',{delta:{stop_reason:tool?'tool_use':'end_turn'},usage:{output_tokens:7}});
  event('message_stop',{});
  res.end();
}

test('real DSH Headless with local Messages service: baseline, revision, isolated shell, exit codes and cancellation', {
  skip: !binary || process.platform !== 'darwin',timeout:90000,
}, async t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-dsh-native-')));
  const prior = {tools:process.env.WOMBAT_TOOLS,bin:process.env.WOMBAT_DSH_BIN,gateway:process.env.WOMBAT_DSH_MODEL_GATEWAY};
  const signal = AbortSignal.timeout(75000);
  const python=process.env.WOMBAT_TEST_DSH_PYTHON;
  const pdf=process.env.WOMBAT_TEST_PDFTOTEXT;
  const office=python && pdf;
  const document=samplePdf();
  let bashOffered=false,checkerRequested=false,feedbackReceived=false;
  const components=[
    {path:'sub_agents/checker/AGENT.md',text:'---\ndescription: Independent review\n---\nVerify frozen-checker-instruction.'},
    {path:'.dsh/hooks.json',text:JSON.stringify({hooks:{PostToolUse:[{matcher:'Bash',hooks:[{type:'command',
      command:'test -z "$DSH_HOME$WOMBAT_LOCAL" && grep -q PostToolUse && echo hook-confirmed'}]}]}})},
  ].map(file=>({...file,sha256:digest(file.text)}));
  let shellCommand='';
  const waiting = Promise.withResolvers<void>();
  const disconnected = Promise.withResolvers<void>();
  const server = createServer(async(req,res)=>{
    if (req.method === 'GET' && req.url === '/models') {
      res.end(JSON.stringify({data:[{id:model,api_capabilities:{anthropic_messages:{}}}]}));
      return;
    }
    if (req.method !== 'POST' || req.url !== '/v1/messages') { res.writeHead(404).end(); return; }
    const chunks:Buffer[]=[];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body.model !== model) {res.writeHead(400).end();return;}
    const text = JSON.stringify(body.messages);
    if (text.includes('frozen-checker-instruction')) {
      checkerRequested=true;
      return answer(res,false,false);
    }
    if (text.includes('check-delegation')) {
      return answer(res,!body.messages.some((m:{role:string})=>m.role==='assistant'),false,undefined,true);
    }
    if (text.includes('hook-confirmed')) feedbackReceived=true;
    const wait = text.includes('cancel-this-request');
    const fail=text.includes('failed-command');
    const shell=text.includes('check-shell') || fail;
    const stop=text.includes('stop-shell');
    if (shell) bashOffered ||= body.tools.some((tool:{name:string})=>tool.name==='bash');
    answer(res,(shell || stop || text.includes(instruction.trim())) && !body.messages.some((m:{role:string})=>m.role==='assistant'),
      wait, stop?'echo $$ > starting; mv starting started; sleep 30':fail?'echo failed >&2; exit 23':shell?shellCommand:undefined);
    if (wait) {res.on('close',()=>disconnected.resolve());waiting.resolve();}
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{
    server.closeAllConnections();
    server.close();
    for (const [key,value] of Object.entries({WOMBAT_TOOLS:prior.tools,WOMBAT_DSH_BIN:prior.bin,WOMBAT_DSH_MODEL_GATEWAY:prior.gateway})) {
      if (value === undefined) delete process.env[key]; else process.env[key]=value;
    }
    rmSync(root,{recursive:true,force:true});
  });
  const addr=server.address();
  assert.ok(addr && typeof addr!=='string');
  process.env.WOMBAT_DSH_BIN=binary;
  process.env.WOMBAT_DSH_MODEL_GATEWAY='http://127.0.0.1:'+addr.port;
  delete process.env.WOMBAT_TOOLS;
  if (office) process.env.WOMBAT_TOOLS=JSON.stringify({python3:python,pdftotext:pdf,pdfinfo:path.join(path.dirname(pdf),'pdfinfo')});
  shellCommand=[
    'set -e', 'test -n "$BASH_VERSION"', 'test -z "$DSH_HOME$WOMBAT_LOCAL"',
    'if cat ../agent/dsh-home/cordis.patch.yml >/dev/null 2>&1; then exit 70; fi',
    'if (echo test > /dev/tcp/127.0.0.1/'+addr.port+') 2>/dev/null; then exit 71; fi',
    ...(office ? ['pdfinfo sample.pdf | grep -E "^Pages: +1"', 'pdftotext -layout sample.pdf sample.txt',
      "python3 - <<'PY'", 'import csv, json, zipfile, zlib, tempfile', 'from pathlib import Path',
      'assert "Rendered source" in Path("sample.txt").read_text()', 'PY'] : []),
    'echo shell-ok | tee shell.out',
  ].join('\n');
  function dirs(label:string) {
    const home=path.join(root,label+'-home'),cwd=path.join(root,label);
    mkdirSync(home);mkdirSync(cwd);
    return {home,cwd};
  }
  const discovery=dirs('discovery');
  assert.deepEqual(await dshModels(discovery.home,discovery.cwd,signal),[
    {model:route,efforts:['off','low','high','max'],fast:'unsupported'},
  ]);
  const probe=dirs('probe');
  const settings={effort:'high'};
  const project=path.join(root,'project');
  mkdirSync(project);
  const requirements=office?['python3','pdftotext','pdfinfo'].map(name=>({name,source:'DSH Office'})):[];
  const check=(dirs:{home:string;cwd:string})=>localEnvironment.bind({...dirs,signal,project,requirements});
  await assert.rejects(dshSessions.bind('workspace-write',probe.home,probe.cwd,'deepseek-official/missing',signal,{},(await check(probe)).preview),
    {code:'MODEL_UNAVAILABLE'});
  const unsupported=dirs('unsupported');
  await assert.rejects(dshSessions.bind('workspace-write',unsupported.home,unsupported.cwd,route,signal,{effort:'medium'},(await check(unsupported)).preview),
    {code:'MODEL_PROFILE_UNSUPPORTED'});
  const priorMode=process.env.WOMBAT_DSH_ISOLATION;
  const fake=dirs('unsupported-container');
  process.env.WOMBAT_DSH_ISOLATION='container';
  try {
    await assert.rejects(dshSessions.bind('workspace-write',fake.home,fake.cwd,route,signal),
      {code:'ISOLATION_UNCONFIRMED'});
  } finally {
    if (priorMode===undefined) delete process.env.WOMBAT_DSH_ISOLATION;
    else process.env.WOMBAT_DSH_ISOLATION=priorMode;
  }
  const fresh=dirs('bind');
  const checked=await check(fresh);
  const binding=await dshSessions.bind('workspace-write',fresh.home,fresh.cwd,route,signal,settings,checked.preview);
  const prepare=(label:string)=>{
    const parent=path.join(root,label);
    const location={parent,home:path.join(parent,'agent'),workspace:path.join(parent,'workspace')};
    return localEnvironment.prepare(checked.binding,{project,location,signal});
  };
  const different=await prepare('drift');
  const gateway=process.env.WOMBAT_DSH_MODEL_GATEWAY;
  process.env.WOMBAT_DSH_MODEL_GATEWAY=gateway+'/different';
  try {
    await assert.rejects(dshSessions.open({environment:different.session,access:'workspace-write',binding,model:route,settings,signal}),
      {code:'CHANGE_CONFLICT'});
  } finally {process.env.WOMBAT_DSH_MODEL_GATEWAY=gateway;}
  async function run(label:string) {
    const trial=await prepare(label);
    const {cwd}=trial.session;
    if (label==='revision') writeFileSync(path.join(cwd,'AGENTS.md'),instruction);
    const inputs=office && label==='check-shell'?[{path:'sample.pdf',bytes:document}]:[];
    for (const file of inputs) trial.write(file.path,file.bytes,'input');
    if (inputs.length) assert.match((await trial.views(inputs)).get('sample.pdf')??'',/Rendered source/);
    const session=await dshSessions.open({access:'workspace-write',binding,environment:trial.session,model:route,settings,signal,
      components:label==='check-shell'||label==='check-delegation'?components:undefined});
    try {
      const turn=session.send({text:label});
      if (label==='stop-shell') {
        const marker=path.join(cwd,'started');
        for (let i=0;i<500 && !existsSync(marker);i++) await delay(20);
        const pid=Number(readFileSync(marker,'utf8'));
        assert.ok(pid>1);
        await session.cancel();
        assert.throws(()=>process.kill(-pid,0),{code:'ESRCH'});
      }
      if (label==='cancel-this-request') {
        await Promise.race([waiting.promise,turn.then(value=>assert.fail(value.reason??value.status))]);
        await session.cancel();
        await disconnected.promise;
      }
      return await turn;
    } finally {await session.close();}
  }
  const [baseline,revision,cancel,shell]=await Promise.all(['baseline','revision','cancel-this-request','check-shell'].map(run));
  assert.ok(bashOffered);
  assert.equal(shell.status,'completed',shell.reason ?? 'shell');
  const output=shell.details?.commands[0]?.output ?? '';
  assert.equal(shell.commands.at(-1)?.exitCode,0,output);
  assert.equal(shell.traceComplete,true);
  assert.match(output,/shell-ok/);
  assert.ok(feedbackReceived,output);
  assert.deepEqual(shell.componentRuns?.map(x=>[x.event,x.sha256]),[['PostToolUse',components[1]!.sha256]]);
  const delegated=await run('check-delegation');
  assert.ok(checkerRequested,JSON.stringify(delegated.details?.timeline).slice(0,800));
  assert.deepEqual(delegated.componentRuns?.map(x=>[x.event,x.sha256]),[['subagent',components[0]!.sha256]]);
  assert.equal(readFileSync(path.join(root,'check-shell','workspace','shell.out'),'utf8'),'shell-ok\n');
  const [failure,stopped]=await Promise.all(['failed-command','stop-shell'].map(run));
  assert.equal(stopped.status,'aborted');
  assert.equal(failure.commands.at(-1)?.exitCode,23,failure.details?.commands[0]?.output ?? 'failed-command');
  assert.equal(failure.traceComplete,true);
  if (office) {
    // Removing the override could rediscover exactly the same installation.
    process.env.WOMBAT_TOOLS=JSON.stringify({python3:python,pdftotext:pdf,pdfinfo:path.join(root,'missing','bin','pdfinfo')});
    await assert.rejects(run('changed-tools'),{code:'CHANGE_CONFLICT'});
  }
  assert.equal(baseline.status,'completed',baseline.reason??'baseline');
  assert.equal(revision.status,'completed',revision.reason??'revision');
  assert.notEqual(baseline.threadId,revision.threadId);
  assert.equal(cancel.status,'aborted');
  assert.equal(cancel.reason,'CANCELLED');
  for (const turn of [baseline,revision]) {
    assert.deepEqual(turn.actual,{agent:'dsh',model:route,effort:'high'});
    assert.equal(turn.traceComplete,true);
    assert.equal(turn.response,'Done');
  }
  assert.deepEqual(baseline.instructionSources,[]);
  assert.deepEqual(revision.instructionSources,[{path:'AGENTS.md',sha256:digest(instruction)}]);
  assert.equal(readFileSync(path.join(root,'revision','workspace','report.txt'),'utf8'),'produced');
  assert.ok(revision.events?.some(e=>e.phase==='finished' && e.kind==='fileChange'));
});
