import { workspacePackages } from './workspace-packages.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import { deliveryErrors } from './check-delivery.ts';

test('CLI-only delivery rejects additional product entry points', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-delivery-'));
  try {
    for (const name of workspacePackages) mkdirSync(path.join(root,name),{recursive:true});
    for (const file of ['package.json',...workspacePackages.map(name=>name+'/package.json')]) writeFileSync(path.join(root,file),'{}');
    assert.deepEqual(deliveryErrors(root),[]);
    mkdirSync(path.join(root,'web'));
    assert.match(deliveryErrors(root).join('\n'),/Removed delivery surface/);
    rmSync(path.join(root,'web'),{recursive:true});
    writeFileSync(path.join(root,'plugins/workspace/package.json'),JSON.stringify({exports:{'./http':'./http.js'}}));
    assert.match(deliveryErrors(root).join('\n'),/removed host dependency/);
    writeFileSync(path.join(root,'plugins/workspace/package.json'),'{}');
    for (const dir of ['apps/wombat','runtime','protocol']) {
      mkdirSync(path.join(root,dir),{recursive:true});
      const manifest=path.join(root,dir,'package.json');
      writeFileSync(manifest,'{}');
      assert.deepEqual(deliveryErrors(root),['Removed delivery surface: '+dir+'/package.json']);
      rmSync(manifest);
    }
    for (const entry of ['plugin', 'apps/codex-plugin']) {
      mkdirSync(path.join(root, entry),{recursive:true});
      assert.ok(deliveryErrors(root).includes('Removed delivery surface: ' + entry));
      rmSync(path.join(root, entry), {recursive:true});
    }
  } finally { rmSync(root,{recursive:true,force:true}); }
});
