import { EventEmitter, on } from 'node:events';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { CoreError, type ModelList } from '@wombat/protocol/contracts';
import type { SessionEvent, SessionProvider } from '@wombat/runtime';
import { parseDshModelRoute, validateDshModelSettings } from './model.js';
import { inspectDshLauncher, resolveDshExecutable } from './launcher.js';
import {
  buildIsolatedDshEnv, dshIsolationFingerprint, prepareDshHome,
  resolveDshIsolationStrategy, restrictedShellPath, writeSeatbeltProfile,
} from './isolation.js';
import {
  probeDshCapabilities, probeDshVersion, runDshHeadless,
  toPublicDshModels, verifyDshRouteAvailable,
} from './process.js';
import { locateNativeSession, snapshotFrozenInstructions, verifyDshTurn } from './evidence.js';

function probeEnv(home: string, binaryDirs: readonly string[]): NodeJS.ProcessEnv {
  const dshHome = path.join(home, 'dsh-probe');
  const tmpDir = path.join(home, 'tmp');
  mkdirSync(dshHome, { recursive: true, mode: 0o700 });
  mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
  const dirs = [...new Set(binaryDirs.filter(Boolean))];
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    USERPROFILE: home,
    DSH_HOME: dshHome,
    TMPDIR: tmpDir,
    TEMP: tmpDir,
    TMP: tmpDir,
    PATH: dirs.length ? `${dirs.join(path.delimiter)}${path.delimiter}${restrictedShellPath}` : restrictedShellPath,
    DSH_NO_DOTENV: '1',
    DSH_DISABLE_WORKSPACE_PLUGINS: '1',
    DSH_DISABLE_WORKSPACE_PATCHES: '1',
  };
  for (const key of ['LANG', 'LC_ALL', 'SystemRoot', 'WINDIR'] as const) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  if (process.env.WOMBAT_DSH_MODEL_GATEWAY) {
    env.DSH_MODEL_GATEWAY = process.env.WOMBAT_DSH_MODEL_GATEWAY;
  }
  return env;
}

export async function dshVersion(home: string, cwd: string, signal: AbortSignal): Promise<string> {
  const binary = resolveDshExecutable();
  const launcher = await inspectDshLauncher(binary, signal);
  const dirs = [path.dirname(binary), ...(launcher.targetBinary ? [path.dirname(launcher.targetBinary)] : [])];
  return probeDshVersion(binary, probeEnv(home, dirs), cwd, signal);
}

export async function dshModels(home: string, cwd: string, signal: AbortSignal): Promise<ModelList['models']> {
  const binary = resolveDshExecutable();
  const launcher = await inspectDshLauncher(binary, signal);
  const dirs = [path.dirname(binary), ...(launcher.targetBinary ? [path.dirname(launcher.targetBinary)] : [])];
  const probe = await probeDshCapabilities(binary, probeEnv(home, dirs), cwd, signal);
  return toPublicDshModels(probe);
}

