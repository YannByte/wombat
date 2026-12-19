import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { isUtf8 } from 'node:buffer';
import {
  digest, object, within,
  type NativeCommand, type SessionTraceEvent, type SessionTurn, type SessionUsage,
} from '@wombat/runtime';
import { row, textContent } from '@wombat/agent-support';
import type { DshModelRoute } from './model.js';

const MAX_NATIVE_RECORD_BYTES = 96 * 1024 * 1024;
const REASONING_BLOCK_TYPES = new Set(['thinking', 'reasoning', 'redacted_thinking']);

export interface DshStreamSummary {
  openingSessionId?: string;
  closingSessionId?: string;
  finalReasonKind?: string;
  truncated?: boolean;
  events: Record<string, unknown>[];
}

export interface DshNativeSessionRecord {
  readonly file: string;
  readonly sessionId: string;
  readonly cwd: string;
  readonly header: Record<string, unknown>;
  readonly events: Record<string, unknown>[];
}

function stripReasoningContent(content: unknown): unknown {
  if (!Array.isArray(content)) return content;
  return content.filter(item => !REASONING_BLOCK_TYPES.has(String(row(item).type)));
}

function extractTextWithoutReasoning(content: unknown): string {
  if (typeof content === 'string') return content;
  const filtered = stripReasoningContent(content);
  return textContent(filtered);
}

export function parseNdjsonLines(lines: readonly string[]): DshStreamSummary {
  const events: Record<string, unknown>[] = [];
  let openingSessionId: string | undefined;
  let closingSessionId: string | undefined;
  let finalReasonKind: string | undefined;
  let truncated = false;

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      truncated = true;
      continue;
    }
    if (!object(parsed)) {
      truncated = true;
      continue;
    }
    events.push(parsed);
    const type = parsed.type;
    const data = row(parsed.data);
    if ((type === 'session' || type === 'session/start' || type === 'init') && typeof (parsed.sessionId ?? parsed.id ?? data.sessionId ?? data.id) === 'string') {
      const id = String(parsed.sessionId ?? parsed.id ?? data.sessionId ?? data.id);
      openingSessionId ??= id;
    }
    if (typeof parsed.sessionId === 'string') {
      openingSessionId ??= parsed.sessionId;
    }
    if (type === 'final' || type === 'session/end') {
      const endId = parsed.sessionId ?? parsed.id ?? data.sessionId ?? data.id;
      if (typeof endId === 'string') closingSessionId = endId;
      const reason = object(parsed.reason) ? parsed.reason : object(data.reason) ? data.reason : undefined;
      if (reason && typeof reason.kind === 'string') finalReasonKind = reason.kind;
    }
    if (parsed.truncated === true || data.truncated === true) truncated = true;
  }

  return { openingSessionId, closingSessionId, finalReasonKind, truncated, events };
}

/**
 * Locate the native DSH session record in the isolated DSH_HOME/sessions
 * directory strictly by matching both sessionId and canonical cwd.
 * Never infer identity from the most recent timestamp.
 */
export function locateNativeSession(
  dshHome: string,
  sessionId: string | undefined,
  cwd: string,
): DshNativeSessionRecord | undefined {
  if (!sessionId) return undefined;
  const sessionsDir = path.join(dshHome, 'sessions');
  let entries: string[];
  try {
    entries = readdirSync(sessionsDir).sort();
  } catch {
    return undefined;
  }
  const canonicalCwd = realpathSync(cwd);
  const matches: DshNativeSessionRecord[] = [];

  for (const name of entries) {
    if (!/\.jsonl(?:\.zstd)?$/.test(name)) continue;
    const file = path.join(sessionsDir, name);
    try {
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0 || stat.size > MAX_NATIVE_RECORD_BYTES) continue;
      let bytes = readFileSync(file);
      if (name.endsWith('.zstd')) {
        bytes = zstdDecompressSync(bytes, { maxOutputLength: MAX_NATIVE_RECORD_BYTES });
      }
      if (!isUtf8(bytes)) continue;
      const rows = bytes.toString('utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line) as unknown);
      if (!rows.length || !object(rows[0])) continue;
      const header = rows[0];
      if (header.type !== 'session' || header.id !== sessionId || typeof header.cwd !== 'string') continue;
      if (!path.isAbsolute(header.cwd) || realpathSync(header.cwd) !== canonicalCwd) continue;
      const events: Record<string, unknown>[] = [];
      let valid = true;
      for (const item of rows.slice(1)) {
        if (!object(item)) { valid = false; break; }
        events.push(item);
      }
      if (!valid) continue;
      matches.push({ file, sessionId, cwd: canonicalCwd, header, events });
    } catch {
      continue;
    }
  }
  // Require a unique match; ambiguity must never guess.
  return matches.length === 1 ? matches[0] : undefined;
}

