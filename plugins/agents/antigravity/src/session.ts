import { EventEmitter, on } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {CoreError} from '@wombat/runtime/contracts';
import type {ModelList} from '@wombat/workspace/contracts';
import { readSessions, type EnvironmentPreview, type ModelSettings, type SessionEvent, type SessionProvider } from '@wombat/runtime';
import { inspectAntigravityLauncher, resolveAntigravityExecutable } from './launcher.js';
import { validateAntigravityModel, validateAntigravityModelSettings } from './model.js';
import {
  antigravityIsolationFingerprint, prepareAntigravityHome, requireIsolatedWorkspace,
  type AntigravityAccess,
} from './isolation.js';
import {
  buildAntigravityArgs, probeAntigravityLogin, probeAntigravityModels,
  probeAntigravityVersion, runAntigravityHeadless, type AntigravityLoginState,
} from './process.js';
import { locateAntigravityTranscript, snapshotFrozenInstructions, verifyAntigravityTurn } from './evidence.js';

export async function antigravityVersion(home: string, _cwd: string, signal: AbortSignal): Promise<string> {
  const binary = resolveAntigravityExecutable();
  const prepared = prepareAntigravityHome(home, 'read-only');
  return probeAntigravityVersion(binary, prepared.env, home, signal);
}

export async function antigravityLogin(
  home: string,
  _cwd: string,
  signal: AbortSignal,
): Promise<AntigravityLoginState> {
  const binary = resolveAntigravityExecutable();
  const prepared = prepareAntigravityHome(home, 'read-only');
  return probeAntigravityLogin(binary, prepared.env, home, signal, prepared.auth.mode);
}

export async function antigravityModels(home: string, _cwd: string, signal: AbortSignal): Promise<ModelList['models']> {
  const binary = resolveAntigravityExecutable();
  const prepared = prepareAntigravityHome(home, 'read-only');
  return probeAntigravityModels(binary, prepared.env, home, signal);
}

async function prepareSession(
  access: AntigravityAccess,
  home: string,
  cwd: string,
  model: string,
  signal: AbortSignal,
  settings?: ModelSettings,
  environment?: EnvironmentPreview,
) {
  const validatedModel = validateAntigravityModel(model);
  const { effort } = validateAntigravityModelSettings(settings);
  const binary = resolveAntigravityExecutable();
  const launcher = await inspectAntigravityLauncher(binary, signal);
  const prepared = prepareAntigravityHome(
    home,
    access,
    process.env,
    access === 'workspace-write' ? environment?.tools : undefined,
  );

  if (access === 'workspace-write') {
    requireIsolatedWorkspace(cwd, home);
    if (environment && (environment.permissions.network !== 'none' || environment.permissions.write !== 'trial-only')) {
      throw new CoreError('ISOLATION_UNCONFIRMED', 'Antigravity requires an isolated offline trial environment.');
    }
  }

  const version = await probeAntigravityVersion(binary, prepared.env, home, signal);
  const login = await probeAntigravityLogin(binary, prepared.env, home, signal, prepared.auth.mode);
  if (login === 'signed_out' || login === 'unknown') {
    throw new CoreError(
      'ISOLATION_UNCONFIRMED',
      'Antigravity has no verified isolated authentication (set GEMINI_API_KEY, WOMBAT_ANTIGRAVITY_MODEL_GATEWAY, or an isolated signed-in HOME).',
    );
  }

  const availableModels = await probeAntigravityModels(binary, prepared.env, home, signal);
  const matched = availableModels.find(item => item.model === validatedModel);
  if (!matched) {
    throw new CoreError('MODEL_UNAVAILABLE', `Requested Antigravity model "${validatedModel}" is unavailable.`);
  }
  if (effort && matched.efforts.length > 0 && !matched.efforts.includes(effort)) {
    throw new CoreError('MODEL_PROFILE_UNSUPPORTED', `Requested effort "${effort}" is not supported by "${validatedModel}".`);
  }

  const isolation = antigravityIsolationFingerprint(
    launcher,
    version,
    access,
    prepared.settingsJson,
    prepared.auth.mode,
    prepared.auth.gateway,
    access === 'workspace-write' ? environment?.tools : undefined,
  );
  return {
    binding: { binary, version, isolation },
    prepared,
    model: validatedModel,
    effort,
  };
}

