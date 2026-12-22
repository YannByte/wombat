import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { isUtf8 } from 'node:buffer';
import { CoreError } from '@wombat/runtime/contracts';
import {
  digest, object, within,
  type NativeCommand, type SessionTraceEvent, type SessionTurn, type SessionUsage,
} from '@wombat/runtime';
import { row, textContent } from '@wombat/agent-support';

const MAX_NATIVE_RECORD_BYTES = 96 * 1024 * 1024;
const REASONING_TYPES = new Set(['thought', 'thinking', 'reasoning', 'redacted_thinking']);

export interface AntigravityStreamSummary {
  openingConversationId?: string;
  closingConversationId?: string;
  resultStatus?: string;
  actualModel?: string;
  actualEffort?: string;
  response?: string;
  usage?: SessionUsage;
  truncated?: boolean;
  invalid?: boolean;
  sequenceGap?: boolean;
  events: Record<string, unknown>[];
}

export interface AntigravityTranscriptRecord {
  readonly file: string;
  readonly conversationId: string;
  readonly cwd: string;
  readonly events: Record<string, unknown>[];
}

export interface VerifyAntigravityTurnInput {
  readonly expectedModel: string;
  readonly expectedEffort?: string;
  readonly cwd: string;
  readonly exitCode: number | null;
  readonly aborted: boolean;
  readonly stream: AntigravityStreamSummary;
  readonly transcript?: AntigravityTranscriptRecord;
  readonly frozenInstructions: ReadonlyMap<string, string>;
  readonly restricted?: boolean;
  readonly allowCommands?: boolean;
}

function sha256(content: Buffer | string): string {
  return createHash('sha256').update(content).digest('hex');
}

function numberField(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : undefined;
}