interface ModelObservation {
  provider?: string;
  model?: string;
  reasoningEffort?: string;
}

function readModelObservations(events: readonly Record<string, unknown>[]): ModelObservation[] {
  const observations: ModelObservation[] = [];
  for (const event of events) {
    const data = row(event.data);
    const meta = object(event.model) ? event.model : object(data.model) ? data.model : undefined;
    if (event.type === 'model/request' || event.type === 'model/response' || event.type === 'turn/model' || event.type === 'assistant/message') {
      const provider = typeof data.provider === 'string'
        ? data.provider
        : typeof event.provider === 'string'
          ? event.provider
          : typeof meta?.provider === 'string'
            ? meta.provider
            : undefined;
      const modelName = typeof data.model === 'string'
        ? data.model
        : typeof event.model === 'string'
          ? event.model
          : typeof meta?.model === 'string'
            ? meta.model
            : typeof meta?.id === 'string'
              ? meta.id
              : undefined;
      const reasoningEffort = typeof data.reasoningEffort === 'string'
        ? data.reasoningEffort
        : typeof event.reasoningEffort === 'string'
          ? event.reasoningEffort
          : typeof meta?.reasoningEffort === 'string'
            ? meta.reasoningEffort
            : undefined;
      if (provider || modelName) {
        observations.push({ provider, model: modelName, reasoningEffort });
      }
    }
  }
  return observations;
}

function sumUsage(events: readonly Record<string, unknown>[]): SessionUsage {
  const totals: Record<'input' | 'cached' | 'output' | 'reasoning' | 'total', number | undefined> = {
    input: undefined,
    cached: undefined,
    output: undefined,
    reasoning: undefined,
    total: undefined,
  };
  let observed = false;
  const add = (key: keyof typeof totals, raw: unknown) => {
    if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) {
      totals[key] = (totals[key] ?? 0) + raw;
      observed = true;
    }
  };
  for (const event of events) {
    const data = row(event.data);
    const usage = object(event.usage) ? event.usage : object(data.usage) ? data.usage : undefined;
    if (!usage) continue;
    add('input', usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens);
    add('cached', usage.cachedInputTokens ?? usage.cache_read_input_tokens ?? usage.cached_tokens);
    add('output', usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens);
    add('reasoning', usage.reasoningOutputTokens ?? usage.reasoning_tokens);
    add('total', usage.totalTokens ?? usage.total_tokens);
  }
  if (!observed) return { status: 'unavailable' };
  const result: SessionUsage = { status: 'observed' };
  for (const key of ['input', 'cached', 'output', 'reasoning', 'total'] as const) {
    if (totals[key] !== undefined) result[key] = totals[key];
  }
  return result;
}

const MAX_INSTRUCTION_FILE_BYTES = 1024 * 1024;
const DSH_INSTRUCTION_NAMES = new Set(['AGENTS.md', 'CLAUDE.md', 'AGENTS.local.md', 'CLAUDE.local.md']);

/**
 * Capture an immutable pre-run snapshot of workspace instruction files in cwd
 * before the DSH trial starts so in-trial edits cannot spoof or break load verification.
 */
