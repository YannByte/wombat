import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol/shared';
import { digest } from '@wombat/runtime';
import type { DshModelRoute } from './model.js';
import type { DshLauncherBinding } from './launcher.js';

export type DshIsolationMode = 'native-attested' | 'macos-sandbox-exec' | 'external-container';

export interface DshNativeAttestation {
  readonly networkDisabled?: boolean;
  readonly credentialsIsolated?: boolean;
  readonly workspaceOnly?: boolean;
  readonly toolsFingerprint?: string;
}

export interface DshIsolationStrategy {
  readonly mode: DshIsolationMode;
  readonly gatewayUrl?: string;
  readonly gatewayPort?: number;
}

export interface PreparedDshHome {
  readonly dshHome: string;
  readonly tmpDir: string;
  readonly patchFile: string;
  readonly patchSha256: string;
}

const windowsRoot = process.env.SystemRoot ?? 'C:\\Windows';
export const restrictedShellPath = process.platform === 'win32'
  ? path.join(windowsRoot, 'System32') + path.delimiter + windowsRoot
  : '/usr/bin:/bin:/usr/sbin:/sbin';

export function trustedHeadlessPatch(route: DshModelRoute, reasoningEffort?: string): string {
  const lines = [
    '- insert:',
    '    - name: agent-default-model',
    '      config:',
    `        provider: ${JSON.stringify(route.provider)}`,
    `        model: ${JSON.stringify(route.model)}`,
  ];
  if (reasoningEffort !== undefined) {
    lines.push(`        reasoningEffort: ${JSON.stringify(reasoningEffort)}`);
  }
  lines.push(
    '    - name: wombat-headless-isolation',
    '      config:',
    '        scope: "workspace"',
    '        loadWorkspaceDotenv: false',
    '        loadWorkspacePlugins: false',
    '        loadWorkspacePatches: false',
    '        permissionMode: "workspace-write"',
    '        approvalPolicy: "never"',
    '',
  );
  return lines.join('\n');
}

export function prepareDshHome(home: string, route: DshModelRoute, reasoningEffort?: string): PreparedDshHome {
  const dshHome = path.join(home, 'dsh-home');
  const tmpDir = path.join(home, 'tmp');
  const sessionsDir = path.join(dshHome, 'sessions');
  mkdirSync(dshHome, { recursive: true, mode: 0o700 });
  mkdirSync(sessionsDir, { recursive: true, mode: 0o700 });
  mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
  const patchText = trustedHeadlessPatch(route, reasoningEffort);
  const patchFile = path.join(dshHome, 'cordis.patch.yml');
  writeFileSync(patchFile, patchText, { flag: 'wx', mode: 0o600 });
  return { dshHome, tmpDir, patchFile, patchSha256: digest(patchText) };
}

function parseTrustedLocalGateway(raw: string | undefined): { url: string; port: number } | undefined {
  if (!raw?.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    if (parsed.username || parsed.password) return undefined;
    const host = parsed.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') return undefined;
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return undefined;
    return { url: parsed.toString(), port };
  } catch {
    return undefined;
  }
}

