import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../../dist/wombat.js', import.meta.url));

test('assembled runtime rejects generic dispatch and preserves legacy data', t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'wombat-harness-entry-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data'), project = path.join(root, 'project'), codex = path.join(root, 'codex');
  for (const folder of [data, project, codex]) mkdirSync(folder);
  const legacy = path.join(data, 'live-v2');
  mkdirSync(legacy);
  writeFileSync(path.join(legacy, 'sentinel'), 'existing data');
  writeFileSync(path.join(project, 'AGENTS.md'), 'Original instructions.\n');
  writeFileSync(path.join(project, 'task.txt'), 'Synthetic input.\n');
  const env: NodeJS.ProcessEnv = { ...process.env, WOMBAT_DATA_HOME: data, CODEX_HOME: codex };
  const cli = (args: string[], status = 0, input?: unknown) => {
    const child = spawnSync(process.execPath, [entry, ...args, '--json'], {
      cwd: project, env, input: input === undefined ? undefined : JSON.stringify(input),
      encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
    });
    assert.ifError(child.error);
    assert.equal(child.status, status, child.stdout + child.stderr);
    return JSON.parse(child.stdout);
  };
  assert.deepEqual(cli(['--help']).commands, ['agents','models','task','case','compare','trial','suite','lesson','report','diagnose','eval','improve','status','pause','cancel','stop','resume','view','apply','undo','change','explore','reflection','skill','system']);
  assert.equal(cli(['diagnose','review','D1'],1).error.code,'AUTHORIZATION_REQUIRED');
  assert.equal(cli(['trial','cancel','R1'],1).error.code,'AUTHORIZATION_REQUIRED');
  assert.equal(cli(['native'],1).error.code,'INVALID_ARGUMENT');
  for(const lang of ['zh','en']){
    const run=(args:string[],status=0)=>{
      const child=spawnSync(process.execPath,[entry,'--lang',lang,...args],{cwd:project,env,encoding:'utf8',timeout:15000});
      assert.ifError(child.error);
      assert.equal(child.status,status,child.stderr+child.stdout);
      return (child.stderr+child.stdout).trim();
    };
    for(const args of [['eval','review'],['diagnose','review'],['trial']]){
      const text=run([...args,'--help']);
      const json=JSON.parse(run([...args,'--help','--json']));
      assert.equal(json.help,text);
      if(args[0]==='eval'){
        assert.doesNotMatch(text,/--delegate/);
        for(const part of ['comparator','--run RUN','--reply FILE','ID','R '])assert.ok(text.includes(part));
      }else if(args[0]==='diagnose')assert.match(text,/--delegate/);
      else{
        for(const part of ['once','reuse','protectedText','forbiddenCommands'])assert.ok(text.includes(part));
        assert.equal(json.examples[0].plan.tasks.length,1);
        assert.ok(text.includes(JSON.stringify(json.examples[0].plan)));
      }
    }
    for(const json of [false,true]){
      const args=['diagnose','review','D1',...json?['--json']:[]];
      const denied=run(args,1);
      assert.match(json?JSON.parse(denied).summary:denied,/--delegate/);
    }
    for(const args of [['eval','review','ID'],['eval','review','ID','--run','RUN','--delegate']])
      assert.equal(JSON.parse(run([...args,'--json'],1)).error.code,'INVALID_ARGUMENT');
  }
  const reportHelp=cli(['report','--help']).help;
  assert.match(reportHelp,/--html/);
  assert.doesNotMatch(reportHelp,/report render/);
  assert.doesNotMatch(cli(['view','--help']).help,/--open|--evaluation|--change/);
  for (const args of [['report','id','--html','--usage'],['report','render','--evaluation-id','id'],['view','--change','id'],['view','--open']])
    assert.equal(cli(args,1).error.code,'INVALID_ARGUMENT');
  const config = '[marketplaces.broken]\nsource = "missing"\n';
  writeFileSync(path.join(codex, 'config.toml'), config);
  env.WOMBAT_CODEX_BIN = path.join(root, 'unexpected.cjs');
  writeFileSync(env.WOMBAT_CODEX_BIN, "require('node:fs').writeFileSync(require('node:path').join(process.env.CODEX_HOME, 'unexpected'), 'called')");
  const doctor = cli(['system', 'doctor'], 2);
  assert.equal(doctor.outputVersion, 3);
  assert.deepEqual(doctor.checks.map((check: {id: string}) => check.id), ['installation', 'path', 'runtime']);
  assert.equal(cli(['system', 'doctor', '--project', project], 1).error.code, 'INVALID_ARGUMENT');
  assert.deepEqual(readdirSync(codex), ['config.toml']);
  assert.equal(readFileSync(path.join(codex, 'config.toml'), 'utf8'), config);
  assert.deepEqual(cli(['system','--help']).commands,['review','doctor','update']);
  for (const verb of ['api','call']) {
    assert.equal(cli(['system',verb],1,{method:'harness',params:{action:'check',project}}).error.code,'INVALID_ARGUMENT');
    assert.equal(cli(['system',verb,'--help'],1).error.code,'INVALID_ARGUMENT');
  }
  for (const flag of ['--action','--params','--method','--approved']) {
    assert.equal(cli(['diagnose',flag,'check'],1).error.code,'INVALID_ARGUMENT');
  }
  for (const command of [['diagnose'],['change','propose'],['eval','rescore'],['explore','submit']]) {
    const help=cli([...command,'--help']);
    assert.equal(help.command,'wombat '+command.join(' '));
    assert.doesNotMatch(help.help,/--action|--params|--method|--output-schema/);
  }
  const file=path.join(root,'input.json');
  writeFileSync(file,JSON.stringify({action:'check',project}));
  assert.equal(cli(['eval','rescore','--reference-file',file],1).error.code,'INVALID_ARGUMENT');
  assert.equal(cli(['diagnose','--candidate-file',file],1).error.code,'INVALID_ARGUMENT');
  assert.equal(cli(['diagnose','--project',project,'--project',project],1).error.code,'INVALID_ARGUMENT');
  assert.equal(cli(['check','--host','codex'],1).error.code,'INVALID_ARGUMENT');
  assert.equal(cli(['improve','Goal','--proposer-model','old'],1).error.code,'INVALID_ARGUMENT');
  for(const args of [[],['scan'],['recheck'],['findings'],['--help']])
    assert.equal(cli(['check',...args],1).error.code,'INVALID_ARGUMENT');
  const staticCheck = cli(['diagnose']);
  assert.equal(staticCheck.status,'completed');
  assert.equal(staticCheck.data.kind,'diagnosis');
  assert.equal(staticCheck.data.check.project,realpathSync(project));
  for (const command of ['usage', 'history', 'agent', 'clean']) {
    assert.equal(cli([command], 1).error.code, 'INVALID_ARGUMENT');
  }
  assert.equal(cli(['system', 'hook'], 1).error.code, 'INVALID_ARGUMENT');
  const check = cli(['diagnose','--rule','workflow.entry']).data.check;
  assert.equal(check.kind, 'check');
  assert.ok(check.capabilities.every((item: { loadObservation: boolean; isolatedExecution: boolean }) =>
    !item.loadObservation && !item.isolatedExecution));
  assert.equal(readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), 'Original instructions.\n');
  assert.equal(readFileSync(path.join(legacy, 'sentinel'), 'utf8'), 'existing data');
  assert.deepEqual(readdirSync(legacy), ['sentinel']);
});