export const antigravitySessions: SessionProvider = {
  reviewFiles: true,
  async bind(access, home, cwd, model, signal, settings, environment) {
    return (await prepareSession(access, home, cwd, model, signal, settings, environment)).binding;
  },
  async open(options) {
    if (options.access === 'workspace-read') {
      throw new CoreError('CAPABILITY_UNAVAILABLE', 'Antigravity Skill trigger probes are not enabled.');
    }
    if (options.access === 'workspace-write' && options.components?.length) {
      throw new CoreError('CAPABILITY_UNAVAILABLE', 'Antigravity session components are not enabled in isolated trials.');
    }
    const access: AntigravityAccess = options.access;
    const { home, cwd } = options.access === 'workspace-write' ? options.environment : options;
    const files = options.access === 'read-only' ? options.files : undefined;
    if (files) {
      const dir = path.join(cwd, 'evidence');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      for (const [name, base64] of Object.entries(files)) {
        if (!/^[a-z0-9]+-[a-z0-9]+\.[a-z0-9]+(?:\.txt)?$/i.test(name)) {
          throw new CoreError('INVALID_RECORD', 'Invalid review file.');
        }
        writeFileSync(path.join(dir, name), Buffer.from(base64, 'base64'), { flag: 'wx', mode: 0o400 });
      }
    }

    const { binding: current, prepared, model, effort } = await prepareSession(
      access,
      home,
      cwd,
      options.model,
      options.signal,
      options.settings,
      options.access === 'workspace-write' ? options.environment : undefined,
    );
    const expected = options.binding;
    if (current.isolation !== expected.isolation || current.version !== expected.version || current.binary !== expected.binary) {
      throw new CoreError('CHANGE_CONFLICT', 'Antigravity executable, settings or isolation drifted after planning.');
    }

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
    const onParentAbort = () => { void close(); };
    options.signal.addEventListener('abort', onParentAbort, { once: true });
    if (options.signal.aborted) {
      await close();
      throw new CoreError('CANCELLED', 'Antigravity session was cancelled.');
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
          throw new CoreError('CHANGE_CONFLICT', 'Antigravity sessions cannot be reused or invoked after closing.');
        }
        if (message.skill) {
          throw new CoreError('CAPABILITY_UNAVAILABLE', 'Antigravity Skill trigger probes are not enabled.');
        }
        if (access === 'workspace-write') requireIsolatedWorkspace(cwd, home);
        used = true;
        const frozenInstructions = snapshotFrozenInstructions(cwd);
        const args = buildAntigravityArgs({
          model,
          effort,
          access,
          settingsPath: prepared.settingsPath,
        });

        const runPromise = runAntigravityHeadless({
          binary: expected.binary,
          args,
          cwd,
          env: prepared.env,
          prompt: message.text,
          signal,
          emit: event => stream.emit('item', event),
        });
        activeRun = runPromise.then(() => {}, () => {});
        const run = await runPromise;
        const transcript = locateAntigravityTranscript(home, run.stream.openingConversationId, cwd);
        return verifyAntigravityTurn({
          expectedModel: model,
          expectedEffort: effort,
          cwd,
          exitCode: run.exitCode,
          aborted: run.aborted,
          stream: run.stream,
          transcript,
          frozenInstructions,
          restricted: access === 'read-only',
          allowCommands: Boolean(files),
        });
      },
    };
  },
};

export const antigravityReadSessions = readSessions(antigravitySessions);