export function snapshotFrozenInstructions(cwd: string): ReadonlyMap<string, string> {
  const canonicalCwd = realpathSync(cwd);
  const result = new Map<string, string>();
  const walk = (dir: string, depth: number) => {
    if (depth > 8) return;
    let entries: string[];
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries) {
      if (name === '.git' || name === 'node_modules') continue;
      const full = path.join(dir, name);
      try {
        const stat = lstatSync(full);
        if (stat.isSymbolicLink()) continue;
        if (stat.isDirectory()) {
          walk(full, depth + 1);
        } else if (stat.isFile() && DSH_INSTRUCTION_NAMES.has(name) && stat.size <= MAX_INSTRUCTION_FILE_BYTES) {
          const real = realpathSync(full);
          if (!within(canonicalCwd, real)) continue;
          const relative = path.relative(canonicalCwd, real).split(path.sep).join('/');
          result.set(relative, readFileSync(real, 'utf8'));
        }
      } catch { /* Ignore unreadable files during pre-run snapshot. */ }
    }
  };
  walk(canonicalCwd, 0);
  return result;
}

/**
 * Verify Harness loading from the task's native `agent-instructions` messages.
 * Only full non-truncated matches against the frozen workspace copy produce
 * confirmed instructionSources entries. Truncation, omission, content mismatch,
 * or missing evidence leave instructionSources unconfirmed.
 */
function verifyInstructionLoading(
  events: readonly Record<string, unknown>[],
  cwd: string,
  frozenSnapshot?: ReadonlyMap<string, string>,
): { path: string; sha256: string }[] | undefined {
  const canonicalCwd = realpathSync(cwd);
  const instructionEvents = events.filter(event => {
    const data = row(event.data);
    const source = row(data.source);
    return event.type === 'agent-instructions' ||
      (event.type === 'user/message' && (source.kind === 'agent-instructions' || source.plugin === 'agent-instructions')) ||
      (event.type === 'context/instructions');
  });
  if (!instructionEvents.length) return undefined;

  const verified: { path: string; sha256: string }[] = [];
  let sawExplicitMessage = false;

  for (const event of instructionEvents) {
    const data = row(event.data);
    if (event.truncated === true || data.truncated === true || data.omitted === true) {
      return undefined;
    }
    const sources = Array.isArray(data.sources)
      ? data.sources
      : Array.isArray(event.sources)
        ? event.sources
        : undefined;
    if (!sources) return undefined;
    sawExplicitMessage = true;
    for (const item of sources) {
      if (!object(item) || typeof item.path !== 'string') return undefined;
      if (item.truncated === true || item.omitted === true) return undefined;
      const content = typeof item.content === 'string' ? item.content : undefined;
      if (content === undefined) return undefined;
      const absolute = path.isAbsolute(item.path) ? item.path : path.resolve(canonicalCwd, item.path);
      if (!within(canonicalCwd, absolute)) return undefined;
      const relative = path.relative(canonicalCwd, absolute).split(path.sep).join('/');
      let frozenContent: string | undefined;
      if (frozenSnapshot) {
        frozenContent = frozenSnapshot.get(relative);
      } else {
        try {
          const real = realpathSync(absolute);
          if (!within(canonicalCwd, real)) return undefined;
          frozenContent = readFileSync(real, 'utf8');
        } catch {
          return undefined;
        }
      }
      if (frozenContent === undefined) return undefined;
      // Require exact content match (trimmed or full) with the frozen revision before confirming load.
      if (content !== frozenContent && content.trim() !== frozenContent.trim()) {
        return undefined;
      }
      verified.push({ path: relative, sha256: digest(frozenContent) });
    }
  }
  return sawExplicitMessage ? verified : undefined;
}

export interface VerifyDshTurnInput {
  readonly cwd: string;
  readonly exitCode: number | null;
  readonly cancelled: boolean;
  readonly timedOut: boolean;
  readonly expectedRoute: DshModelRoute;
  readonly expectedEffort?: string;
  readonly stream: DshStreamSummary;
  readonly nativeRecord?: DshNativeSessionRecord;
  readonly frozenInstructions?: ReadonlyMap<string, string>;
}

