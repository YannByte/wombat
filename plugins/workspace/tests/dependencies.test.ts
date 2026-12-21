import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdirSync,lstatSync,readFileSync,readdirSync,realpathSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {affectedAssets,checkDependencies,collectFiles,nativeFact,staticHarness,type Source,type StaticWorkspaceAgent} from '../src/index.js';
import {observeAgent} from '../src/services/observations.js';
import {workspaceLayout} from '../src/domain/workspace-target.js';
import {revisionDependencies,revisionView} from '../src/domain/change/dependencies.js';

const io={
  layout:workspaceLayout([]),canonical:realpathSync,stat:lstatSync,
  readRegular:(name:string)=>({text:readFileSync(name,'utf8'),mode:lstatSync(name).mode}),
  entries:(name:string)=>readdirSync(name,{withFileTypes:true}),
};
const project=path.resolve('/project');
const scope={project,cwd:project,agent:'codex'} as const;
function graph(script?:string) {
  const names=['one','two','optional'].map(name=>path.join(project,name,'SKILL.md'));
  const text=new Map(names.map((name,i)=>[name,(i===2?'If enabled, ':'')+'Read [guide](../guide.md)']));
  text.set(path.join(project,'guide.md'),'Read [details](details.md)');
  text.set(path.join(project,'details.md'),'Read [cycle](guide.md)\n\nRun `node scripts/report.js`');
  if (script) text.set(path.join(project,'scripts','report.js'),script);
  const files=collectFiles(io,scope.project,undefined,text);
  const sources=names.map(files.file);
  return staticHarness(files,scope,fixtureAgent(sources));
}

function fixtureAgent(sources:Source[]) {
  const agent:StaticWorkspaceAgent={
    instructionTarget:()=>'',matchesLayout:()=>true,skillConflict:()=>false,supportsOverlay:()=>false,
    personalTarget:()=>undefined,surface:()=>'fixture',directories:()=>[],defaultAgent:()=>'codex',
    bundle:()=>[],observe:()=>[],
    configuration:()=>({records:[],facts:[],hooks:[]}),
    instructions:()=>({instructions:[],dependencies:[],observed:[],equivalent:new Map(),truncated:new Set(),uncertain:false}),
    imports:()=>undefined,
    skills:()=>({roots:[],sources,facts:sources.map(file=>nativeFact(file,'present','skill'))}),
  };
  return agent;
}

test('a manifest-only inspection never reads task, configuration or workflow inputs',()=>{
  const skill=path.join(project,'monthly','SKILL.md');
  const files=collectFiles(io,scope.project,undefined,new Map([[skill,'Read [guide](guide.md)']]));
  const unexpected=():never=>assert.fail('An unrelated fact provider was called');
  const agent={...fixtureAgent([files.file(skill)]),configuration:unexpected,instructions:unexpected,
    imports:unexpected,bundle:unexpected,observe:unexpected};
  const result=observeAgent(files,scope,agent,{project:scope.project,task:{hook:'Stop'},requiredInstructions:['ENTRY.md']},
    [],new Set(['manifests']));
  assert.equal(result.inputs.manifests.length,1);
  assert.ok(Object.isFrozen(result.inputs.manifests[0].evidence[0]));
  assert.ok(Object.isFrozen(result.inputs.manifests));
  assert.deepEqual(result.documents,[]);
  assert.deepEqual(result.inputs.instructions.required,[]);
  assert.deepEqual(files.readFiles(),[skill]);
});

test('editing a nested instruction preserves the root trial layout and excludes private files',()=>{
  const layout=workspaceLayout([{instructionTarget:'ENTRY.md',skillDirectories:['.agent/skills']}]);
  assert.equal(layout.editEntry('one/two/ENTRY.md'),'ENTRY.md');
  assert.equal(layout.editEntry('.agent/ENTRY.md'),'ENTRY.md');
  assert.equal(layout.editEntry('.agent/skills/report/SKILL.md'),'.agent/skills/report/SKILL.md');
  assert.equal(layout.accepts('one/two/ENTRY.md'),false);
  assert.equal(layout.accepts('ENTRY.md'),true);
  for (const file of ['.git/ENTRY.md','.agent/config.toml','.agent/private/ENTRY.md','/ENTRY.md',
    'dir/../ENTRY.md','dir//ENTRY.md','dir\\ENTRY.md','node_modules/ENTRY.md','dir/SKILL.md','dir/OTHER.md']) {
    assert.equal(layout.editEntry(file),undefined,file);
  }
});

