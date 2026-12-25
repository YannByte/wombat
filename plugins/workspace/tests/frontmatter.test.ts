import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extractYamlFrontmatter} from '../src/domain/frontmatter.js';

test('Skill metadata and body share one parser',()=>{
  const fm = extractYamlFrontmatter('---\nname: demo\ndescription: hi\n---\nbody\n');
  assert.equal(fm.present && fm.valid, true);
  if (fm.present && fm.valid) {
    assert.deepEqual(fm.data, { name: 'demo', description: 'hi' });
    assert.equal(fm.body, 'body\n');
  }
});
