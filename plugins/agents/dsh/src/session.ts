import {componentPlugin} from './component-plugin.js';
import {compileComponents} from './components.js';
import {componentRuns} from './component-runs.js';
import {accountModels,withAccount} from './account.js';
import {accountClient} from './account-plugins.js';
import { prepareRunner, withShell } from './shell.js';
import { EventEmitter, on } from 'node:events';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {CoreError} from '@wombat/runtime/contracts';
import type {ModelList} from '@wombat/workspace/contracts';
import { object, type SessionEvent, type SessionProvider } from '@wombat/runtime';
import { parseDshModelRoute, validateDshModelSettings } from './model.js';
import { inspectDshLauncher, resolveDshExecutable } from './launcher.js';
import { dshIsolationFingerprint, prepareDshHome, trustedGateway, trustedHeadlessPatch,
  writeSeatbeltProfile, requireSeatbelt, requireIsolatedWorkspace } from './isolation.js';
import { gatewayModels, headlessConfig, probeDshVersion, runDshHeadless } from './process.js';
import type { EnvironmentPreview, ModelSettings } from '@wombat/runtime';
import { locateNativeSession, snapshotFrozenInstructions, verifyDshTurn } from './evidence.js';

export async function dshVersion(home: string, _cwd: string, signal: AbortSignal): Promise<string> {
  return probeDshVersion(resolveDshExecutable(), prepareDshHome(home).env, home, signal);
}

export async function dshModels(home: string, _cwd: string, signal: AbortSignal): Promise<ModelList['models']> {
  const binary = resolveDshExecutable();
  if (!process.env.WOMBAT_DSH_MODEL_GATEWAY) return accountModels(home,signal);
  const gateway = trustedGateway();
  const { efforts } = await headlessConfig(binary, prepareDshHome(home).env, home, signal);
  return gatewayModels(gateway, signal, efforts);
}

async function prepare(access: string, home: string, cwd: string, model: string, signal: AbortSignal, settings?: ModelSettings, environment?:EnvironmentPreview) {
  if (access !== 'workspace-write') throw new CoreError('CAPABILITY_UNAVAILABLE', 'DSH supports isolated task execution only.');
  const route = parseDshModelRoute(model);
  const {reasoningEffort} = validateDshModelSettings(settings);
  const binary = resolveDshExecutable();
  const gateway = route.provider==='deepseek-account'?undefined:trustedGateway();
  const launcher = await inspectDshLauncher(binary,signal);
  requireSeatbelt();
  const prepared = prepareDshHome(home);
  requireIsolatedWorkspace(cwd, home);
  if (!environment?.delegated || environment.permissions.network!=='none' || environment.permissions.write!=='trial-only')
    throw new CoreError('ISOLATION_UNCONFIRMED','DSH requires isolated command execution.');
  const shell = await prepareRunner(signal);
  const seatbeltProfile = writeSeatbeltProfile(home,cwd,prepared,gateway,launcher,shell.socket);
  const client=gateway?undefined:path.join(prepared.dshHome,'wombat-account.mjs');
  if(client) writeFileSync(client,accountClient,{flag:'wx',mode:0o600});
  const adapter=path.join(prepared.dshHome,'wombat-components.mjs');
  writeFileSync(adapter,componentPlugin,{flag:'wx',mode:0o600});
  const patch = trustedHeadlessPatch(route,gateway,shell.socket,reasoningEffort,client,adapter);
  writeFileSync(path.join(prepared.dshHome,'cordis.patch.yml'),patch,{flag:'wx',mode:0o600});
  // Never run an unsandboxed probe in the workspace.
  const version = await probeDshVersion(binary,prepared.env,home,signal,seatbeltProfile);
  const {rows,efforts} = await headlessConfig(binary,prepared.env,home,signal,route,gateway,reasoningEffort,shell.socket);
  const available = (await (gateway?gatewayModels(gateway,signal,efforts):accountModels(home,signal))).find(item=>item.model === route.canonical);
  if (!available) throw new CoreError('MODEL_UNAVAILABLE','Requested model is unavailable on the selected route.');
  if (reasoningEffort && !available.efforts.includes(reasoningEffort))
    throw new CoreError('MODEL_PROFILE_UNSUPPORTED','Requested reasoning effort is not supported by the native Messages adapter.');
  const isolation = dshIsolationFingerprint(launcher,version,gateway,patch,rows,shell,client,adapter);
  return { binding: {binary,version,isolation}, rows, prepared, shell, seatbeltProfile, route, reasoningEffort };
}

export const dshSessions: SessionProvider = {
  delegatesCommands:true,
  async bind(...args) {
    return (await prepare(...args)).binding;
  },
  async open(options) {
    if (options.access !== 'workspace-write') throw new CoreError('CAPABILITY_UNAVAILABLE','DSH only executes tasks.');
    const {binding,environment} = options;
    const {home,cwd,exec}=environment;
    if (!exec) throw new CoreError('ISOLATION_UNCONFIRMED','Missing isolated command execution.');
    const components=compileComponents(options.components??[]);
    const {binding: current, rows, prepared, shell, seatbeltProfile, route, reasoningEffort} =
      await prepare(options.access,home,cwd,options.model,options.signal,options.settings,environment);
    if (current.isolation !== binding.isolation || current.version !== binding.version || current.binary !== binding.binary)
      throw new CoreError('CHANGE_CONFLICT','DSH executable, profile or isolation settings drifted after planning.');
    const enabled=(id:string)=>rows.some(item=>object(item) && item.id===id && !item.disabled &&
      item.name==='@deepseek-ai/dsh-'+id && (id!=='subagent-spawn-in-process' || object(item.config) && item.config.providerName==='spawn'));
    if (!enabled('tools') || !enabled('subagent') || (components.roles.length && !enabled('subagent-spawn-in-process')))
      throw new CoreError('CAPABILITY_UNAVAILABLE','DSH Headless lacks a required native service.');
    const runs=componentRuns(components,cwd,exec);
    const roles=components.roles.map(({name,description,instructions})=>({name,description,instructions}));
    const matchers=components.hook?.groups.map(g=>g.matcher??'*')??[];
    writeFileSync(path.join(prepared.dshHome,'components.json'),JSON.stringify({roles,matchers}),{flag:'wx',mode:0o600});
    const runEnv = prepared.env;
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
        requireIsolatedWorkspace(cwd,home);
        used = true;
        // Snapshot candidate instruction files before execution so in-trial edits cannot spoof load verification.
        const frozenInstructions = snapshotFrozenInstructions(cwd);
        const execute = () => runDshHeadless({
          binary: binding.binary,
          cwd,
          env: runEnv,
          prompt: message.text,
          signal,
          seatbeltProfile,
          emit: event => stream.emit('item', event),
        });
        const run=withShell({...shell,root:cwd,exec,component:runs.handle},signal,()=>route.provider==='deepseek-account'?
          withAccount(binding.binary,home,route.model,shell.socket+'-model',signal,execute):execute());
        activeRun = run.then(() => undefined, () => undefined);
        const outcome = await run;
        const sessionId = outcome.stream.openingSessionId ?? outcome.stream.closingSessionId;
        const nativeRecord = locateNativeSession(prepared.dshHome, sessionId, cwd);
        const turn = verifyDshTurn({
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
        if (options.components?.length) turn.componentRuns=runs.confirmed(turn);
        return turn;
      },
    };
  },
};
