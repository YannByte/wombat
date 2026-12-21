import test from 'node:test';
import assert from 'node:assert/strict';
import {retainedEdit} from '../src/services/retained.js';

test('compositions can cite only changed text preserved on the same path',()=>{
  const file=(content:string,path='AGENTS.md')=>[{path,content}];
  const base=file('Run tests');
  const parent=file('Run tests\nCheck coverage');
  assert.ok(retainedEdit(base,parent,file('Run tests\nCheck coverage\nReport failures')));
  assert.ok(!retainedEdit(base,parent,file('Run tests\nReport failures')));
  assert.ok(!retainedEdit(base,parent,file('Run tests\nCheck coverage','OTHER.md')));
  assert.ok(retainedEdit(parent,base,file('Run tests\nReport failures')));
  assert.ok(!retainedEdit(parent,parent,base));
});
