import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inLanguage} from '../src/copy/index.js';
import {renderDiagnosis} from '../src/render/diagnose.js';
import {example,scenarios} from './examples.js';

for(const scenario of scenarios)test('presentation preserves diagnosis facts and next steps: '+scenario,async()=>{
  const input=example(scenario);
  const original=structuredClone(input);
  const [zh,en]=await Promise.all((['zh','en'] as const).map(lang=>inLanguage(lang,async()=>{
    await new Promise(resolve=>setImmediate(resolve));
    const report=renderDiagnosis(input,true,process.cwd());
    const text=renderDiagnosis(input,false,process.cwd());
    assert.ok(typeof report!=='string'&&typeof text==='string');
    assert.ok(text.includes(report.summary));
    if(lang==='en')assert.doesNotMatch(text,/\b1 (?:issues|tasks|trials|sessions|retries)\b/);
    if(input.issues.length)assert.match(text,/npm test/);
    return report;
  })));
  assert.notEqual(zh.summary,en.summary);
  assert.deepEqual(zh.data,en.data);
  assert.deepEqual(zh.next,en.next);
  assert.deepEqual(input,original);
});

test('source parameters are not interpreted as templates',()=>{
  const value=example('mixed');
  value.issues[0].verificationAction='test {action} {count}';
  assert.match(String(inLanguage('zh',()=>renderDiagnosis(value,false,process.cwd()))),/test \{action\} \{count\}/);
});