export function verifyDshTurn(input: VerifyDshTurnInput): SessionTurn {
  const { cwd, exitCode, cancelled, timedOut, expectedRoute, expectedEffort, stream, nativeRecord, frozenInstructions } = input;
  const openingId = stream.openingSessionId;
  const closingId = stream.closingSessionId;
  const sessionId = openingId ?? closingId ?? nativeRecord?.sessionId;

  // 1. Check session identity consistency across opening, closing, and native record.
  const sessionMismatch = Boolean(
    (openingId && closingId && openingId !== closingId) ||
    (openingId && nativeRecord && nativeRecord.sessionId !== openingId) ||
    (closingId && nativeRecord && nativeRecord.sessionId !== closingId),
  );

  // 2. Check sequence continuity in native record (no sequence gaps).
  let sequenceComplete = Boolean(nativeRecord);
  if (nativeRecord) {
    let priorSeq: number | undefined;
    for (const event of nativeRecord.events) {
      if (typeof event.seq !== 'number' || !Number.isSafeInteger(event.seq) || (priorSeq !== undefined && priorSeq + 1 !== event.seq)) {
        sequenceComplete = false;
        break;
      }
      priorSeq = event.seq;
    }
  }

  // Prefer native record events for complete un-truncated recovery; fall back to stream events.
  const sourceEvents = nativeRecord ? nativeRecord.events : stream.events;
  const nativeFinal = nativeRecord?.events.findLast(event => event.type === 'final' || event.type === 'session/end');
  const nativeFinalReason = nativeFinal
    ? (object(nativeFinal.reason)
        ? nativeFinal.reason.kind
        : object(row(nativeFinal.data).reason)
          ? (row(nativeFinal.data).reason as Record<string, unknown>).kind
          : undefined)
    : undefined;

  // 3. Determine execution completion status.
  let status: SessionTurn['status'];
  let reason: string | undefined;
  if (cancelled) {
    status = 'aborted';
    reason = 'CANCELLED';
  } else if (timedOut) {
    status = 'aborted';
    reason = 'EVALUATION_TIMEOUT';
  } else if (sessionMismatch) {
    status = 'failed';
    reason = 'DSH_SESSION_MISMATCH';
  } else if (exitCode !== 0) {
    status = 'failed';
    reason = 'DSH_NONZERO_EXIT';
  } else if (!openingId || !closingId || stream.finalReasonKind !== 'completed') {
    status = stream.finalReasonKind === 'interrupted' ? 'interrupted' : 'failed';
    reason = stream.finalReasonKind ? `DSH_TERMINAL_${String(stream.finalReasonKind).toUpperCase()}` : 'DSH_INCOMPLETE_FINAL';
  } else if (!nativeRecord) {
    status = 'failed';
    reason = 'DSH_NATIVE_RECORD_MISSING';
  } else if (nativeFinalReason !== 'completed') {
    status = nativeFinalReason === 'interrupted' ? 'interrupted' : 'failed';
    reason = nativeFinalReason
      ? `DSH_NATIVE_TERMINAL_${String(nativeFinalReason).toUpperCase()}`
      : 'DSH_NATIVE_TERMINAL_UNCONFIRMED';
  } else {
    status = 'completed';
  }

  // 4. Verify actual provider, model, and reasoningEffort across every model request.
  const modelObs = readModelObservations(sourceEvents.length ? sourceEvents : stream.events);
  let actual: SessionTurn['actual'];
  if (modelObs.length > 0) {
    const first = modelObs[0]!;
    const allConsistent = modelObs.every(obs =>
      obs.provider === first.provider &&
      obs.model === first.model &&
      (expectedEffort === undefined || obs.reasoningEffort === first.reasoningEffort),
    );
    if (allConsistent && first.provider && first.model) {
      actual = {
        agent: 'dsh',
        model: `${first.provider}/${first.model}`,
        ...(first.reasoningEffort ? { effort: first.reasoningEffort } : {}),
      };
    }
  }
  const modelMatchesExpected = Boolean(
    actual &&
    actual.model === expectedRoute.canonical &&
    (expectedEffort === undefined || actual.effort === expectedEffort),
  );

  // 5. Extract tool calls, results, commands, file operations, and final assistant reply.
  const commands: NativeCommand[] = [];
  const events: SessionTraceEvent[] = [];
  const detailCommands: { itemId: string; command: string; output: string }[] = [];
  const timeline: unknown[] = [];
  const activeCalls = new Map<string, { name: string; command?: string }>();
  let toolPairingComplete = true;
  let lastReply: string | undefined;

  for (const event of sourceEvents) {
    const data = row(event.data);
    if (event.type === 'tool/call') {
      const callId = typeof data.callId === 'string' ? data.callId : typeof event.callId === 'string' ? event.callId : undefined;
      const toolName = typeof data.name === 'string' ? data.name : typeof data.tool === 'string' ? data.tool : 'tool';
      const args = object(data.arguments) ? data.arguments : object(data.input) ? data.input : {};
      const cmd = typeof args.command === 'string' ? args.command.trim() : undefined;
      if (!callId) {
        toolPairingComplete = false;
        continue;
      }
      activeCalls.set(callId, { name: toolName, command: cmd });
      timeline.push({ type: 'tool/call', seq: event.seq, callId, tool: toolName, ...(cmd ? { command: cmd } : {}) });
      if (cmd) {
        const commandSha256 = digest(cmd);
        commands.push({ itemId: callId, commandSha256, phase: 'started' });
        events.push({ itemId: callId, phase: 'started', kind: 'command', commandSha256, tool: toolName });
      } else if (['write_file', 'edit_file', 'file_write', 'apply_patch'].includes(toolName)) {
        const targetPath = typeof args.path === 'string' ? args.path : undefined;
        events.push({ itemId: callId, phase: 'started', kind: 'fileChange', tool: toolName, ...(targetPath ? { path: targetPath } : {}) });
      }
    } else if (event.type === 'tool/result') {
      const msg = row(data.message);
      const source = row(msg.source);
      const callId = typeof data.callId === 'string'
        ? data.callId
        : typeof source.callId === 'string'
          ? source.callId
          : typeof event.callId === 'string'
            ? event.callId
            : undefined;
      const call = callId ? activeCalls.get(callId) : undefined;
      if (!callId || !call) {
        toolPairingComplete = false;
        continue;
      }
      activeCalls.delete(callId);
      const output = extractTextWithoutReasoning(msg.content ?? data.output ?? data.content);
      const exitRaw = data.exitCode ?? row(data.result).exitCode ?? row(msg.metadata).exitCode;
      const cmdExitCode = typeof exitRaw === 'number' && Number.isSafeInteger(exitRaw) ? exitRaw : undefined;
      timeline.push({ type: 'tool/result', seq: event.seq, callId, tool: call.name, exitCode: cmdExitCode });
      if (call.command) {
        const commandSha256 = digest(call.command);
        commands.push({ itemId: callId, commandSha256, phase: 'finished', exitCode: cmdExitCode });
        events.push({ itemId: callId, phase: 'finished', kind: 'command', commandSha256, tool: call.name, exitCode: cmdExitCode });
        detailCommands.push({ itemId: callId, command: call.command, output });
      } else if (['write_file', 'edit_file', 'file_write', 'apply_patch'].includes(call.name)) {
        events.push({ itemId: callId, phase: 'finished', kind: 'fileChange', tool: call.name });
      }
    } else if (event.type === 'assistant/message') {
      const msg = row(data.message);
      const text = extractTextWithoutReasoning(msg.content ?? data.content ?? event.content);
      if (text) {
        lastReply = text;
        timeline.push({ type: 'assistant/message', seq: event.seq, text });
      }
    }
  }
  if (activeCalls.size > 0) toolPairingComplete = false;

  // 6. Verify instruction loading from native `agent-instructions` messages against the pre-run frozen snapshot.
  const instructionSources = verifyInstructionLoading(sourceEvents, cwd, frozenInstructions);

  // 7. Compute usage and overall trace completeness.
  const usage = sumUsage(sourceEvents.length ? sourceEvents : stream.events);
  const recoveredTruncation = !stream.truncated || Boolean(nativeRecord);
  const traceComplete = Boolean(
    status === 'completed' &&
    !sessionMismatch &&
    Boolean(nativeRecord) &&
    sequenceComplete &&
    toolPairingComplete &&
    recoveredTruncation &&
    modelMatchesExpected &&
    lastReply !== undefined,
  );

  return {
    status,
    threadId: sessionId,
    turnId: sessionId ? `${sessionId}#1` : undefined,
    ...(reason ? { reason } : {}),
    actual,
    usage,
    instructionSources,
    events,
    commands,
    response: lastReply,
    traceComplete,
    details: { commands: detailCommands, timeline },
  };
}