function parseTrustedGatewayUrl(raw: string | undefined): string | undefined {
  if (!raw?.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function resolveDshIsolationStrategy(
  attestation: DshNativeAttestation | undefined,
  env: NodeJS.ProcessEnv = process.env,
): DshIsolationStrategy {
  if (
    attestation?.networkDisabled === true &&
    attestation?.credentialsIsolated === true &&
    attestation?.workspaceOnly === true
  ) {
    return {
      mode: 'native-attested',
      gatewayUrl: parseTrustedGatewayUrl(env.WOMBAT_DSH_MODEL_GATEWAY),
    };
  }

  const declared = env.WOMBAT_DSH_ISOLATION?.trim().toLowerCase();
  if (declared === 'container') {
    const gatewayUrl = parseTrustedGatewayUrl(env.WOMBAT_DSH_MODEL_GATEWAY);
    if (!gatewayUrl) {
      throw new CoreError(
        'ISOLATION_UNCONFIRMED',
        'Container-isolated DSH execution requires a separately authorized WOMBAT_DSH_MODEL_GATEWAY without embedded credentials.',
      );
    }
    return { mode: 'external-container', gatewayUrl };
  }

  if (process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec')) {
    const localGateway = parseTrustedLocalGateway(env.WOMBAT_DSH_MODEL_GATEWAY);
    if (localGateway) {
      return { mode: 'macos-sandbox-exec', gatewayUrl: localGateway.url, gatewayPort: localGateway.port };
    }
  }

  throw new CoreError(
    'ISOLATION_UNCONFIRMED',
    'DSH isolated execution could not verify network and credential isolation. Provide native DSH isolation attestation, macOS sandbox-exec with a local WOMBAT_DSH_MODEL_GATEWAY, or an external container boundary.',
  );
}

function escapeSeatbeltString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function writeSeatbeltProfile(
  home: string,
  cwd: string,
  dshHome: string,
  tmpDir: string,
  gatewayPort: number,
  extraReadDirs: readonly string[] = [],
): string {
  const canonical = (p: string) => (existsSync(p) ? realpathSync(p) : p);
  const realHome = canonical(home);
  const realCwd = canonical(cwd);
  const realSessionsDir = canonical(path.join(dshHome, 'sessions'));
  const realTmpDir = canonical(tmpDir);
  const extraAllows = [...new Set(extraReadDirs.filter(Boolean).map(canonical))]
    .map(dir => `(allow file-read* (subpath "${escapeSeatbeltString(dir)}"))`);
  const profile = [
    '(version 1)',
    '(deny default)',
    '(allow process*)',
    '(allow signal (target self))',
    '(allow sysctl-read)',
    '(allow file-read*)',
    '(deny file-read* (subpath "/Users") (subpath "/private/var/root"))',
    `(allow file-read* (subpath "${escapeSeatbeltString(realCwd)}"))`,
    `(allow file-read* (subpath "${escapeSeatbeltString(realHome)}"))`,
    ...extraAllows,
    `(allow file-write* (subpath "${escapeSeatbeltString(realCwd)}"))`,
    `(allow file-write* (subpath "${escapeSeatbeltString(realSessionsDir)}"))`,
    `(allow file-write* (subpath "${escapeSeatbeltString(realTmpDir)}"))`,
    '(deny network*)',
    `(allow network-outbound (remote ip "localhost:${gatewayPort}"))`,
    `(allow network-outbound (remote ip "127.0.0.1:${gatewayPort}"))`,
    '',
  ].join('\n');
  const profilePath = path.join(home, 'dsh-seatbelt.sb');
  writeFileSync(profilePath, profile, { flag: 'wx', mode: 0o600 });
  return profilePath;
}

export function buildIsolatedDshEnv(
  home: string,
  prepared: PreparedDshHome,
  strategy: DshIsolationStrategy,
  binaryDirs: readonly string[] = [],
  sourceEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const dirs = [...new Set(binaryDirs.filter(Boolean))];
  const pathValue = dirs.length ? `${dirs.join(path.delimiter)}${path.delimiter}${restrictedShellPath}` : restrictedShellPath;
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    USERPROFILE: home,
    DSH_HOME: prepared.dshHome,
    TMPDIR: prepared.tmpDir,
    TEMP: prepared.tmpDir,
    TMP: prepared.tmpDir,
    PATH: pathValue,
    DSH_NO_DOTENV: '1',
    DSH_DISABLE_WORKSPACE_PLUGINS: '1',
    DSH_DISABLE_WORKSPACE_PATCHES: '1',
    DSH_TRUSTED_PATCH: prepared.patchFile,
  };
  for (const key of ['LANG', 'LC_ALL', 'SystemRoot', 'WINDIR'] as const) {
    if (sourceEnv[key] !== undefined) env[key] = sourceEnv[key];
  }
  if (strategy.gatewayUrl) {
    env.DSH_MODEL_GATEWAY = strategy.gatewayUrl;
  }
  return env;
}

/**
 * Compute a deterministic fingerprint of behavior-affecting program, profile,
 * tool and isolation settings while strictly excluding credentials and temp paths.
 */
export function dshIsolationFingerprint(input: {
  launcher: DshLauncherBinding;
  version: string;
  patchSha256: string;
  isolationMode: DshIsolationMode;
  toolsFingerprint?: string;
}): string {
  return digest(JSON.stringify({
    platform: process.platform,
    arch: process.arch,
    binary: input.launcher.binary,
    launcherSha256: input.launcher.launcherSha256,
    targetBinary: input.launcher.targetBinary ?? null,
    targetSha256: input.launcher.targetSha256 ?? null,
    version: input.version,
    patchSha256: input.patchSha256,
    isolationMode: input.isolationMode,
    toolsFingerprint: input.toolsFingerprint ?? null,
    permissionMode: 'workspace-write',
    approvalPolicy: 'never',
  }));
}
