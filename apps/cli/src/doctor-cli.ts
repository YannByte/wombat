import {parseOptions} from './human-input.js';
import {writeHelp} from './help.js';
import {accessSync, constants, existsSync, readFileSync, statSync} from 'node:fs';
import path from 'node:path';
import {CoreError} from '@wombat/protocol';
import {t} from '@wombat/protocol/locale';
import packageMetadata from '../package.json' with {type: 'json'};
import type { DoctorResult } from '@wombat/protocol';

type DoctorCheck = DoctorResult['checks'][number];
type DoctorStatus = DoctorResult['status'];

function commandOnPath(name: string, envPath: string): string | undefined {
  const names = process.platform === 'win32' ? [`${name}.cmd`, `${name}.exe`, name] : [name];
  for (const directory of envPath.split(path.delimiter).filter(Boolean)) for (const candidate of names) {
    const file = path.join(directory, candidate);
    try {
      if (!statSync(file).isFile()) continue;
      if (process.platform !== 'win32') accessSync(file, constants.X_OK);
      return path.resolve(file);
    } catch {
      // Keep searching when a matching file cannot be executed.
    }
  }
  return undefined;
}
function resultStatus(checks: DoctorCheck[]): DoctorStatus {
  return checks.some(check => check.status === 'fail') ? 'fail' : checks.some(check => check.status === 'warning') ? 'warning' : 'pass';
}

export function parseDoctorArgs(argv: string[]) {
  const p=parseOptions(argv,[]);
  if(p.positionals.length)throw new CoreError('INVALID_ARGUMENT',t('cli.doctor.invalid',{value:p.positionals[0]}));
  return {json:p.json,help:p.help};
}

export function collectDoctor(options: {entryFile?: string; env?: NodeJS.ProcessEnv} = {}): DoctorResult {
  const env = options.env ?? process.env, checks: DoctorCheck[] = [];
  const entryFile = path.resolve(options.entryFile ?? process.argv[1] ?? '');
  const payload = path.dirname(path.dirname(entryFile));
  const releaseFile = path.join(payload, 'release.json');
  let managedRoot: string | undefined;
  if (existsSync(releaseFile)) {
    try {
      const release = JSON.parse(readFileSync(releaseFile, 'utf8')) as {version?: unknown};
      const versions = path.dirname(payload), root = path.dirname(versions), pointer = path.join(root, 'current.txt');
      if (path.basename(versions) === 'versions' && existsSync(pointer) && readFileSync(pointer, 'utf8').trim() === path.basename(payload)
        && release.version === packageMetadata.version) {
        managedRoot = root; checks.push({id: 'installation', status: 'pass', message: t('cli.doctor.managed')});
      } else checks.push({id: 'installation', status: 'warning', message: t('cli.doctor.unmanaged'), repair: t('cli.doctor.reinstall')});
    } catch { checks.push({id: 'installation', status: 'fail', message: t('cli.doctor.invalidRelease'), repair: t('cli.doctor.reinstall')}); }
  } else checks.push({id: 'installation', status: 'warning', message: t('cli.doctor.source'), repair: t('cli.doctor.reinstall')});

  const located = commandOnPath('wombat', env.PATH ?? '');
  if (!managedRoot) checks.push({id: 'path', status: located ? 'pass' : 'warning', message: located ? t('cli.doctor.pathReady') : t('cli.doctor.pathMissing'), ...(located ? {} : {repair: t('cli.doctor.pathRepair')})});
  else {
    const prefix = path.dirname(path.dirname(managedRoot)), expected = path.join(prefix, 'bin', process.platform === 'win32' ? 'wombat.cmd' : 'wombat');
    const match = Boolean(located) && path.resolve(located!).toLowerCase() === path.resolve(expected).toLowerCase();
    checks.push({id: 'path', status: match ? 'pass' : 'fail', message: match ? t('cli.doctor.pathReady') : t('cli.doctor.pathWrong'), ...(match ? {} : {repair: t('cli.doctor.pathRepair')})});
  }

  checks.push({id: 'runtime', status: 'pass', message: t('cli.doctor.runtime', {version: process.versions.node})});
  return {outputVersion: 3, action: 'doctor', status: resultStatus(checks), version: packageMetadata.version, checks, scannedSources: false, networkUsed: false};
}

export function runDoctorCli(argv: string[]): number {
  const {json, help} = parseDoctorArgs(argv);
  if (help) { writeHelp('system', ['doctor', ...argv]); return 0; }
  const result = collectDoctor();
  if (json) process.stdout.write(JSON.stringify(result) + '\n');
  else {
    for (const check of result.checks) {
      process.stdout.write([t(`cli.doctor.${check.status}`), check.id, check.message].join('\t') + '\n');
      if (check.repair) process.stdout.write('  ' + check.repair + '\n');
    }
    process.stdout.write(t('cli.doctor.boundary') + '\n');
  }
  return result.status === 'fail' ? 1 : result.status === 'warning' ? 2 : 0;
}
