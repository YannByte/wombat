import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { decodeSession } from './frames.js';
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
  invalid?: boolean;
  cwd?: string;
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
  const stream: DshStreamSummary = { events: [] };
  for (const line of lines) {
    if (!line.trim()) continue;
    let item: unknown;
    try { item = JSON.parse(line); } catch { stream.invalid = true; continue; }
    if (!object(item) || typeof item.type !== 'string' || stream.closingSessionId) {
      stream.invalid = true;
      continue;
    }
    if (item.type === 'session') {
      if (stream.openingSessionId || typeof item.sessionId !== 'string' || typeof item.cwd !== 'string') stream.invalid = true;
      else { stream.openingSessionId = item.sessionId; stream.cwd = item.cwd; }
    } else if (!stream.openingSessionId) stream.invalid = true;
    if (item.type === 'final') {
      if (typeof item.sessionId === 'string') stream.closingSessionId = item.sessionId;
      const kind = row(item.reason).kind;
      if (typeof kind === 'string') stream.finalReasonKind = kind;
    }
    if (item.truncated === true) stream.truncated = true;
    stream.events.push(item);
  }
  return stream;
}

// Current-generation logs are grouped by workspace and session. Reject
// aliases, multiple matches and incomplete records in the private DSH_HOME.
export function locateNativeSession(home: string, sessionId: string | undefined, cwd: string): DshNativeSessionRecord | undefined {
  if (!sessionId || !/^session-[a-zA-Z0-9-]+$/.test(sessionId)) return;
  try {
    const root = path.join(realpathSync(home),'sessions');
    if (realpathSync(root) !== root) return;
    const matches: string[] = [];
    for (const group of readdirSync(root,{withFileTypes:true})) {
      if (!group.isDirectory()) continue;
      const dir = path.join(root,group.name,sessionId);
      if (!readdirSync(path.dirname(dir),{withFileTypes:true}).some(item=>item.name===sessionId && item.isDirectory())) continue;
      for (const item of readdirSync(dir,{withFileTypes:true})) {
        if (item.isFile() && /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/.test(item.name)) matches.push(path.join(dir,item.name));
      }
    }
    const [file] = matches;
    if (!file || matches.length !== 1 || realpathSync(file) !== file) return;
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > MAX_NATIVE_RECORD_BYTES) return;
    const input = readFileSync(file);
    const bytes = file.endsWith('.zstd') ? decodeSession(input,MAX_NATIVE_RECORD_BYTES) : input;
    if (!isUtf8(bytes)) return;
    const records: unknown[] = bytes.toString('utf8').trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
    const header = records.shift();
    if (!object(header) || header.type !== 'session' || header.id !== sessionId || header.isSeeded !== false ||
        typeof header.cwd !== 'string' || !path.isAbsolute(header.cwd) || realpathSync(header.cwd) !== realpathSync(cwd) ||
        !records.every(object)) return;
    return { file, sessionId, cwd: realpathSync(cwd), header, events: records };
  } catch { return; }
}