function extractUsage(raw: unknown): SessionUsage | undefined {
  if (!object(raw)) return undefined;
  const input = numberField(raw.input_tokens ?? raw.inputTokens ?? raw.prompt_tokens ?? raw.promptTokens);
  const cached = numberField(raw.cache_read_tokens ?? raw.cached_tokens ?? raw.cachedTokens ?? raw.cacheReadTokens);
  const output = numberField(raw.output_tokens ?? raw.outputTokens ?? raw.completion_tokens ?? raw.completionTokens);
  const reasoning = numberField(raw.reasoning_tokens ?? raw.thought_tokens ?? raw.thoughtsTokens ?? raw.reasoningTokens);
  const total = numberField(raw.total_tokens ?? raw.totalTokens) ??
    (input !== undefined || output !== undefined ? (input ?? 0) + (output ?? 0) + (reasoning ?? 0) : undefined);
  if (input === undefined && cached === undefined && output === undefined && reasoning === undefined && total === undefined) {
    return undefined;
  }
  return {
    status: 'observed',
    ...(input !== undefined ? { input } : {}),
    ...(cached !== undefined ? { cached } : {}),
    ...(output !== undefined ? { output } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(total !== undefined ? { total } : {}),
  };
}

function stripReasoning(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const kept = content.filter(item => {
    const part = row(item);
    return part.thought !== true && !REASONING_TYPES.has(String(part.type ?? ''));
  });
  return textContent(kept);
}

export function parseAntigravityNdjson(lines: readonly string[]): AntigravityStreamSummary {
  const summary: AntigravityStreamSummary = { events: [] };
  let lastStepIndex: number | undefined;

  for (const line of lines) {
    if (!line.trim()) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { summary.invalid = true; continue; }
    if (!object(parsed) || typeof parsed.type !== 'string' || summary.closingConversationId) {
      summary.invalid = true;
      continue;
    }

    const cid = typeof parsed.conversation_id === 'string'
      ? parsed.conversation_id
      : typeof parsed.conversationId === 'string'
        ? parsed.conversationId
        : undefined;

    if (parsed.type === 'init') {
      if (summary.openingConversationId || !cid) {
        summary.invalid = true;
      } else {
        summary.openingConversationId = cid;
        if (typeof parsed.model === 'string') summary.actualModel = parsed.model;
        if (typeof parsed.effort === 'string') summary.actualEffort = parsed.effort;
      }
    } else if (!summary.openingConversationId) {
      summary.invalid = true;
    }

    if (parsed.type === 'step_update') {
      const idx = numberField(parsed.step_idx ?? parsed.stepIdx ?? parsed.seq);
      if (idx !== undefined) {
        if (lastStepIndex !== undefined && idx > lastStepIndex + 1) summary.sequenceGap = true;
        lastStepIndex = Math.max(lastStepIndex ?? idx, idx);
      }
      if (parsed.truncated === true) summary.truncated = true;
    }

    if (parsed.type === 'result') {
      summary.closingConversationId = cid ?? '';
      if (typeof parsed.status === 'string') summary.resultStatus = parsed.status;
      if (typeof parsed.model === 'string') summary.actualModel = parsed.model;
      if (typeof parsed.effort === 'string') summary.actualEffort = parsed.effort;
      const usage = extractUsage(parsed.usage ?? parsed.token_usage ?? parsed.metrics);
      if (usage) summary.usage = usage;
      if (parsed.structured_output !== undefined) {
        summary.response = typeof parsed.structured_output === 'string'
          ? parsed.structured_output
          : JSON.stringify(parsed.structured_output);
      } else if (typeof parsed.response === 'string') {
        summary.response = parsed.response;
      } else if (typeof parsed.text === 'string') {
        summary.response = parsed.text;
      } else if (parsed.content !== undefined) {
        summary.response = stripReasoning(parsed.content);
      }
      if (parsed.truncated === true) summary.truncated = true;
    }

    summary.events.push(parsed);
  }
  return summary;
}

export function locateAntigravityTranscript(
  home: string,
  conversationId: string | undefined,
  cwd: string,
): AntigravityTranscriptRecord | undefined {
  if (!conversationId || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(conversationId)) return undefined;
  try {
    const realHome = realpathSync(home);
    const realCwd = realpathSync(cwd);
    const candidates = [
      path.join(realHome, '.gemini', 'antigravity-cli', 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl'),
      path.join(realHome, '.gemini', 'antigravity', 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl'),
      path.join(realHome, '.gemini', 'antigravity-cli', 'transcripts', `${conversationId}.jsonl`),
    ].filter(file => existsSync(file));

    if (candidates.length !== 1) return undefined;
    const file = candidates[0]!;
    if (!within(realHome, file) || realpathSync(file) !== file) return undefined;
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > MAX_NATIVE_RECORD_BYTES) return undefined;
    const bytes = readFileSync(file);
    if (!isUtf8(bytes)) return undefined;

    const events: Record<string, unknown>[] = [];
    let matchedWorkspace = false;
    for (const line of bytes.toString('utf8').split(/\r?\n/).filter(Boolean)) {
      const parsed: unknown = JSON.parse(line);
      if (!object(parsed)) return undefined;
      const cid = typeof parsed.conversation_id === 'string'
        ? parsed.conversation_id
        : typeof parsed.conversationId === 'string'
          ? parsed.conversationId
          : undefined;
      if (cid && cid !== conversationId) return undefined;
      if (typeof parsed.cwd === 'string' && path.isAbsolute(parsed.cwd) && realpathSync(parsed.cwd) === realCwd) {
        matchedWorkspace = true;
      }
      if (Array.isArray(parsed.workspacePaths) && parsed.workspacePaths.some(
        p => typeof p === 'string' && path.isAbsolute(p) && realpathSync(p) === realCwd,
      )) {
        matchedWorkspace = true;
      }
      events.push(parsed);
    }
    if (!matchedWorkspace) return undefined;
    return { file, conversationId, cwd: realCwd, events };
  } catch {
    return undefined;
  }
}

export function snapshotFrozenInstructions(cwd: string): Map<string, string> {
  const result = new Map<string, string>();
  const realCwd = realpathSync(cwd);
  const addFile = (absPath: string) => {
    try {
      if (!existsSync(absPath)) return;
      const real = realpathSync(absPath);
      if (!within(realCwd, real)) return;
      const stat = lstatSync(real);
      if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return;
      const rel = path.relative(realCwd, real).split(path.sep).join('/');
      result.set(rel, sha256(readFileSync(real)));
    } catch {
      // Ignore unreadable candidates; verification will treat them as unconfirmed.
    }
  };
  for (const name of ['AGENTS.md', 'GEMINI.md']) {
    addFile(path.join(realCwd, name));
  }
  for (const custRoot of ['.agents', '.agent', '_agents', '_agent']) {
    const rulesDir = path.join(realCwd, custRoot, 'rules');
    if (!existsSync(rulesDir)) continue;
    try {
      for (const entry of readdirSync(rulesDir, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith('.md')) {
          addFile(path.join(rulesDir, entry.name));
        }
      }
    } catch {
      // Ignore unreadable rule directories.
    }
  }
  return result;
}

function verifyInstructionLoading(
  events: readonly Record<string, unknown>[],
  cwd: string,
  frozen: ReadonlyMap<string, string>,
): { path: string; sha256: string }[] | undefined {
  const realCwd = realpathSync(cwd);
  const admitted: { path: string; sha256: string }[] = [];
  let sawExplicitLoadRecord = false;

  for (const event of events) {
    const loaded = event.loaded_rules ?? event.loadedRules ?? event.instruction_sources ?? event.instructionSources;
    if (!Array.isArray(loaded)) continue;
    sawExplicitLoadRecord = true;
    for (const entry of loaded) {
      if (!object(entry) || typeof entry.path !== 'string') return undefined;
      const resolved = path.isAbsolute(entry.path) ? entry.path : path.resolve(realCwd, entry.path);
      if (!within(realCwd, resolved)) return undefined;
      const rel = path.relative(realCwd, resolved).split(path.sep).join('/');
      const expected = frozen.get(rel);
      const actualDigest = typeof entry.sha256 === 'string'
        ? entry.sha256
        : typeof entry.content === 'string'
          ? sha256(entry.content)
          : undefined;
      if (!expected || !actualDigest || actualDigest !== expected) return undefined;
      admitted.push({ path: rel, sha256: actualDigest });
    }
  }

  // Never infer loading from static file presence when the native stream/transcript emits no load records.
  return sawExplicitLoadRecord ? admitted : undefined;
}

export function verifyAntigravityTurn(input: VerifyAntigravityTurnInput): SessionTurn {
  const {
    expectedModel, expectedEffort, cwd, exitCode, aborted, stream, transcript,
    frozenInstructions, restricted = false, allowCommands = false,
  } = input;
  const combinedEvents = transcript ? transcript.events : stream.events;

  const successStatuses = new Set(['SUCCESS', 'COMPLETED', 'success', 'completed']);
  const idMatch = Boolean(
    stream.openingConversationId &&
    stream.closingConversationId &&
    stream.openingConversationId === stream.closingConversationId,
  );

  let transcriptTerminalOk = true;
  if (transcript) {
    const lastResult = [...transcript.events].reverse().find(e => e.type === 'result');
    if (lastResult && typeof lastResult.status === 'string' && !successStatuses.has(lastResult.status)) {
      transcriptTerminalOk = false;
    }
  }

  const streamSucceeded = Boolean(
    !aborted &&
    exitCode === 0 &&
    !stream.invalid &&
    idMatch &&
    stream.resultStatus &&
    successStatuses.has(stream.resultStatus) &&
    transcriptTerminalOk,
  );

  const status: SessionTurn['status'] = aborted
    ? 'aborted'
    : streamSucceeded
      ? 'completed'
      : 'failed';

  const actualModel = stream.actualModel;
  const actualEffort = stream.actualEffort;
  const modelMatches = Boolean(actualModel && actualModel === expectedModel);
  const effortMatches = !expectedEffort || !actualEffort || actualEffort === expectedEffort;
  const actual: SessionTurn['actual'] = actualModel
    ? {
        agent: 'antigravity',
        model: actualModel,
        ...(actualEffort ? { effort: actualEffort } : {}),
      }
    : undefined;

  const commands: NativeCommand[] = [];
  const traceEvents: SessionTraceEvent[] = [];
  const commandDetails: { itemId: string; command: string; output: string }[] = [];
  const timeline: unknown[] = [];
  const reads: NonNullable<SessionTurn['reads']> = [];
  let observationComplete = !stream.invalid && !stream.sequenceGap && (!stream.truncated || Boolean(transcript));
  let itemSeq = 0;

  for (const event of combinedEvents) {
    if (event.type === 'init' || event.type === 'result' || event.type === 'assistant' || event.type === 'model') {
      timeline.push({
        type: event.type,
        ...(event.status !== undefined ? { status: event.status } : {}),
        ...(event.step_idx !== undefined ? { step_idx: event.step_idx } : {}),
      });
      continue;
    }
    if (event.type !== 'step_update' && event.type !== 'tool_call' && event.type !== 'tool_result') continue;
    const toolInfo = row(event.tool_info ?? event.toolCall);
    const toolName = typeof toolInfo.name === 'string'
      ? toolInfo.name
      : typeof event.step_type === 'string'
        ? event.step_type
        : undefined;
    if (!toolName) {
      if (restricted) {
        throw new CoreError('ROLE_UNEXPECTED_EVENT', 'Unverified operation in a read-only Antigravity session.');
      }
      observationComplete = false;
      continue;
    }
    const itemId = typeof event.step_id === 'string'
      ? event.step_id
      : typeof toolInfo.id === 'string'
        ? toolInfo.id
        : `item-${++itemSeq}`;
    const phase = event.phase === 'started' || event.type === 'tool_call' ? 'started' : 'finished';
    timeline.push({ type: event.type, itemId, tool: toolName, phase });

    if (toolName === 'read_file' || toolName === 'view_file') {
      const args = row(toolInfo.args);
      const rawPath = typeof args.Path === 'string'
        ? args.Path
        : typeof args.path === 'string'
          ? args.path
          : typeof toolInfo.path === 'string'
            ? toolInfo.path
            : undefined;
      const output = typeof toolInfo.output === 'string'
        ? toolInfo.output
        : typeof event.output === 'string'
          ? event.output
          : undefined;
      if (phase === 'finished' && rawPath && output !== undefined) {
        reads.push({
          itemId,
          path: path.resolve(cwd, rawPath),
          sha256: digest(output.trimEnd()),
        });
      }
      continue;
    }

    if (toolName === 'run_command' || toolName === 'command') {
      observationComplete = false;
      if (restricted && !allowCommands) {
        throw new CoreError('ROLE_UNEXPECTED_EVENT', 'Unexpected command in a read-only Antigravity session.');
      }
      const args = row(toolInfo.args);
      const commandText = typeof args.CommandLine === 'string'
        ? args.CommandLine
        : typeof args.command === 'string'
          ? args.command
          : typeof toolInfo.command === 'string'
            ? toolInfo.command
            : '';
      const commandSha256 = digest(commandText);
      const exit = numberField(toolInfo.exit_code ?? toolInfo.exitCode ?? event.exit_code ?? event.exitCode);
      commands.push({ itemId, commandSha256, phase, ...(exit !== undefined ? { exitCode: exit } : {}) });
      traceEvents.push({
        itemId,
        phase,
        kind: 'command',
        commandSha256,
        tool: toolName,
        ...(exit !== undefined ? { exitCode: exit } : {}),
      });
      if (phase === 'finished') {
        const output = typeof toolInfo.output === 'string'
          ? toolInfo.output
          : typeof event.output === 'string'
            ? event.output
            : '';
        commandDetails.push({ itemId, command: commandText, output });
      }
    } else if (toolName === 'write_file' || toolName === 'edit_file' || toolName === 'file_change') {
      observationComplete = false;
      if (restricted) {
        throw new CoreError('ROLE_UNEXPECTED_EVENT', 'Unexpected write operation in a read-only Antigravity session.');
      }
      const args = row(toolInfo.args);
      const filePath = typeof args.Path === 'string'
        ? args.Path
        : typeof args.path === 'string'
          ? args.path
          : typeof toolInfo.path === 'string'
            ? toolInfo.path
            : undefined;
      traceEvents.push({
        itemId,
        phase,
        kind: 'fileChange',
        tool: toolName,
        ...(filePath ? { path: filePath } : {}),
      });
    } else {
      observationComplete = false;
      if (restricted) {
        throw new CoreError('ROLE_UNEXPECTED_EVENT', `Unexpected operation "${toolName}" in a read-only Antigravity session.`);
      }
    }
  }

  const instructionSources = verifyInstructionLoading(combinedEvents, cwd, frozenInstructions);
  const traceComplete = Boolean(
    !stream.invalid &&
    !stream.sequenceGap &&
    (!stream.truncated || Boolean(transcript)) &&
    idMatch &&
    modelMatches &&
    effortMatches,
  );

  const reason = status === 'aborted'
    ? 'Antigravity session was cancelled.'
    : status === 'failed'
      ? (stream.invalid
          ? 'Malformed Antigravity stream-json output.'
          : !idMatch
            ? 'Opening and closing Antigravity conversation IDs did not match.'
            : !transcriptTerminalOk
              ? 'Native Antigravity transcript did not confirm completion.'
              : stream.resultStatus && !successStatuses.has(stream.resultStatus)
                ? `Antigravity reported terminal status "${stream.resultStatus}".`
                : `Antigravity exited with status ${exitCode ?? 'unknown'}.`)
      : undefined;

  return {
    status,
    threadId: stream.openingConversationId,
    turnId: stream.closingConversationId ?? stream.openingConversationId,
    ...(reason ? { reason } : {}),
    ...(actual ? { actual } : {}),
    ...(instructionSources !== undefined ? { instructionSources } : {}),
    usage: stream.usage ?? { status: 'unavailable' },
    events: traceEvents,
    details: { commands: commandDetails, timeline },
    reads,
    observationComplete: observationComplete && status === 'completed' && Boolean(stream.response?.length),
    traceComplete,
    commands,
    ...(stream.response !== undefined ? { response: stream.response } : {}),
  };
}
