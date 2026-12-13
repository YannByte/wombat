import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {collectFiles} from '@wombat/workspace';
import {claudeCodePlugin} from '../src/claude-code/plugin.js';

test('Claude Code resolves relative imports from each source and flags cycles and scope escapes',()=>{
  const project=path.resolve('/project');
  const entry=path.join(project,'CLAUDE.md'),guide=path.join(project,'rules','guide.md');
  const unexpected=():never=>assert.fail('Only the overlay should be read');
  const files=collectFiles({stat:unexpected,canonical:unexpected,entries:unexpected,readRegular:unexpected},
    project,undefined,new Map([[entry,'@./rules/guide.md\n@../outside.md'],[guide,'@../CLAUDE.md']]));
  const {entries,resolve}=claudeCodePlugin.layout.imports;
  assert.ok(entries.includes('CLAUDE.md'));
  const {facts,sources}=resolve(files,project,[files.file(entry)]);
  assert.deepEqual(sources.map(item=>item.source),[entry,guide]);
  assert.deepEqual(facts.map(item=>[item.from,item.target?.source,item.state]),[
    [entry,guide,'present'],[guide,entry,'invalid'],[entry,undefined,'unknown'],
  ]);
});
