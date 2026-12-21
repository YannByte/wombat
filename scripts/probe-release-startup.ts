/** Foreground capability discovery must not touch sources or open a listener. */
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const temporary=mkdtempSync(path.join(os.tmpdir(),'wombat-release-probe-'));
try {
 const data=path.join(temporary,'data');
 const env={...process.env,WOMBAT_DATA_HOME:data,CODEX_HOME:path.join(temporary,'missing-source-must-not-be-scanned')};
 const result=spawnSync(process.execPath,[path.join(root,'dist/wombat.js'),'--help','--json'],{cwd:temporary,env,encoding:'utf8',timeout:15000,maxBuffer:8*1024*1024});
 assert.ifError(result.error);assert.equal(result.status,0,result.stdout+result.stderr);
 assert.equal(result.stderr,'');assert.equal(result.stdout.trim().split('\n').length,1);
 const help=JSON.parse(result.stdout);
 assert.ok(['compare','case','suite','lesson','diagnose'].every(name=>help.commands.includes(name)));
 assert.equal(existsSync(data),false,'help must not create product data');
 console.log(`Foreground startup probe passed on ${process.platform}/${process.arch} without scanning sources.`);
}finally{rmSync(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