test('native records need no model, terminal or request envelope',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-cli-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cwd=path.join(root,'project');
  mkdirSync(cwd);
  const env={...process.env,WOMBAT_DATA_HOME:path.join(root,'data'),WOMBAT_CODEX_BIN:path.join(root,'missing'),
    WOMBAT_ALLOWED_EFFECTS:'read,asset'};
  const run=(args:string[],status=0)=>{
    const child=spawnSync(process.execPath,[entry,...args],{cwd,env,encoding:'utf8',timeout:10000});
    assert.ifError(child.error);
    assert.equal(child.status,status,child.stdout+child.stderr);
    return child.stdout;
  };
  const cli=(...args:string[])=>JSON.parse(run([...args,'--json']));
  writeFileSync(path.join(cwd,'AGENTS.md'),'Run checks.');
  writeFileSync(path.join(cwd,'policy.md'),'Check the consumer.');
  writeFileSync(path.join(cwd,'task.yaml'),'task: Test changes\ninputs: [policy.md]\n');
  for (const args of [['task','list'],['task','import','task.yaml']]) {
    const invalid=JSON.parse(run([...args,'--json','--fields','title,typo'],1));
    assert.equal(invalid.data.code,'INVALID_DEFINITION');
  }
  assert.deepEqual(cli('task','list','--fields','title').data,[]);
  const task=cli('task','import','task.yaml').data;
  assert.equal(cli('task','list').data[0].taskId,task.taskId);
  assert.equal(cli('task','show',task.taskId).data.materials[0].available,true);
  const saved=cli('case','save','--name','one','--from-task',task.taskId,'--target','AGENTS.md','--check','make test').data;
  writeFileSync(path.join(cwd,'case.json'),JSON.stringify({name:'two',task:'Test two',target:'AGENTS.md',check:'make test'}));
  const other=cli('case','save','--file','case.json').data;
  assert.equal(cli('case','show',other.caseId).data.revision,other.revision);
  const rows=run(['case','list','--jsonl','--fields','title']).trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(rows.length,3);
  assert.deepEqual(Object.keys(rows[0]),['title']);
  assert.ok(rows[0].title);
  assert.deepEqual(Object.keys(rows[1]),['title']);
  const ids=cli('case','list','--fields','id,title').data;
  assert.ok(ids.some((row:{id:string})=>row.id===saved.caseId));
  assert.deepEqual(Object.keys(ids[0]).sort(),['id','title']);
  assert.equal(JSON.parse(run(['case','list','--jsonl','--fields','title,bad'],1)).data.code,'INVALID_DEFINITION');
  assert.equal(rows[2].complete,true);
  assert.equal(rows[2].matched,2);
  const ambiguous=cli('eval');
  assert.equal(ambiguous.status,'waiting');
  assert.equal(cli(ambiguous.next.action,...ambiguous.next.arguments).data.length,2);
  const create=['suite','create','checks','--cases',saved.caseId+','+other.caseId];
  const suite=cli(...create).data;
  assert.equal(suite.suite.revision,cli(...create).data.suite.revision);
  const draft=cli('lesson','suggest','--topic','Tests','--target','AGENTS.md','--source','policy.md',
    '--practice','Check the consumer','--invalid-when','No dependency','--counterexample','Docs only').data.lessons[0];
  assert.equal(draft.status,'pending');
  assert.equal(cli('lesson','review',draft.lessonId).data.lessons[0].revision,draft.revision);
  const unpinned=JSON.parse(run(['lesson','confirm',draft.lessonId,'--json'],1));
  assert.equal(unpinned.data.code,'INVALID_DEFINITION');
  assert.equal(cli('lesson','review',draft.lessonId).data.lessons[0].status,'pending');
  assert.equal(cli('lesson','confirm',draft.lessonId,'--revision',draft.revision).data.lessons[0].status,'confirmed');
  assert.equal(cli('lesson','list').data[0].basis,'convention');
  writeFileSync(path.join(cwd,'bad.yaml'),'task: test\napproved: yes');
  for (const args of [['task','import','bad.yaml'],['task','import','../task.yaml'],['case','save','--file','case.json','--task','conflict']])
    assert.equal(JSON.parse(run([...args,'--json'],1)).data.code,'INVALID_DEFINITION');
  assert.equal(JSON.parse(run(['system','approve','forged','--json'],1)).error.code,'INVALID_ARGUMENT');
  assert.equal(readFileSync(path.join(cwd,'AGENTS.md'),'utf8'),'Run checks.');
});
