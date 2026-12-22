import {pathToFileURL} from 'node:url';
import {componentPlugin} from './component-plugin.js';
import {accountHost,accountClient} from './account-plugins.js';
import { runnerConfig } from './shell.js';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/runtime/contracts';
import { digest, within } from '@wombat/runtime';
import type { DshModelRoute } from './model.js';
import type { DshLauncherBinding } from './launcher.js';

export function trustedGateway(value = process.env.WOMBAT_DSH_MODEL_GATEWAY): URL {
  // Credentials stay at the operator's loopback Messages gateway. The client
  // never receives an upstream key, a remote URL or a redirect allowance.
  if (value && /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(value)) {
    const url = URL.parse(value);
    if (url && url.port && Number(url.port)>0) return url;
  }
  throw new CoreError('ISOLATION_UNCONFIRMED', 'DSH requires a trusted local Messages gateway in WOMBAT_DSH_MODEL_GATEWAY.');
}

export function trustedHeadlessPatch(route: DshModelRoute, gateway: URL|undefined, socket: string, reasoningEffort?: string,client?:string,adapter?:string): string {
  // Cordis patches select an existing entry by id. Disable the independent
  // title request and network tools. Keep the native Bash policy and tool.
  const rows = [
    { id: 'agent-default-model', config: { provider: route.provider, model: route.model, reasoningEffort } },
    ...gateway?[{ id: 'llm-deepseek', config: { baseURL: gateway.href, apiKeyEnv: 'WOMBAT_LOCAL' } }]:[
      {id:'llm-deepseek-account',disabled:true},
      {insert:[{id:'wombat-account',name:client,config:{socket:socket+'-model',model:route.model}}]},
    ],
    ...adapter?[{insert:[{id:'wombat-components',name:adapter,config:{socket}}]}]:[],
    { id: 'sandbox', config: runnerConfig(socket) },
    ...['session-title-llm', 'tool-web'].map(id => ({ id, disabled: true })),
  ];
  return JSON.stringify(rows) + '\n';
}

export function prepareDshHome(home: string) {
  const dshHome = path.join(home, 'dsh-home');
  const tmpDir = path.join(home, 'tmp');
  for (const dir of [path.join(dshHome, 'sessions'), tmpDir]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const env: NodeJS.ProcessEnv = {
    HOME: home, USERPROFILE: home, DSH_HOME: dshHome, TMPDIR: tmpDir, TEMP: tmpDir, TMP: tmpDir,
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8',
    // The native API-key adapter requires a nonempty header even for a local gateway.
    WOMBAT_LOCAL: 'local-placeholder',
  };
  return { dshHome, tmpDir, env };
}

export function requireIsolatedWorkspace(cwd: string, home: string) {
  if (within(realpathSync(home),realpathSync(cwd)) || within(realpathSync(cwd), realpathSync(home)) || ['.env', '.env.local', 'cordis.patch.yml', 'cordis.patch.yaml',
    '.dsh/cordis.patch.yml', '.dsh/cordis.patch.yaml', '.dsh/plugins'].some(file => existsSync(path.join(cwd, file)))) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'The trial must exclude local environment, plugin and profile overrides.');
  }
}

export function requireSeatbelt() {
  if (process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec') ||
      (process.env.WOMBAT_DSH_ISOLATION && process.env.WOMBAT_DSH_ISOLATION !== 'macos-sandbox-exec')) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'No verified DSH isolation backend is available.');
  }
}

export function writeSeatbeltProfile(home: string, cwd: string, prepared: ReturnType<typeof prepareDshHome>,
    gateway: URL|undefined, launcher: DshLauncherBinding, socket: string) {
  const file = path.join(home, 'dsh.sb');
  const dsh = realpathSync(prepared.dshHome);
  const tmp = realpathSync(prepared.tmpDir);
  const work = realpathSync(cwd);
  const quote = (value: string) => JSON.stringify(value);
  const programs = [launcher.binary, launcher.targetBinary, realpathSync(process.execPath)].filter((x): x is string => !!x);
  const resources = launcher.archive ? path.dirname(path.dirname(launcher.archive)) : undefined;
  const rules = [
    '(version 1)', '(deny default)', '(import "system.sb")',
    '(allow process* sysctl-read mach-lookup file-read-metadata)',
    '(allow signal (target self))',
    '(allow file-read* file-map-executable (subpath "/usr/bin") (subpath "/usr/sbin") (subpath "/bin"))',
    '(allow file-read* (subpath "/private/etc") (subpath "/dev"))',
    ...programs.map(p => '(allow file-read* file-map-executable (literal ' + quote(p) + '))'),
    ...(resources ? ['(allow file-read* file-map-executable (subpath ' + quote(resources) + '))'] : []),
    '(allow file-read* (subpath ' + quote(dsh) + '))',
    ...[work, tmp, path.join(dsh, 'sessions'), path.join(dsh, 'storages')].map(p =>
      '(allow file-read* file-write* (subpath ' + quote(p) + '))'),
    '(allow file-write* (literal "/dev/null") (literal ' + quote(path.join(dsh, 'profiles/headless/cordis.yml')) + '))',
    '(allow network-outbound (remote unix-socket (literal '+quote(socket)+')))',
    gateway?'(allow network-outbound (remote ip "localhost:' + gateway.port + '"))':
      '(allow network-outbound (remote unix-socket (literal '+quote(socket+'-model')+')))',
  ];
  writeFileSync(file, rules.join('\n'), { flag: 'wx', mode: 0o600 });
  return file;
}

export function dshIsolationFingerprint(launcher: DshLauncherBinding, version: string, gateway: URL|undefined,
    patch: string, configuration: unknown, shell: {socket:string;identity:unknown},client?:string,adapter?:string) {
  let value=JSON.stringify({ adapter:digest(componentPlugin), launcher, version, gateway: gateway?.href, patch, configuration,
    account:gateway?undefined:digest(accountHost+accountClient),
    runner: shell.identity, policy: 'macos-sandbox-exec@4', access: 'workspace-write', approval: 'never' }).replaceAll(shell.socket,'<session-socket>');
  if (adapter) value=value.replaceAll(pathToFileURL(adapter).href,'<component-adapter>').replaceAll(adapter,'<component-adapter>');
  return digest(client?value.replaceAll(pathToFileURL(client).href,'<account-adapter>').replaceAll(client,'<account-adapter>'):value);
}
