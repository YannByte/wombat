import { homedir } from 'node:os';
import path from 'node:path';
import { invalid, requireProject, row, taskSource, textContent, turns, type Row } from '@wombat/agent-support';

const PRIVATE_PART_TYPES = new Set(['thought', 'thinking', 'reasoning', 'redacted_thinking']);

function antigravityRoot(): string {
  const override = process.env.ANTIGRAVITY_HOME?.trim() || process.env.ANTIGRAVITY_APP_DATA_DIR?.trim();
  return override || path.join(homedir(), '.gemini');
}

function stripPrivateContent(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.filter(part => {
    const item = row(part);
    if (item.thought === true) return false;
    return !PRIVATE_PART_TYPES.has(String(item.type ?? ''));
  });
}

function extractUserPrompt(event: Row): string | undefined {
  if (typeof event.prompt === 'string' && event.prompt.trim()) return event.prompt;
  if (typeof event.text === 'string' && event.text.trim()) return event.text;
  if (typeof event.userMessage === 'string' && event.userMessage.trim()) return event.userMessage;
  const content = event.content ?? row(event.message).content;
  const text = textContent(stripPrivateContent(content));
  return text.trim() ? text : undefined;
}

function verifyWorkspaceBinding(event: Row, project: string): boolean {
  if (typeof event.cwd === 'string') {
    requireProject(event.cwd, project);
    return true;
  }
  if (Array.isArray(event.workspacePaths) && event.workspacePaths.length > 0) {
    let matched = false;
    for (const candidate of event.workspacePaths) {
      if (typeof candidate !== 'string') invalid();
      try {
        requireProject(candidate, project);
        matched = true;
      } catch {
        // Multi-root workspaces are accepted only if the target project is one of the bound roots.
      }
    }
    if (!matched) invalid();
    return true;
  }
  return false;
}

export function parseAntigravityTranscriptRows(rows: Row[], project: string) {
  if (!rows.length) invalid();
  const log = turns();
  let sessionId: string | undefined;
  let bound = false;

  for (const event of rows) {
    const id = typeof event.conversationId === 'string'
      ? event.conversationId
      : typeof event.conversation_id === 'string'
        ? event.conversation_id
        : undefined;
    if (id) {
      if (sessionId && sessionId !== id) invalid();
      sessionId = id;
    }

    if (verifyWorkspaceBinding(event, project)) bound = true;

    const type = typeof event.type === 'string' ? event.type : undefined;
    const role = typeof event.role === 'string'
      ? event.role
      : typeof row(event.message).role === 'string'
        ? String(row(event.message).role)
        : undefined;

    if (type === 'init' || type === 'session_start' || type === 'metadata') {
      continue;
    }
    if (type === 'user' || type === 'user_message' || (role === 'user' && type !== 'tool_result')) {
      const content = event.content ?? row(event.message).content;
      const isOnlyToolResult = Array.isArray(content) && content.length > 0 &&
        content.every(item => row(item).type === 'tool_result');
      if (!isOnlyToolResult) {
        log.start(extractUserPrompt(event));
      }
      log.add({
        type: type ?? 'user',
        ...(event.stepIdx !== undefined ? { stepIdx: event.stepIdx } : {}),
        ...(event.timestamp !== undefined ? { timestamp: event.timestamp } : {}),
        content: stripPrivateContent(content ?? extractUserPrompt(event)),
      });
      continue;
    }

    if (type === 'assistant' || type === 'model' || role === 'assistant' || role === 'model' ||
        type === 'step_update' || type === 'tool_call' || type === 'tool_result' || type === 'result') {
      const sanitized: Row = {
        type: type ?? role ?? 'event',
        ...(event.step_type !== undefined ? { step_type: event.step_type } : {}),
        ...(event.stepIdx !== undefined ? { stepIdx: event.stepIdx } : {}),
        ...(event.timestamp !== undefined ? { timestamp: event.timestamp } : {}),
        ...(event.status !== undefined ? { status: event.status } : {}),
        ...(event.tool_info !== undefined ? { tool_info: event.tool_info } : {}),
        ...(event.toolCall !== undefined ? { toolCall: event.toolCall } : {}),
      };
      if (event.content !== undefined) sanitized.content = stripPrivateContent(event.content);
      else if (row(event.message).content !== undefined) sanitized.content = stripPrivateContent(row(event.message).content);
      else if (typeof event.text === 'string') sanitized.text = event.text;
      log.add(sanitized);
      if (type === 'result') log.end();
    }
  }

  if (!bound) invalid();
  return log.tasks;
}

export const antigravitySource = taskSource('antigravity', antigravityRoot, parseAntigravityTranscriptRows);