test('native imports pin nested materials, their absence and the candidate overlay',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-import-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const entry=path.join(root,'ENTRY.md'),guide=path.join(root,'guide.md'),input=path.join(root,'input.md');
  const layout=workspaceLayout([{instructionTarget:'ENTRY.md',skillDirectories:[],imports:{
    entries:['ENTRY.md'],revision:1,resolve(files,project,[first]) {
      assert.equal(first.text,'include guide');
      const target=files.file(path.join(project,'guide.md'));
      const fact={...nativeFact(first,target.state,'import','1',1),from:first.source,target,locator:'1'};
      return {facts:[fact],sources:[first,target]};
    },
  }}]);
  const storage={...io,layout};
  const edits=[{path:entry,after:'include guide'}];
  const missing=revisionDependencies(storage,root,edits);
  assert.deepEqual(missing.gaps,[{source:'ENTRY.md',line:1,path:'guide.md',reason:'missing',affected:['ENTRY.md']}]);
  writeFileSync(guide,'Read [input](input.md)');
  assert.throws(()=>revisionView(storage,root,edits,missing.guards),{code:'CHANGE_CONFLICT'});
  assert.deepEqual(revisionDependencies(storage,root,edits).gaps,[{source:'guide.md',line:1,path:'input.md',reason:'missing',affected:['guide.md','ENTRY.md']}]);
  writeFileSync(input,'before');
  const {guards,gaps}=revisionDependencies(storage,root,edits);
  assert.deepEqual(gaps,[]);
  assert.deepEqual(guards.map(item=>item.path),[guide,input]);
  assert.deepEqual(revisionDependencies(storage,root,[...edits,{path:guide,after:'no nested material'}]).guards,[]);
  assert.deepEqual(revisionDependencies(storage,root,[{...edits[0],path:path.join(root,'section','ENTRY.md')}]).guards,guards);
  writeFileSync(input,'after');
  assert.throws(()=>revisionView(storage,root,edits,guards),{code:'CHANGE_CONFLICT'});
  assert.deepEqual(revisionDependencies(storage,root,[{path:path.join(root,'OTHER.md'),after:'include guide'}]).guards,[]);
});

test('nested references and cycles retain all owners without duplicate findings',()=>{
  const {harness,dependencies}=graph('script');
  assert.equal(dependencies.workflows.length,1);
  const target={path:'scripts/report.js'};
  assert.deepEqual(affectedAssets(harness,target).map(item=>item.name).sort(),['one','optional','two']);
  assert.equal(harness.relations.filter(edge=>edge.path===target.path && edge.kind==='requires').length,2);
  assert.notEqual(harness.fingerprint,graph('changed').harness.fingerprint);
  const missing=graph().harness;
  for (const asset of missing.assets) {
    const blocked=checkDependencies(missing,[asset.id]).blocked.some(edge=>edge.path===target.path);
    assert.equal(blocked,asset.name!=='optional');
  }
});

test('the candidate view pins required dependencies and overlays every edited file',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-view-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const edits=[{path:path.join(root,'AGENTS.md'),after:'Read [guide](guide.md)'},
    {path:path.join(root,'guide.md'),after:'Read [input](input.md)\n\nRead [absent](missing.md)'}];
  const input=path.join(root,'input.md');
  writeFileSync(input,'original');
  const {guards,gaps}=revisionDependencies(io,root,edits);
  assert.equal(guards.length,2);
  assert.equal(gaps[0].path,'missing.md');
  const view=revisionView(io,root,edits,guards);
  for (const edit of edits) assert.equal(view.file(edit.path).text,edit.after);
  assert.equal(view.file(path.join(root,'missing.md')).state,'missing');
  writeFileSync(input,'changed');
  assert.equal(view.file(input).text,'original');
  assert.throws(()=>revisionView(io,root,edits,guards),{code:'CHANGE_CONFLICT'});
});

test('revision guards use declared directories for scripts and package entries',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-cwd-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const scan=(after:string)=>revisionDependencies(io,root,[{path:path.join(root,'SKILL.md'),after}]);
  mkdirSync(path.join(root,'app/scripts'),{recursive:true});
  writeFileSync(path.join(root,'app/scripts/check.py'),'pass');
  writeFileSync(path.join(root,'app/package.json'),'{}');
  const text='Run from `app/`:\n\n```sh\nnpm run verify\ncd scripts && python check.py\n```';
  assert.deepEqual(scan(text).gaps,[]);
  assert.deepEqual(scan(text).guards.map(g=>path.relative(root,g.path).split(path.sep).join('/')),
    ['app/package.json','app/scripts/check.py']);
  assert.equal(scan('在 `app/` 目录执行 `python scripts/wrong.py`').gaps[0]?.path,'app/scripts/wrong.py');
  assert.equal(scan('```sh\ncd .. && python check.py\n```').gaps[0]?.reason,'restricted');
  assert.deepEqual(scan('Run `cd "$TARGET" && python check.py`').guards,[]);
});

