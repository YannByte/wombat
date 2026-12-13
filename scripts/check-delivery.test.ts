import { workspacePackages } from './workspace-packages.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { deliveryErrors } from './check-delivery.ts';

test('delivery checks Skill references and rejects removed hosts and extra Skills', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-delivery-'));
  try {
    for (const name of [...workspacePackages,'plugin']) mkdirSync(path.join(root,name),{recursive:true});
    for (const file of ['package.json',...workspacePackages.map(name=>name+'/package.json')]) writeFileSync(path.join(root,file),'{}');
    const metadata = path.join(root,'plugin/package.json');
    writeFileSync(metadata,JSON.stringify({skills:['wombat']}));
    const refs=path.join(root,'plugin/skills/wombat/references');mkdirSync(refs,{recursive:true});
    for(const name of ['compare','apply'])writeFileSync(path.join(refs,name+'.md'),'# Task\n');
    const main=path.join(root,'plugin/skills/wombat/SKILL.md');
    const body=['compare','apply'].map(n=>`[${n}](references/${n}.md)`).join('\n');writeFileSync(main,body);
    assert.deepEqual(deliveryErrors(root),[]);
    writeFileSync(path.join(refs,'extra.md'),'# Extra\n');
    assert.match(deliveryErrors(root).join('\n'),/link directly/);rmSync(path.join(refs,'extra.md'));
    writeFileSync(main,body+'\n[compare](references/compare.md)');assert.match(deliveryErrors(root).join('\n'),/link directly/);writeFileSync(main,body);
    writeFileSync(main,body+'\n[missing](references/missing.md)');assert.match(deliveryErrors(root).join('\n'),/link directly/);writeFileSync(main,body);
    mkdirSync(path.join(root,'web'));
    assert.match(deliveryErrors(root).join('\n'),/Removed delivery surface/);
    rmSync(path.join(root,'web'),{recursive:true});
    writeFileSync(path.join(root,'plugins/workspace/package.json'),JSON.stringify({exports:{'./http':'./http.js'}}));
    assert.match(deliveryErrors(root).join('\n'),/removed host dependency/);
    writeFileSync(path.join(root,'plugins/workspace/package.json'),'{}');
    mkdirSync(path.join(root,'plugin/hooks'));
    assert.match(deliveryErrors(root).join('\n'),/plugin\/hooks/);
    rmSync(path.join(root,'plugin/hooks'),{recursive:true});
    assert.deepEqual(deliveryErrors(root),[]);
    writeFileSync(metadata,JSON.stringify({skills:['wombat','another']}));
    assert.match(deliveryErrors(root).join('\n'),/exactly one/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
