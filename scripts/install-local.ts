/** Build both local archives and install the requested entries without using GitHub. */
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {hashFile} from './artifact-files.ts';
import {buildRevision} from './build.ts';
import {checkBuild} from './build-identity.ts';
import {allArchives, codexArchive, releaseArchive, type GitHubReleaseSet} from './github-release.ts';
import {currentNativeTarget, resolveNodeRuntimeLicense, type NativeTarget} from './native-platforms.ts';
import {installSourceArgs} from './release-installation.ts';
import {releaseVersion} from './release-version.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = path.join(root, 'dist/github');
const read = (file: string) => readFileSync(file, 'utf8').trim();

export function localOptions(args: string[]) {
  const {values} = parseArgs({args: args[0] === '--' ? args.slice(1) : args, options: {
    prefix: {type: 'string'}, target: {type: 'string', default: 'both'}, 'runtime-license': {type: 'string'},
  }});
  const target = values.target;
  if (target !== 'both' && target !== 'cli' && target !== 'codex') throw Error('Use --target both, cli or codex');
  const prefix = values.prefix ?? process.env.WOMBAT_INSTALL_PREFIX ?? path.join(homedir(), '.local');
  if (!path.isAbsolute(prefix)) throw Error('Use an absolute --prefix');
  return {prefix, target, license: values['runtime-license']};
}

// Some Node distributions omit LICENSE. Reuse a managed copy only for the identical executable.
export function previousLicense(prefix: string, executable: string) {
  const managed = path.join(prefix, 'lib/wombat');
  const pointer = path.join(managed, 'current.txt');
  if (!existsSync(path.join(managed, '.managed-by-wombat')) || !existsSync(pointer)) return;
  const id = read(pointer);
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]{0,127}$/.test(id)) return;
  const payload = path.join(managed, 'versions', id);
  const node = path.join(payload, 'runtime/node');
  const notice = path.join(payload, 'lib/licenses/node-runtime.txt');
  if (existsSync(notice) && existsSync(node) && hashFile(node) === hashFile(executable)) return notice;
}

export function checkCandidate(set: GitHubReleaseSet, target: NativeTarget, version: string, revision: string | null,
  fingerprint: string, folder: string) {
  if (!revision || set.format !== 1 || set.candidateOnly !== true || set.version !== version ||
    set.source !== revision || set.sourceSha256 !== fingerprint || set.targets.length !== 1 || set.targets[0] !== target ||
    set.assets.length !== 1 || set.assets[0].archive !== releaseArchive(target) ||
    set.codex.length !== 1 || set.codex[0].archive !== codexArchive(target))
    throw Error('Local candidate does not match this build');
  for (const item of allArchives(set)) {
    if (item.target !== target || hashFile(path.join(folder, item.archive)) !== item.sha256)
      throw Error('Local archive mismatch: ' + item.archive);
  }
}

function main() {
  const {prefix, target, license} = localOptions(process.argv.slice(2));
  const platform = currentNativeTarget();
  const version = releaseVersion(root);
  const run = (program: string, args: string[], timeout = 300_000) =>
    execFileSync(program, args, {cwd: root, stdio: 'inherit', timeout});
  if (target !== 'cli') execFileSync('codex', ['plugin', 'marketplace', 'add', '--help'],
    {cwd: root, stdio: 'ignore', timeout: 15_000});
  const notice = resolveNodeRuntimeLicense(license ?? process.env.WOMBAT_NODE_RUNTIME_LICENSE ??
    previousLicense(prefix, process.execPath));
  run('corepack', ['pnpm', 'release:verify-install', '--', '--runtime-license', notice], 3_600_000);
  checkBuild(root);
  const set: GitHubReleaseSet = JSON.parse(read(path.join(directory, 'release-set.json')));
  const receipt = JSON.parse(read(path.join(root, 'dist/build.json')));
  checkCandidate(set, platform, version, buildRevision(root), receipt.sourceSha256, directory);
  const args = ['scripts/install/install.sh', '--prefix', prefix, '--no-modify-path',
    ...installSourceArgs(version, pathToFileURL(directory).href, false)];
  if (target !== 'cli') run('sh', [...args, '--codex']);
  if (target !== 'codex') run('sh', args);
  console.log(`Local installation complete (${target}): ${version} / ${platform} / ${set.sourceSha256.slice(0, 12)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); }
  catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}
