import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizeTree,treeEdit} from '../src/services/component-tree.js';
import {workspaceLayout} from '../src/domain/workspace-target.js';

const layout=workspaceLayout([
  {product:'first',instructionTarget:'AGENTS.md',skillDirectories:['.agents/skills']},
  {product:'second',instructionTarget:'ENTRY.md',skillDirectories:['.second/skills']},
]);
const manifest='.agents/skills/monthly/SKILL.md';
const helper='.agents/skills/monthly/scripts/check.py';
const tree=['AGENTS.md',manifest,helper].map((path,i)=>({
  path,before:i?null:'Use monthly',...layout.component('first',path)!,
}));
const skill={path:manifest,content:'---\nname: monthly\ndescription: Check a report\n---\nRun python3 '+helper};
const script={path:helper,content:'print(1)'};
const entry=tree[0].before!;

test('component paths are specific to the executor and do not open other settings',()=>{
  assert.ok(layout.component('first',manifest));
  assert.equal(layout.component('second',manifest),undefined);
  for (const name of ['.agents/config.toml','.agents/skills/monthly/.env','scripts/../secret.py',
    'scripts/.hidden.py','ENTRY.md','/AGENTS.md','node_modules/AGENTS.md'])
    assert.equal(layout.component('first',name),undefined);
});

test('a pinned helper is readable without granting a companion edit',()=>{
  const files=tree.slice(0,2);
  assert.throws(()=>normalizeTree(files,[],entry,[skill]),{code:'INVALID_ARGUMENT'});
  const frozen=[{path:'/project/'+helper,sha256:'1'.repeat(64)}];
  const edit=treeEdit('/project',files,entry,[skill],frozen);
  assert.deepEqual(edit.additionalFiles.map(f=>f.path),['/project/'+manifest]);
  assert.deepEqual(edit.guards[0],frozen[0]);
  assert.throws(()=>normalizeTree(files,[],entry,[script],[helper]),{code:'INVALID_ARGUMENT'});
});

test('Skill helpers use the declared project directory and cannot substitute a root file',()=>{
  const files=tree.slice(0,2);
  const updated={...skill,content:skill.content.split('Run python')[0]+'请在 `app/` 目录执行 `python scripts/check.py`。'};
  normalizeTree(files,[],entry,[updated],['app/scripts/check.py']);
  assert.throws(()=>normalizeTree(files,[],entry,[updated],['scripts/check.py']),{code:'INVALID_ARGUMENT'});
});

test('Python syntax checks apply only to Python helpers in the candidate tree',()=>{
  const checked:string[]=[];
  const agent=workspaceLayout([{product:'first',instructionTarget:'AGENTS.md',skillDirectories:['.agents/skills'],
    pythonSyntax:text=>{checked.push(text);return true;}}]);
  const files=tree.map(file=>({...file,...agent.component('first',file.path)!}));
  normalizeTree(files.slice(0,2),[],entry,[skill],[helper]);
  assert.deepEqual(checked,[]);
  normalizeTree(files,[],entry,[skill,script]);
  assert.deepEqual(checked,[script.content]);
});

test('validate the complete tree including inherited dependencies and reject ambiguous edits',()=>{
  const checked=normalizeTree(tree,[skill,script],entry,[{...script,content:'print(2)'}]);
  assert.deepEqual(checked.skills,[{name:'monthly',description:'Check a report',path:manifest}]);
  assert.equal(checked.files[2].content,'print(2)');
  for (const edits of [[skill],[script],[skill,script,script],[script,{...skill,content:'No metadata'}],
    [{...skill,content:skill.content.replace('monthly','daily')},script],[{path:'AGENTS.md',content:'x'}],
    [skill,{...script,content:' '}],[skill,{...script,content:'a\0b'}],[{...script,path:'scripts/other.py'}]])
    assert.throws(()=>normalizeTree(tree,[],entry,edits),{code:'INVALID_ARGUMENT'});
});

test('companion-only changes guard the unchanged entry instead of rewriting it',()=>{
  const edit=treeEdit('/project',tree,entry,[skill,script]);
  assert.deepEqual(edit.additionalFiles.map(f=>f.path),['/project/'+manifest,'/project/'+helper]);
  assert.equal(edit.guards.length,1);
  assert.equal(edit.guards[0].path,'/project/AGENTS.md');
  assert.match(edit.guards[0].sha256!,/^[a-f0-9]{64}$/);
});
