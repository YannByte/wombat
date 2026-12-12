import { launcherDigest } from '../launcher.js';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { CoreError } from '@wombat/protocol';
import { object } from '../../infra/workspace-inventory.js';
import { digest } from '../../infra/workspace-files.js';
import type { NativeCommand, TaskEvaluationHost } from '../ports.js';
import { adviceProfile, attestTrialIsolation, isolatedTurn, isolationConfig, isolationOptions, prepareIsolation, trialProfile } from './isolated-session.js';
import { nativeVersion } from './process.js';

const adviceConfig = isolationConfig(adviceProfile, 'read');
const config = isolationConfig(trialProfile, 'write');

function executable(): string {
  const selected = process.env.WOMBAT_CODEX_BIN ?? 'codex';
  const paths = path.isAbsolute(selected) ? [selected] : (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
    .flatMap(directory => process.platform === 'win32' && !path.extname(selected)
      ? [path.resolve(directory, selected + '.exe'), path.resolve(directory, selected + '.cmd')]
      : [path.resolve(directory, selected)]);
  const found = paths.find(file => existsSync(file));
  if (!found) throw new CoreError('CODEX_UNAVAILABLE', 'Codex executable was not found.');
  return realpathSync(found);
}

function commandText(item: Record<string, unknown>, cwd: string): string | undefined {
  if (item.cwd !== cwd || typeof item.command !== 'string' || !item.command || item.command.length > 8192) return undefined;
  const raw = item.command.trim();
  if (!Array.isArray(item.commandActions) || item.commandActions.length !== 1 || !object(item.commandActions[0])) return raw;
  const declared = item.commandActions[0].command;
  if (typeof declared !== 'string' || /[\r\n']/.test(declared)) return raw;
  // A single parsed action can identify the original shell command only if its full wrapper also matches.
  const wrapped = /^\/(?:[a-z/]+\/)?(?:bash|sh|zsh) -(?:l)?c (.*)$/s.exec(raw)?.[1];
  return wrapped === "'" + declared + "'" ? declared.trim() : raw;
}

export const codexTaskEvaluation: TaskEvaluationHost = {
  prepare: home => prepareIsolation(home, config),
  async bind(home, cwd, model, signal) {
    const binary = executable();
    const hash = await launcherDigest(binary, signal);
    const version = await nativeVersion({ signal }, isolationOptions(home, cwd, binary));
    prepareIsolation(home, config);
    await attestTrialIsolation(home, cwd, model, binary, signal);
    return { binary, version, isolation: digest(JSON.stringify([config, adviceConfig, process.platform, process.arch, binary, hash])) };
  },
  async advise(home, cwd, model, binding, prompt, signal) {
    prepareIsolation(home, adviceConfig);
    const turn = await isolatedTurn(home, cwd, model, [{ type: 'text', text: prompt }], adviceProfile, signal, binding.binary);
    if (turn.status !== 'completed' || signal.aborted) throw new CoreError(turn.reason ?? 'ROLE_INTERRUPTED', 'Role session did not complete.');
    const messages: string[] = [];
    for (const { method, params } of turn.events) {
      if (!object(params) || !object(params.item) ||
          !['agentMessage', 'userMessage', 'reasoning', 'plan'].some(type => object(params.item) && type === params.item.type)) {
        throw new CoreError('ROLE_UNEXPECTED_EVENT', 'Only a direct answer is allowed in this session.');
      }
      if (method === 'item/completed' && params.item.type === 'agentMessage' && typeof params.item.text === 'string') {
        messages.push(params.item.text);
      }
    }
    if (messages.length !== 1 || Buffer.byteLength(messages[0]) > 65536) throw new CoreError('ROLE_INVALID_OUTPUT', 'Expected one bounded answer.');
    return {text:messages[0],usage:turn.usage};
  },
  async execute(home, cwd, model, binding, prompt, signal) {
    const turn = await isolatedTurn(home, cwd, model, [{ type: 'text', text: prompt }], trialProfile, signal, binding.binary,
      binding.userFiles?.map(file=>path.join(home,file.path.slice('.codex/'.length))));
    const commands: NativeCommand[] = [];
    let traceComplete = turn.status === 'completed', assistant = false;
    for (const { method, params } of turn.events) {
      if (!object(params) || !object(params.item) || typeof params.item.id !== 'string' || params.item.id.length > 128) {
        traceComplete = false;
        continue;
      }
      const itemId = params.item.id;
      const { item } = params;
      if (item.type === 'agentMessage' && method === 'item/completed') assistant = true;
      if (item.type !== 'commandExecution') {
        if (!['userMessage', 'agentMessage', 'reasoning', 'plan', 'fileChange'].some(kind => kind === item.type)) traceComplete = false;
        continue;
      }
      const command = commandText(item, cwd);
      if (!command) { traceComplete = false; continue; }
      const phase = method === 'item/started' ? 'started' : 'finished';
      const exitCode = phase === 'finished' && Number.isSafeInteger(item.exitCode) &&
        ['completed', 'failed'].some(status => status === item.status) ? Number(item.exitCode) : undefined;
      commands.push({ itemId, commandSha256: digest(command), phase, exitCode });
    }
    return { usage:turn.usage, status: turn.status, threadId: turn.threadId, turnId: turn.turnId, reason: turn.reason,
      traceComplete: traceComplete && assistant, commands };
  },
};