function observedModel(events: readonly Record<string,unknown>[]): SessionTurn['actual'] {
  let model: string | undefined;
  let effort: string | undefined;
  let context = false;
  let assistant = false;
  for (const event of events) {
    const data = row(event.data);
    if (event.type === 'request/header') {
      const config = row(row(data.header).config);
      if (typeof config.provider !== 'string' || typeof config.model !== 'string' ||
          (config.reasoningEffort !== undefined && typeof config.reasoningEffort !== 'string')) return;
      const route = config.provider + '/' + config.model;
      if (model && (model !== route || effort !== config.reasoningEffort)) return;
      model = route;
      effort = config.reasoningEffort;
    } else if (event.type === 'request/context' || event.type === 'assistant/message') {
      const source = event.type === 'request/context' ? data : row(row(data.message).source);
      if (!model || typeof source.provider !== 'string' || typeof source.model !== 'string' ||
          source.provider + '/' + source.model !== model) return;
      if (event.type === 'request/context') context = true;
      else {
        if (!context || source.kind !== 'model') return;
        assistant = true;
      }
    }
  }
  if (model && assistant) return { agent:'dsh',model,...(effort ? {effort} : {}) };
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
    const usage = object(data.usage) ? data.usage : undefined;
    if (!usage) continue;
    add('input', usage.inputTokens);
    add('cached', usage.cachedInputTokens);
    add('output', usage.outputTokens);
    add('reasoning', usage.reasoningOutputTokens);
    add('total', usage.totalTokens);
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

function verifyInstructionLoading(events: readonly Record<string, unknown>[], snapshot?: ReadonlyMap<string,string>) {
  if (!snapshot) return;
  const messages = events.filter(e => e.type === 'user/message' && row(row(e.data).source).kind === 'agent-instructions');
  if (!messages.length) return snapshot.size === 0 ? [] : undefined;
  const verified = new Map<string,string>();
  for (const event of messages) {
    const data = row(event.data);
    const source = row(data.source);
    const text = textContent(data.content);
    if (source.form !== 'instructions' || !Array.isArray(source.changes) || !source.changes.length ||
        text.includes('Workspace instruction budget ') || text.includes('omitted or truncated')) return;
    for (const change of source.changes) {
      if (!object(change) || change.action !== 'set' || typeof change.path !== 'string') return;
      const file = change.path;
      const original = snapshot.get(file);
      if (original === undefined || verified.has(file)) return;
      // Native source identity is SHA-1. Also require the actual rendered
      // section, then report Wombat's fingerprint of the frozen bytes.
      const rendered = ('Instructions from: ' + file + '\n\n' + original).replaceAll('</system-reminder>', '<\\/system-reminder>');
      if (change.digest !== createHash('sha1').update(original).digest('hex') ||
          !(text.includes('\n' + rendered + '\n\n') || text.includes('\n' + rendered + '\n</system-reminder>'))) return;
      verified.set(file,digest(original));
    }
  }
  return Array.from(verified, ([path,sha256])=>({path,sha256}));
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
    (stream.cwd && (!path.isAbsolute(stream.cwd) || path.resolve(stream.cwd) !== realpathSync(cwd))) ||
    (nativeRecord && nativeRecord.cwd !== realpathSync(cwd)) ||
    (openingId && closingId && openingId !== closingId) ||
    (openingId && nativeRecord && nativeRecord.sessionId !== openingId) ||
    (closingId && nativeRecord && nativeRecord.sessionId !== closingId),
  );

  const sourceEvents = nativeRecord?.events ?? [];
  const sequenceComplete = sourceEvents.length > 0 && sourceEvents.every((event,i)=>event.seq === i);
  const starts = sourceEvents.filter(event=>event.type === 'turn/start');
  const ends = sourceEvents.filter(event=>event.type === 'turn/end');
  const end = row(ends[0]?.data);
  const nativeFinalReason = starts.length === 1 && ends.length === 1 &&
    row(starts[0]?.data).turn === 1 && end.turn === 1 && sourceEvents.indexOf(starts[0]!) < sourceEvents.indexOf(ends[0]!)
    ? row(end.reason).kind : undefined;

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
  } else if (stream.invalid || !openingId || !closingId || stream.finalReasonKind !== 'completed') {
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

  const actual = observedModel(sourceEvents);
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
  const exits = new Map<string,number>();
  const seen = new Set<string>();
  const activeCalls = new Map<string, { name: string; command?: string }>();
  let toolPairingComplete = true;
  let lastReply: string | undefined;

  for (const event of sourceEvents) {
    const data = row(event.data);
    if (event.type === 'job/settled' && data.kind === 'bash') {
      const id = row(data.toolCall).callId;
      const match = typeof data.detail === 'string' && /^exit code: (-?\d+)$/.exec(data.detail);
      if (typeof id === 'string' && match && data.status === 'completed') exits.set(id,Number(match[1]));
    }
    if (event.type === 'tool/call') {
      const callId = data.callId;
      const toolName = data.name;
      let args: unknown;
      try { args = typeof data.arguments === 'string' ? JSON.parse(data.arguments) : undefined; } catch { args = undefined; }
      if (typeof callId !== 'string' || !callId || seen.has(callId) || typeof toolName !== 'string' || !object(args)) {
        toolPairingComplete = false;
        continue;
      }
      seen.add(callId);
      const cmd = (toolName === 'bash' || toolName === 'pwsh') && typeof args.command === 'string' ? args.command : undefined;
      if ((toolName === 'bash' || toolName === 'pwsh') && !cmd) toolPairingComplete = false;
      activeCalls.set(callId, { name: toolName, command: cmd });
      timeline.push({ type: 'tool/call', seq: event.seq, callId, tool: toolName, arguments: args });
      if (cmd) {
        const commandSha256 = digest(cmd);
        commands.push({ itemId: callId, commandSha256, phase: 'started' });
        events.push({ itemId: callId, phase: 'started', kind: 'command', commandSha256, tool: toolName });
      } else if (['write','edit','apply_patch'].includes(toolName)) {
        const targetPath = typeof args.file_path === 'string' ? args.file_path : undefined;
        events.push({ itemId: callId, phase: 'started', kind: 'fileChange', tool: toolName, ...(targetPath ? { path: targetPath } : {}) });
      }
    } else if (event.type === 'tool/result') {
      const msg = row(data.message);
      const source = row(msg.source);
      if (event.surfaceOp && event.surfaceOp !== 'append') continue;
      const callId = typeof msg.toolCallId === 'string' && msg.toolCallId === source.callId ? msg.toolCallId : undefined;
      const call = callId ? activeCalls.get(callId) : undefined;
      if (!callId || !call) {
        toolPairingComplete = false;
        continue;
      }
      activeCalls.delete(callId);
      const output = extractTextWithoutReasoning(msg.content ?? data.output ?? data.content);
      const cmdExitCode = msg.isError === true ? undefined : exits.get(callId);
      timeline.push({ type:'tool/result', seq:event.seq, callId, tool:call.name, failed:msg.isError === true, exitCode:cmdExitCode, output });
      if (call.command) {
        if (cmdExitCode === undefined) toolPairingComplete = false;
        const commandSha256 = digest(call.command);
        commands.push({ itemId: callId, commandSha256, phase: 'finished', exitCode: cmdExitCode });
        events.push({ itemId: callId, phase: 'finished', kind: 'command', commandSha256, tool: call.name, exitCode: cmdExitCode });
        detailCommands.push({ itemId: callId, command: call.command, output });
      } else if (['write','edit','apply_patch'].includes(call.name)) {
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
  const instructionSources = sequenceComplete && status === 'completed' ? verifyInstructionLoading(sourceEvents, frozenInstructions) : undefined;

  // 7. Compute usage and overall trace completeness.
  const usage = sumUsage(sourceEvents);
  const traceComplete = Boolean(
    status === 'completed' &&
    !sessionMismatch &&
    Boolean(nativeRecord) &&
    sequenceComplete &&
    toolPairingComplete &&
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
