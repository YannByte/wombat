import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/runtime/contracts';
import { digest, within } from '@wombat/runtime';
import type { EnvironmentPreview } from '@wombat/runtime';
import type { AntigravityLauncherBinding } from './launcher.js';

export type AntigravityAuthMode = 'gateway' | 'api_key' | 'account';
export type AntigravityAccess = 'workspace-write' | 'read-only';

const windowsRoot = process.env.SystemRoot ?? 'C:\\Windows';
export const ANTIGRAVITY_BASE_SHELL_PATH = process.platform === 'win32'
  ? path.join(windowsRoot, 'System32') + path.delimiter + windowsRoot
  : '/usr/bin:/bin:/usr/sbin:/sbin';

export function parseTrustedGateway(value = process.env.WOMBAT_ANTIGRAVITY_MODEL_GATEWAY): URL | undefined {
  if (!value?.trim()) return undefined;
  const trimmed = value.trim();
  if (/^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(trimmed)) {
    const url = URL.parse(trimmed);
    if (url && url.port && Number(url.port) > 0) return url;
  }
  throw new CoreError(
    'ISOLATION_UNCONFIRMED',
    'WOMBAT_ANTIGRAVITY_MODEL_GATEWAY must point to a trusted local loopback gateway.',
  );
}

export function resolveAuthMode(env: NodeJS.ProcessEnv = process.env): {
  mode: AntigravityAuthMode;
  gateway?: URL;
  apiKey?: string;
} {
  const gateway = parseTrustedGateway(env.WOMBAT_ANTIGRAVITY_MODEL_GATEWAY);
  if (gateway) return { mode: 'gateway', gateway };
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (apiKey) return { mode: 'api_key', apiKey };
  return { mode: 'account' };
}

export function buildIsolatedSettings(
  access: AntigravityAccess,
  tools?: EnvironmentPreview['tools'],
): string {
  const toolReads = tools ? [tools.dir, ...tools.read].map(file => `read_file(${file})`) : [];
  const settings = access === 'read-only'
    ? {
        toolPermission: 'deny-writes',
        sandbox: { enabled: true, network: 'none' },
        permissions: {
          allow: ['read_file(*)'],
          deny: ['write_file(*)', 'edit_file(*)', 'run_command(*)'],
        },
      }
    : {
        toolPermission: 'proceed-in-sandbox',
        sandbox: {
          enabled: true,
          network: 'none',
          ...(tools ? { readPaths: [tools.dir, ...tools.read] } : {}),
        },
        permissions: {
          allow: ['read_file(*)', 'write_file(.)', 'edit_file(.)', 'run_command(*)', ...toolReads],
          deny: ['read_file(~/.ssh/**)', 'read_file(~/.gemini/**)', 'read_file(**/.env*)'],
        },
      };
  return JSON.stringify(settings, null, 2) + '\n';
}

export function prepareAntigravityHome(
  home: string,
  access: AntigravityAccess,
  sourceEnv: NodeJS.ProcessEnv = process.env,
  tools?: EnvironmentPreview['tools'],
) {
  const tmpDir = path.join(home, 'tmp');
  const geminiConfigDir = path.join(home, '.gemini', 'config');
  const cliDir = path.join(home, '.gemini', 'antigravity-cli');
  for (const dir of [tmpDir, geminiConfigDir, cliDir]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  const settingsJson = buildIsolatedSettings(access, tools);
  const settingsPath = path.join(home, `session-settings-${access}.json`);
  writeFileSync(settingsPath, settingsJson, { mode: 0o600 });

  const auth = resolveAuthMode(sourceEnv);
  const isolatedPath = tools?.dir
    ? tools.dir + path.delimiter + ANTIGRAVITY_BASE_SHELL_PATH
    : ANTIGRAVITY_BASE_SHELL_PATH;
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    USERPROFILE: home,
    TMPDIR: tmpDir,
    TEMP: tmpDir,
    TMP: tmpDir,
    PATH: isolatedPath,
    LANG: 'en_US.UTF-8',
  };
  if (auth.mode === 'gateway' && auth.gateway) {
    env.GOOGLE_GEMINI_BASE_URL = auth.gateway.href;
    env.GEMINI_API_KEY = 'wombat-local-gateway';
  } else if (auth.mode === 'api_key' && auth.apiKey) {
    env.GEMINI_API_KEY = auth.apiKey;
  }

  return { home, tmpDir, cliDir, settingsPath, settingsJson, auth, env };
}

export function requireIsolatedWorkspace(cwd: string, home: string): void {
  const realHome = realpathSync(home);
  const realCwd = realpathSync(cwd);
  if (within(realHome, realCwd) || within(realCwd, realHome)) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'Trial working directory and isolated HOME must not overlap.');
  }
  if (['.env', '.env.local'].some(file => existsSync(path.join(realCwd, file)))) {
    throw new CoreError('ISOLATION_UNCONFIRMED', 'The trial workspace must exclude local .env override files.');
  }
}

export function antigravityIsolationFingerprint(
  launcher: AntigravityLauncherBinding,
  version: string,
  access: AntigravityAccess,
  settingsJson: string,
  authMode: AntigravityAuthMode,
  gateway?: URL,
  tools?: EnvironmentPreview['tools'],
): string {
  // Replace ephemeral trial tool directory paths before hashing so bind/open match stably.
  const normalizedSettings = tools?.dir ? settingsJson.replaceAll(tools.dir, '<tools-dir>') : settingsJson;
  return digest(JSON.stringify({
    launcher,
    version,
    access,
    settingsSha256: digest(normalizedSettings),
    authMode,
    gateway: gateway?.href,
    toolsRead: tools ? [...tools.read].sort() : undefined,
    platform: process.platform,
    arch: process.arch,
    policy: 'antigravity-sandbox@2',
  }));
}
