import {spawnProductCli,type CliInput} from './cli-invocation.ts';
/** Extract and exercise the exact GitHub Release archive for the current platform. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {hashFile, inventory} from './artifact-files.ts';
import {releaseNodeVersion, type GitHubReleaseSet} from './github-release.ts';
import {nodeRuntimeBinary} from './native-platforms.ts';
import {toolCommand} from './run-tool.ts';
import {prepareFirstInstall} from './first-install-state.ts';
import {installSourceArgs} from './release-installation.ts';

const {values} = parseArgs({args: process.argv.slice(2).filter(arg => arg !== '--'), options: {set: {type: 'string'}}});
assert(values.set, '--set is required');
const setFile = path.resolve(values.set);
const set: GitHubReleaseSet = JSON.parse(readFileSync(setFile, 'utf8'));
assert.equal(set.format, 1);
assert.equal(set.assets.length, set.targets.length);
const target = process.platform + '-' + process.arch;
const asset = set.assets.find(item => item.target === target);
assert(asset, `Release set does not contain ${target}`);
for (const item of set.assets) {
  assert.equal(path.basename(item.archive), item.archive);
  const archive = path.join(path.dirname(setFile), item.archive);
  assert.equal(hashFile(archive), item.sha256, `Archive hash mismatch: ${item.archive}`);
}

const scratch = mkdtempSync(path.join(os.tmpdir(), 'wombat-github-release-'));

const stage = (name: string) => console.log(`Release archive verification: ${name}`);
try {
  stage('first-install preparation');
  const prefix = path.join(scratch, 'first-install-prefix');
  const dataHome = path.join(scratch, 'data');
  const preparation = prepareFirstInstall(scratch, [prefix, dataHome]);
  const installEnv: NodeJS.ProcessEnv = {
    ...process.env, WOMBAT_DATA_HOME: dataHome,
    CODEX_HOME: path.join(scratch, 'source'), NO_COLOR: '1',
  };
  delete installEnv.NODE_OPTIONS; delete installEnv.NODE_PATH;
  delete installEnv.WOMBAT_INSTALL_ROOT; delete installEnv.WOMBAT_ENDPOINT_FILE;
  stage('archive identity and metadata');
  const releaseDirectory = path.dirname(setFile);
  const unpackedAt = performance.now();
  // The real installer validates and extracts the payload below. Read only metadata here.
  const unpack = spawnSync(...toolCommand('tar', ['-xOzf', asset.archive, 'wombat/release.json']), {cwd: releaseDirectory, encoding: 'utf8', timeout: 120_000, maxBuffer: 64*1024});
  assert.ifError(unpack.error); assert.equal(unpack.status, 0, unpack.stderr);
  const metadataReadMs = Math.round(performance.now() - unpackedAt);
  const release = JSON.parse(unpack.stdout);
  assert.deepEqual({version: release.version, source: release.source, sourceSha256: release.sourceSha256, target: release.target, runtime: release.runtime},
    {version: set.version, source: set.source, sourceSha256: set.sourceSha256, target, runtime: {name: 'node', version: releaseNodeVersion}});
  stage('candidate first installation');
  const installAt = performance.now();
  const firstInstall = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.resolve('scripts/install/install.ps1'),
      '-Prefix', prefix, '-NoModifyPath', ...installSourceArgs(set.version, pathToFileURL(releaseDirectory).href, false, true)],
      {env: installEnv, encoding: 'utf8', timeout: 300_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true})
    : spawnSync('sh', [path.resolve('scripts/install/install.sh'), '--prefix', prefix, '--no-modify-path',
      ...installSourceArgs(set.version, pathToFileURL(releaseDirectory).href, false, false)],
      {env: installEnv, encoding: 'utf8', timeout: 300_000, maxBuffer: 8 * 1024 * 1024});
  assert.ifError(firstInstall.error); assert.equal(firstInstall.status, 0, firstInstall.stderr + firstInstall.stdout);
  const firstInstallMs = Math.round(performance.now() - installAt);
  const managedRoot = path.join(prefix, 'lib', 'wombat');
  assert(!existsSync(path.join(managedRoot, 'service-registration.json')), 'First-install fixture registered a native service');
  const currentId = readFileSync(path.join(managedRoot, 'current.txt'), 'utf8').trim();
  assert.deepEqual(readdirSync(path.join(managedRoot, 'versions')), [currentId], 'First install contains historical versions');
  const installed = path.join(managedRoot, 'versions', currentId);
  assert.deepEqual(JSON.parse(readFileSync(path.join(installed, 'release.json'), 'utf8')), release);
  const cli = path.join(installed, 'lib', 'wombat.js');
  const runtime = path.join(installed, 'runtime', nodeRuntimeBinary(target));
  const launcher = path.join(prefix, 'bin', process.platform === 'win32' ? 'wombat.cmd' : 'wombat');
  assert(existsSync(cli)); assert(existsSync(runtime)); assert(existsSync(launcher));

  stage('offline installation checks and Harness schema discovery');
  const env: NodeJS.ProcessEnv = {...installEnv, PATH: ''};
  const run = (program: string, args: string[], status = 0, runEnv = env) => {
    const result = spawnSync(program, args, {cwd: scratch, env: runEnv, encoding: 'utf8', timeout: 120_000, maxBuffer: 8 * 1024 * 1024,
      windowsVerbatimArguments: process.platform === 'win32' && /cmd\.exe$/i.test(program)});
    assert.ifError(result.error); assert.equal(result.status, status, result.stderr + result.stdout); return result.stdout;
  };
  const query = (args: CliInput, status = 0) => {const r=spawnProductCli(cli,Array.isArray(args)?[...args,'--json']:args,{cwd:scratch,env,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024},[],runtime);assert.ifError(r.error);assert.equal(r.status,status,r.stdout+r.stderr);return JSON.parse(r.stdout);};
  assert.equal(query(['--version']).version, set.version);
  const doctorDataBefore = existsSync(dataHome) ? inventory(dataHome) : [];
  const emptyPathDoctor = query(["system", "doctor"], 1);
  assert.equal(emptyPathDoctor.installationChecks.find((check: {id: string}) => check.id === 'path')?.status, 'fail');
  const doctor = JSON.parse(run(runtime, [cli, 'system','doctor', '--json'], 2, {...env, PATH: path.join(prefix, 'bin')}));
  assert.equal(doctor.runtimeVersion, set.version);
  assert.equal(doctor.discovery.status, 'unavailable');
  assert(doctor.errorCodes.includes('CODEX_UNAVAILABLE'));
  assert.equal(doctor.installationChecks.find((check: {id: string}) => check.id === 'installation')?.status, 'pass');
  assert.equal(doctor.installationChecks.find((check: {id: string}) => check.id === 'path')?.status, 'pass');
  assert.equal(doctor.installationChecks.find((check: {id: string}) => check.id === 'runtime')?.status, 'pass');
  assert.equal(existsSync(env.CODEX_HOME!), false, 'Doctor created the missing source directory');
  assert.deepEqual(existsSync(dataHome) ? inventory(dataHome) : [], doctorDataBefore, 'Doctor changed product data');


  assert.deepEqual(query(['system', 'api']).methods, ['harness']);
  const harness = query(['system', 'api', 'harness', '--output-schema']);
  assert.ok(harness.inputSchema && harness.outputSchema);
  assert.equal(query(['usage'], 1).error.code, 'INVALID_ARGUMENT');
  assert.equal(query({method:'harness',params:{action:'change_review',changeId:'invalid'}},1).error.code, 'INVALID_ARGUMENT');
  assert.deepEqual(existsSync(dataHome) ? inventory(dataHome) : [], doctorDataBefore, 'Read-only commands changed product data');

  const workspace = path.join(realpathSync(scratch), 'workspace');
  mkdirSync(workspace);
  const instructions = path.join(workspace, 'AGENTS.md');
  writeFileSync(instructions, '# Release\n\n1. Run `pnpm run verify:installation`.\n');
  writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({ scripts: { 'verify:install': 'echo verified' } }));
  const check = query({ method: 'harness', params: { action: 'check', project: workspace, rules: ['workflow.entry'] } });
  assert.equal(check.findings[0].status, 'issue');
  const repair=query({method:'harness',params:{action:'improvement_repair',project:workspace,
    checkId:check.checkId,findingId:check.findings[0].id}});
  assert.equal(repair.reason,'RECHECK_PASSED');
  const change = query({ method: 'harness', params: { action: 'change_review', ...repair.candidates[0] } });
  const applied = query({ method: 'harness', params: { action: 'change_apply', changeId: change.changeId, revision: change.revision, activationVersion: change.activationVersion } });
  assert.equal(applied.status, 'waiting');
  assert.equal(applied.next.operation, 'system.approve');
  const candidate = query({ method: 'harness', params: { action: 'check', project: workspace,
    candidate: {changeId:change.changeId,revision:change.revision}, rules: ['workflow.entry'] } });
  // The default summary omits passed findings. Check the exact candidate
  // through the installed CLI and reject an empty or inconclusive result.
  assert.equal(candidate.summary.totals.issue, 0, 'Candidate still has an issue');
  assert.equal(candidate.summary.totals.unconfirmed, 0, 'Candidate check is inconclusive');
  const verified = query({ method: 'harness', params: { action: 'check_findings', project: workspace,
    checkId: candidate.checkId, rule: 'workflow.entry', status: 'passed' } });
  assert.equal(verified.checkId, candidate.checkId);
  assert.equal(verified.findings[0]?.rule, 'workflow.entry', 'Missing successful workflow entry check');
  assert.equal(verified.findings[0].status, 'passed');
  assert.match(readFileSync(instructions, 'utf8'), /verify:installation/);

  if (process.platform === 'win32') {
    const command = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe');
    assert.equal(JSON.parse(run(command, ['/d', '/s', '/c', `""${launcher}" --version --json"`])).version, set.version);
  } else assert.equal(JSON.parse(run(launcher, ['--version', '--json'])).version, set.version);

  console.log(JSON.stringify({version: set.version, source: set.source, target, runtime: run(runtime, ['--version']).trim(),
    archive: asset.archive, archiveBytes: asset.bytes, installedBytes: inventory(installed).reduce((total, file) => total + file.size, 0),
    metadataReadMs, firstInstallMs, preparation, firstInstall: true, launcher: true, emptyAppPath: true, harnessSchema: true, cliOnly: true}));
} finally {
  rmSync(scratch, {recursive: true, force: true, maxRetries: 20, retryDelay: 500});
}
