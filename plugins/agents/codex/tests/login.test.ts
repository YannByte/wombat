import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readlinkSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {bootstrap,desktopCodex,loginMode} from '../src/login.js';

test('only the native desktop executable may request a local login reference',async t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'codex-login-')));
  const env=process.env;
  process.env={...env,CODEX_HOME:root};
  delete process.env.OPENAI_API_KEY;
  delete process.env.CODEX_API_KEY;
  t.after(()=>{process.env=env;rmSync(root,{force:true,recursive:true});});
  const codexHome=path.join(root,'isolated'),cwd=path.join(root,'task');
  mkdirSync(codexHome);
  mkdirSync(cwd);
  if(process.platform==='darwin') assert.equal(loginMode(desktopCodex),'signed_out');
  writeFileSync(path.join(root,'auth.json'),'{}',{mode:0o600});
  const options={codexHome,cwd,codexBinaryPath:path.join(root,'codex')};
  assert.equal(loginMode(options.codexBinaryPath),'unknown');
  assert.equal(await bootstrap(options),undefined);
  process.env.CODEX_API_KEY='fixture';
  assert.equal(loginMode(desktopCodex),'api_key');
  assert.equal(await bootstrap({...options,codexBinaryPath:desktopCodex}),undefined);
  assert.equal(existsSync(path.join(codexHome,'auth.json')),false);
});

test('native login requires separate directories and detaches only the temporary reference',
  {skip:process.platform!=='darwin'||!existsSync(desktopCodex)},async t=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'codex-login-')));
  const env=process.env;
  process.env={...env,CODEX_HOME:root};
  delete process.env.OPENAI_API_KEY;
  delete process.env.CODEX_API_KEY;
  t.after(()=>{process.env=env;rmSync(root,{force:true,recursive:true});});
  const codexHome=path.join(root,'isolated');
  mkdirSync(codexHome);
  writeFileSync(path.join(root,'auth.json'),'{}',{mode:0o600});
  await assert.rejects(bootstrap({codexHome,cwd:root,codexBinaryPath:desktopCodex}),{code:'ISOLATION_UNCONFIRMED'});
  const link=path.join(codexHome,'auth.json');
  assert.equal(existsSync(link),false);
  const cwd=path.join(root,'workspace');
  mkdirSync(cwd);
  const login=await bootstrap({codexHome,cwd,codexBinaryPath:desktopCodex});
  assert.ok(login);
  try {
    assert.equal(readlinkSync(link),path.join(root,'auth.json'));
    assert.equal(login.policy.match(/\(with no-sandbox\)/g)?.length,1);
    assert.ok(login.policy.includes('(literal "/usr/bin/sandbox-exec") (with no-sandbox)'));
  } finally { login.cleanup(); }
  assert.equal(existsSync(link),false);
  assert.ok(existsSync(path.join(root,'auth.json')));
});