test('working directories follow document order across soft breaks, lists and fenced commands',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-steps-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const text=['## 执行','Run `node before.js`.','Working directory: `app/`','Run `node first.js`.',
    '1. Check the version.','2. Choose a platform.','工作目录：tools/','',
    '> 工作目录：ignored/','','```sh','bash scripts/check.sh','```','',
    '工作目录：$TARGET','- Run `node dynamic.js`.','','## Verify','Run `node root.js`.'].join('\n');
  const {gaps}=revisionDependencies(io,root,[{path:path.join(root,'SKILL.md'),after:text}]);
  assert.deepEqual(gaps.map(gap=>gap.path),['before.js','app/first.js','tools/scripts/check.sh','root.js']);
});

test('a post-save check of an explicitly created output does not require it as an input',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-generated-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const scan=(after:string)=>revisionDependencies(io,root,[{path:path.join(root,'AGENTS.md'),after}]);
  const text='在根目录新建 `summary.md`。\n\n保存后独立重新打开 `summary.md`，并打开 `ledger.csv`。';
  assert.deepEqual(scan(text).gaps.map(g=>g.path),['ledger.csv']);
  const delivery='读取 `manual.pdf`，仅交付 `output/summary.md`。\n\n保存后从磁盘重新读取 `output/summary.md`。';
  assert.deepEqual(scan(delivery).gaps.map(g=>g.path),['manual.pdf']);
  assert.deepEqual(scan('Deliver `report.txt`. After saving, open `source.txt`.').gaps.map(g=>g.path),['source.txt']);
  assert.deepEqual(scan('Create `report.txt`. After saving, open `report.txt`.').guards,[]);
  assert.deepEqual(scan('保存后重新打开 `input.md`。').gaps.map(g=>g.path),['input.md']);
  assert.deepEqual(scan('新建 `report.md`。打开 `report.md`。').gaps.map(g=>g.path),['report.md']);
  assert.deepEqual(scan('读取 `input.md`。新建 `input.md`。').gaps.map(g=>g.path),['input.md']);
});

test('a missing dependency remains inspectable but cannot silently acquire a new version',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-missing-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const edits=[{path:path.join(root,'AGENTS.md'),after:'Read [guide](guide.md)'}];
  const guide=path.join(root,'guide.md');
  const {guards}=revisionDependencies(io,root,edits);
  const view=revisionView(io,root,edits,guards);
  assert.equal(view.file(guide).state,'missing');
  writeFileSync(guide,'new');
  assert.equal(view.file(guide).state,'missing');
  assert.throws(()=>revisionView(io,root,edits,guards),{code:'CHANGE_CONFLICT'});
});

test('task evidence is collected only for the selected fact sources',()=>{
  const files=collectFiles(io,scope.project);
  const calls:{hook?:string;operations:readonly string[]}[]=[];
  const agent:StaticWorkspaceAgent={...fixtureAgent([]),observe(_files,_scope,_hooks,_config,task) {
    calls.push(task);
    return [{kind:'hook',name:'Stop',declared:true,status:'active',evidence:[]},
      {kind:'hook',name:'SessionStart',declared:true,status:'disabled',evidence:[]},
      {kind:'policy',operation:'write',decision:'deny',evidence:[]},
      {kind:'policy',operation:'network',decision:'allow',evidence:[]}];
  }};
  const query={project:scope.project,task:{hook:'Stop',requiredOperation:'write'}};
  const permissions=observeAgent(files,scope,agent,query,[],new Set(['permissions'])).inputs;
  assert.equal(permissions.permissions.observations.length,1);
  assert.deepEqual(permissions.activation,[]);
  const activation=observeAgent(files,scope,agent,query,[],new Set(['activation'])).inputs;
  assert.equal(activation.activation.length,1);
  assert.deepEqual(activation.permissions.observations,[]);
  assert.deepEqual(calls,[{hook:undefined,operations:['write']},{hook:'Stop',operations:[]}]);
});

test('a binary task material is pinned without decoding and later edits invalidate it',t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-binary-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'manual.pdf');
  const storage={...io,readRegularBytes:(name:string)=>({bytes:readFileSync(name),mode:lstatSync(name).mode})};
  const edits=[{path:path.join(root,'AGENTS.md'),after:'Read [manual](manual.pdf)'}];
  writeFileSync(file,Buffer.from([37,80,68,70,255]));
  const {guards,gaps}=revisionDependencies(storage,root,edits);
  assert.deepEqual(gaps,[]);
  assert.equal(guards.length,1);
  assert.equal(revisionView(storage,root,edits,guards).file(file).text,undefined);
  writeFileSync(file,Buffer.from([37,80,68,70,254]));
  assert.throws(()=>revisionView(storage,root,edits,guards),{code:'CHANGE_CONFLICT'});
});
