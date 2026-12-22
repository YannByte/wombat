import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {inspect} from '../src/doctor.js';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import {updateInstalled} from '../src/update.js';

test('managed installation verifies and atomically selects a downloaded release', async t => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-update-test-'));
  try {
    const source = 'b'.repeat(40),
      sourceSha256 = 'c'.repeat(64),
      oldSha256 = 'd'.repeat(64),
      target = `${process.platform}-${process.arch}`;
    const install = path.join(root, 'install'),
      versions = path.join(install, 'versions'),
      oldId = `0.3.0-${source.slice(0, 12)}-${oldSha256.slice(0, 12)}`;
    const old = path.join(versions, oldId),
      entry = path.join(old, 'lib', 'wombat.js');
    mkdirSync(path.dirname(entry), { recursive: true });
    writeFileSync(entry, 'old');
    writeFileSync(
      path.join(old, 'release.json'),
      JSON.stringify({
        format: 1,
        version: '0.3.0',
        source,
        sourceSha256: oldSha256,
        target,
        runtime: { name: 'node', version: process.versions.node },
      }),
    );
    writeFileSync(path.join(install,'.managed-by-wombat'),'managed GitHub installation');
    writeFileSync(path.join(install, 'current.txt'), oldId + '\n');

    const stage = path.join(root, 'stage', 'wombat');
    mkdirSync(path.join(stage, 'runtime'), { recursive: true });
    mkdirSync(path.join(stage, 'lib'));
    writeFileSync(
      path.join(stage, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node'),
      'runtime',{mode:0o755},
    );
    writeFileSync(path.join(stage, 'lib', 'wombat.js'), 'new');
    writeFileSync(
      path.join(stage, 'release.json'),
      JSON.stringify({
        format: 1,
        version: '0.3.0',
        source,
        sourceSha256,
        target,
        runtime: { name: 'node', version: process.versions.node },
      }),
    );
    const releases = path.join(root, 'release');
    mkdirSync(releases);
    const archiveName = `wombat-${target}.tar.gz`,
      archive = path.join(releases, archiveName);
    const tar =
      process.platform === 'win32'
        ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
        : 'tar';
    execFileSync(tar, ['-czf', path.join('release', archiveName), '-C', 'stage', 'wombat'], {
      cwd: root,timeout:15000,
    });
    const body = readFileSync(archive),
      sha256 = createHash('sha256').update(body).digest('hex'),
      bytes = statSync(archive).size;
    writeFileSync(
      path.join(releases, 'release-set.json'),
      JSON.stringify({
        format: 1,
        version: '0.3.0',
        source,
        sourceSha256,
        assets: [{ target, archive: archiveName, sha256, bytes }],
      }),
    );
    writeFileSync(path.join(releases, 'SHA256SUMS'), `${sha256}  ${archiveName}\n`);
    const baseUrl = pathToFileURL(releases).href.replace(/\/$/, '');

    const setPath=path.join(releases,'release-set.json');
    const originalSet=readFileSync(setPath,'utf8');
    for(const invalid of [{target:'other'},{archive:'../escape.tar.gz'},{bytes:500*1024*1024}]){
      const set=JSON.parse(originalSet);
      Object.assign(set.assets[0],invalid);
      writeFileSync(setPath,JSON.stringify(set));
      await assert.rejects(updateInstalled({baseUrl,entryFile:entry}),{code:'UPDATE_INVALID_METADATA'});
      assert.equal(readFileSync(path.join(install,'current.txt'),'utf8').trim(),oldId);
    }
    writeFileSync(setPath,originalSet);
    fs.renameSync(archive,archive+'.offline');
    const checked = await updateInstalled({
      baseUrl,
      entryFile: entry,
      check: true,
    });
    assert.equal(checked.updated, false);
    assert.equal(checked.updateAvailable, true);
    assert.equal(readFileSync(path.join(install, 'current.txt'), 'utf8').trim(), oldId);
    // Even a correctly hashed archive cannot extract outside the payload.
    writeFileSync(path.join(root,'stage','unexpected'),'unrelated');
    execFileSync(tar,['-czf',archive,'-C','stage','wombat','unexpected'],{cwd:root,timeout:15000});
    const modified=readFileSync(archive);
    const hash=createHash('sha256').update(modified).digest('hex');
    const invalid=JSON.parse(originalSet);
    Object.assign(invalid.assets[0],{sha256:hash,bytes:modified.length});
    writeFileSync(setPath,JSON.stringify(invalid));
    writeFileSync(path.join(releases,'SHA256SUMS'),hash+'  '+archiveName+'\n');
    await assert.rejects(updateInstalled({baseUrl,entryFile:entry}),{code:'UPDATE_INVALID_ARCHIVE'});
    assert.equal(readFileSync(path.join(install,'current.txt'),'utf8').trim(),oldId);
    fs.renameSync(archive+'.offline',archive);
    const wrong = 'e'.repeat(64);
    writeFileSync(
      path.join(releases, 'release-set.json'),
      JSON.stringify({
        format: 1,
        version: '0.3.0',
        source,
        sourceSha256,
        assets: [{ target, archive: archiveName, sha256: wrong, bytes }],
      }),
    );
    writeFileSync(path.join(releases, 'SHA256SUMS'), `${wrong}  ${archiveName}\n`);
    await assert.rejects(updateInstalled({ baseUrl, entryFile: entry }), /checksum|校验和/i);
    assert.equal(readFileSync(path.join(install, 'current.txt'), 'utf8').trim(), oldId);
    writeFileSync(
      path.join(releases, 'release-set.json'),
      JSON.stringify({
        format: 1,
        version: '0.3.0',
        source,
        sourceSha256,
        assets: [{ target, archive: archiveName, sha256, bytes }],
      }),
    );
    writeFileSync(path.join(releases, 'SHA256SUMS'), `${sha256}  ${archiveName}\n`);
    writeFileSync(
      path.join(install, 'service-registration.json'),
      JSON.stringify({ version: 99, enabled: true }),
    );
    const pointer=path.join(install,'current.txt');
    const lock=path.join(install,'.update-lock');
    const options={baseUrl,entryFile:entry};
    assert.equal(inspect(entry,'0.3.0','').installation,'managed');
    await assert.rejects(updateInstalled({...options,signal:AbortSignal.abort()}),{code:'CANCELLED'});
    writeFileSync(pointer,'other');
    await assert.rejects(updateInstalled(options),{code:'UPDATE_NOT_CURRENT'});
    assert.equal(inspect(entry,'0.3.0','').installation,'unmanaged');
    writeFileSync(pointer,oldId);
    mkdirSync(lock);
    await assert.rejects(updateInstalled(options),{code:'UPDATE_BUSY'});
    fs.rmdirSync(lock);
    const rename=fs.renameSync;
    const hook=t.mock.method(fs,'renameSync',(from:string,to:string)=>{
      if(to===pointer)throw new Error('switch unavailable');
      return rename(from,to);
    });
    syncBuiltinESMExports();
    try{await assert.rejects(updateInstalled(options),{code:'UPDATE_SWITCH_FAILED'});}
    finally{hook.mock.restore();syncBuiltinESMExports();}
    assert.equal(readFileSync(pointer,'utf8'),oldId);
    assert.deepEqual(fs.readdirSync(versions),[oldId]);
    assert.equal(fs.readdirSync(install).some(name=>name.startsWith('.update-')),false);
    const selected=path.join(versions,'0.3.0-'+source.slice(0,12)+'-'+sourceSha256.slice(0,12));
    fs.cpSync(stage,selected,{recursive:true});
    const conflicting=path.join(selected,'lib','wombat.js');
    writeFileSync(conflicting,'bad');
    await assert.rejects(updateInstalled(options),{code:'UPDATE_INVALID_ARCHIVE'});
    assert.equal(readFileSync(pointer,'utf8'),oldId);
    writeFileSync(conflicting,'new');
    const unrelated=path.join(versions,'unmanaged');
    mkdirSync(unrelated);
    writeFileSync(path.join(unrelated,'keep'),'private');
    const obsolete=path.join(versions,oldId.replace('0.3.0','0.2.0'));
    fs.cpSync(old,obsolete,{recursive:true});
    const metadata=path.join(obsolete,'release.json');
    writeFileSync(metadata,readFileSync(metadata,'utf8').replace('0.3.0','0.2.0'));
    const remove=fs.rmSync;
    const cleanup=t.mock.method(fs,'rmSync',(file:string,opts:fs.RmOptions)=>{
      if(file===obsolete)throw new Error('busy');
      remove(file,opts);
    });
    syncBuiltinESMExports();
    const updated=await updateInstalled(options).finally(()=>{cleanup.mock.restore();syncBuiltinESMExports();});
    assert.equal(updated.cleanupPending,true);
    assert.equal(readFileSync(path.join(unrelated,'keep'),'utf8'),'private');
    assert.equal(readFileSync(entry,'utf8'),'old');
    const nextId = `0.3.0-${source.slice(0, 12)}-${sourceSha256.slice(0, 12)}`;
    assert.equal(updated.updated, true);
    assert.equal('serviceRestart' in updated, false);
    assert.equal(
      JSON.parse(readFileSync(path.join(install, 'service-registration.json'), 'utf8')).version,
      99,
    );
    assert.equal(readFileSync(path.join(install, 'current.txt'), 'utf8').trim(), nextId);
    assert.equal(readFileSync(path.join(versions, nextId, 'lib', 'wombat.js'), 'utf8'), 'new');
    const current = await updateInstalled({
      baseUrl,
      entryFile: path.join(versions, nextId, 'lib', 'wombat.js'),
      check: true,
    });
    assert.equal(current.updateAvailable, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('metadata checks cancel oversized streams before buffering their complete bodies', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wombat-update-metadata-'));
  const originalFetch = globalThis.fetch;
  try {
    const source = 'b'.repeat(40),
      sourceSha256 = 'c'.repeat(64),
      target = `${process.platform}-${process.arch}`;
    const id = `0.3.0-${source.slice(0, 12)}-${sourceSha256.slice(0, 12)}`,
      install = path.join(root, 'install'),
      old = path.join(install, 'versions', id);
    const entry = path.join(old, 'lib/wombat.js');
    mkdirSync(path.dirname(entry), { recursive: true });
    writeFileSync(entry, 'synthetic');
    writeFileSync(
      path.join(old, 'release.json'),
      JSON.stringify({
        format: 1,
        version: '0.3.0',
        source,
        sourceSha256,
        target,
        runtime: { name: 'node', version: process.versions.node },
      }),
    );
    writeFileSync(path.join(install,'.managed-by-wombat'),'managed GitHub installation');
    writeFileSync(path.join(install, 'current.txt'), id + '\n');
    const metadata = JSON.stringify({
      format: 1,
      version: '0.3.0',
      source,
      sourceSha256,
      assets: [
        {
          target,
          archive: `wombat-${target}.tar.gz`,
          sha256: 'a'.repeat(64),
          bytes: 100,
        },
      ],
    });
    const limit = 4 * 1024 * 1024,
      baseUrl = 'https://synthetic.invalid';
    for (const size of [metadata.length, limit]) {
      globalThis.fetch = async () => new Response(metadata.padEnd(size, ' '));
      assert.equal(
        (await updateInstalled({ entryFile: entry, baseUrl, check: true })).updateAvailable,
        false,
      );
    }
    for (const contentLength of [undefined, '1']) {
      let produced = 0,
        cancelled = false;
      globalThis.fetch = async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              if (produced === 2 * limit) {
                controller.close();
                return;
              }
              produced += 65536;
              controller.enqueue(new Uint8Array(65536));
            },
            cancel() {
              cancelled = true;
            },
          }),
          {
            headers: contentLength ? { 'Content-Length': contentLength } : undefined,
          },
        );
      await assert.rejects(
        updateInstalled({ entryFile: entry, baseUrl, check: true }),
        {code:'UPDATE_DOWNLOAD_TOO_LARGE'},
      );
      assert.ok(produced < 2 * limit, 'The complete oversized response must not be consumed');
      assert.equal(cancelled, true);
    }
    let cancelled = false;
    globalThis.fetch = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(limit + 1));
          },
          cancel() {
            cancelled = true;
          },
        }),
      );
    await assert.rejects(
      updateInstalled({ entryFile: entry, baseUrl, check: true }),
      {code:'UPDATE_DOWNLOAD_TOO_LARGE'},
    );
    assert.equal(cancelled, true);
    const releases = path.join(root, 'release');
    mkdirSync(releases);
    writeFileSync(path.join(releases, 'release-set.json'), metadata.padEnd(limit + 1, ' '));
    await assert.rejects(
      updateInstalled({
        entryFile: entry,
        baseUrl: pathToFileURL(releases).href,
        check: true,
      }),
      {code:'UPDATE_DOWNLOAD_TOO_LARGE'},
    );
    assert.equal(readFileSync(path.join(install, 'current.txt'), 'utf8').trim(), id);
  } finally {
    globalThis.fetch = originalFetch;
    rmSync(root, { recursive: true, force: true });
  }
});