export const dshSessions: SessionProvider = {
  async bind(access, home, cwd, model, signal, settings) {
    if (access !== 'workspace-write') {
      throw new CoreError('CAPABILITY_UNAVAILABLE', 'DSH currently supports isolated task execution only.');
    }
    const route = parseDshModelRoute(model);
    const { reasoningEffort } = validateDshModelSettings(settings);
    const binary = resolveDshExecutable();
    const launcher = await inspectDshLauncher(binary, signal);
    const binaryDirs = [path.dirname(binary), ...(launcher.targetBinary ? [path.dirname(launcher.targetBinary)] : [])];
    const prepared = prepareDshHome(home, route, reasoningEffort);
    const env = probeEnv(home, binaryDirs);
    const version = await probeDshVersion(binary, env, cwd, signal);
    const probe = await probeDshCapabilities(binary, { ...env, DSH_HOME: prepared.dshHome, DSH_TRUSTED_PATCH: prepared.patchFile }, cwd, signal);
    verifyDshRouteAvailable(probe, route, reasoningEffort);
    const strategy = resolveDshIsolationStrategy(probe.isolation);
    const isolation = dshIsolationFingerprint({
      launcher,
      version,
      patchSha256: prepared.patchSha256,
      isolationMode: strategy.mode,
      toolsFingerprint: probe.isolation?.toolsFingerprint,
    });
    return { binary, version, isolation };
  },

  async open(options) {
    if (options.access !== 'workspace-write') {
      throw new CoreError('CAPABILITY_UNAVAILABLE', 'DSH currently supports isolated task execution only.');
    }
    const { home, cwd, model, settings, binding } = options;
    const route = parseDshModelRoute(model);
    const { reasoningEffort } = validateDshModelSettings(settings);
    const launcher = await inspectDshLauncher(binding.binary, options.signal);
    const binaryDirs = [path.dirname(binding.binary), ...(launcher.targetBinary ? [path.dirname(launcher.targetBinary)] : [])];
    const prepared = prepareDshHome(home, route, reasoningEffort);
    const checkEnv = probeEnv(home, binaryDirs);
    const version = await probeDshVersion(binding.binary, checkEnv, cwd, options.signal);
    const probe = await probeDshCapabilities(
      binding.binary,
      { ...checkEnv, DSH_HOME: prepared.dshHome, DSH_TRUSTED_PATCH: prepared.patchFile },
      cwd,
      options.signal,
    );
    verifyDshRouteAvailable(probe, route, reasoningEffort);
    const strategy = resolveDshIsolationStrategy(probe.isolation);
    const currentIsolation = dshIsolationFingerprint({
      launcher,
      version,
      patchSha256: prepared.patchSha256,
      isolationMode: strategy.mode,
      toolsFingerprint: probe.isolation?.toolsFingerprint,
    });
    if (version !== binding.version || currentIsolation !== binding.isolation) {
      throw new CoreError('CHANGE_CONFLICT', 'DSH executable, profile or isolation settings drifted after planning.');
    }

    const seatbeltProfile = strategy.mode === 'macos-sandbox-exec' && strategy.gatewayPort
      ? writeSeatbeltProfile(home, cwd, prepared.dshHome, prepared.tmpDir, strategy.gatewayPort, binaryDirs)
      : undefined;
    const runEnv = buildIsolatedDshEnv(home, prepared, strategy, binaryDirs);

    const controller = new AbortController();
    const signal = AbortSignal.any([options.signal, controller.signal]);
    const stream = new EventEmitter();
    let used = false;
    let closed = false;
    let activeRun: Promise<void> | undefined;

    const close = async () => {
      if (!closed) {
        closed = true;
        options.signal.removeEventListener('abort', onParentAbort);
        controller.abort();
        stream.emit('end');
      }
      if (activeRun) await activeRun.catch(() => {});
    };
    const onParentAbort = () => {
      void close();
    };
    options.signal.addEventListener('abort', onParentAbort, { once: true });
    if (options.signal.aborted) {
      await close();
      throw new CoreError('CANCELLED', 'The session was cancelled.');
    }

    return {
      close,
      cancel: close,
      async *events() {
        if (closed) return;
        for await (const [event] of on(stream, 'item', { close: ['end'] })) {
          yield event as SessionEvent;
        }
      },
      async send(message) {
        if (used || closed || signal.aborted) {
          throw new CoreError('CHANGE_CONFLICT', 'DSH sessions cannot be reused or invoked after closing.');
        }
        if (message.skill) {
          throw new CoreError('CAPABILITY_UNAVAILABLE', 'DSH Skill trigger probes are not enabled.');
        }
        used = true;
        // Snapshot candidate instruction files before execution so in-trial edits cannot spoof load verification.
        const frozenInstructions = snapshotFrozenInstructions(cwd);
        const run = runDshHeadless({
          binary: binding.binary,
          cwd,
          env: runEnv,
          prompt: message.text,
          signal,
          seatbeltProfile,
          emit: event => stream.emit('item', event),
        });
        activeRun = run.then(() => undefined, () => undefined);
        const outcome = await run;
        const sessionId = outcome.stream.openingSessionId ?? outcome.stream.closingSessionId;
        const nativeRecord = locateNativeSession(prepared.dshHome, sessionId, cwd);
        return verifyDshTurn({
          cwd,
          exitCode: outcome.exitCode,
          cancelled: outcome.cancelled,
          timedOut: outcome.timedOut,
          expectedRoute: route,
          expectedEffort: reasoningEffort,
          stream: outcome.stream,
          nativeRecord,
          frozenInstructions,
        });
      },
    };
  },
};
