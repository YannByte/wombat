import type {Observation} from '@wombat/workspace';
import {historySource} from '@wombat/agent-support';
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
      const entry: Row = {
        type: type ?? role ?? 'event',
        ...(event.step_type !== undefined ? { step_type: event.step_type } : {}),
        ...(event.stepIdx !== undefined ? { stepIdx: event.stepIdx } : {}),
        ...(event.timestamp !== undefined ? { timestamp: event.timestamp } : {}),
        ...(event.status !== undefined ? { status: event.status } : {}),
        ...(event.tool_info !== undefined ? { tool_info: event.tool_info } : {}),
        ...(event.toolCall !== undefined ? { toolCall: event.toolCall } : {}),
      };
      if (event.content !== undefined) entry.content = stripPrivateContent(event.content);
      else if (row(event.message).content !== undefined) entry.content = stripPrivateContent(row(event.message).content);
      else if (typeof event.text === 'string') entry.text = event.text;
      log.add(entry);
      if (type === 'result') log.end();
    }
  }

  if (!bound) invalid();
  return log.tasks;
}


const str=(value:unknown)=>typeof value==='string'?value:undefined;

function projectTurn(events:Row[]):Observation[] {
  return events.map((e,i)=>{
    const tool=row(e.toolCall??e.tool_info);
    const step=typeof e.stepIdx==='number'?String(e.stepIdx):undefined;
    const base={location:String(i+1),step,call:str(tool.callId??tool.id)};
    if(e.type==='tool_call')return {...base,phase:'request',name:str(tool.name),command:str(row(tool.arguments).command)};
    if(e.type==='tool_result')return {...base,phase:'response',output:str(e.text??e.content)??JSON.stringify(e.content??tool),exit:typeof tool.exitCode==='number'?tool.exitCode:undefined};
    return {...base,phase:e.type==='step_update'?'update':e.type==='user'?'context':'submission',text:str(e.text)??textContent(e.content)};
  });
}
function completed(rows:Row[],project:string,skip:(reason:string)=>void) {
  const tasks=parseAntigravityTranscriptRows(rows,project);
  const last=rows.at(-1);
  const id=str(rows[0].conversationId??rows[0].conversation_id);
  const ended=typeof last?.timestamp==='string'?Date.parse(last.timestamp):NaN;
  if(!id||!last||!['SUCCESS','FAILED','CANCELLED'].includes(String(last.status))||tasks.length!==1||last.type!=='result'||!Number.isFinite(ended)||
    rows.some(e=>Array.isArray(e.workspacePaths)&&e.workspacePaths.length!==1||e.trial_id)){
    skip('BOUNDARIES_UNCONFIRMED');return [];
  }
  return [{id,goal:tasks[0].prompt,ended,outcome:last.status==='SUCCESS'?'completed' as const:'aborted' as const,
    events:projectTurn(tasks[0].events),gaps:['ACCEPTANCE_UNKNOWN','REQUEST_COVERAGE_UNKNOWN']}];
}

const root=antigravityRoot;
export const antigravitySource={
  ...taskSource('antigravity',root,parseAntigravityTranscriptRows),
  history:historySource(root,(rows,project)=>{
    if(rows.some(e=>Array.isArray(e.workspacePaths)&&e.workspacePaths.length!==1||e.trial_id))invalid();
    return parseAntigravityTranscriptRows(rows,project);
  },projectTurn,rows=>rows[0].conversationId??rows[0].conversation_id,completed,undefined,(file,directory)=>
    /^(?:antigravity-cli|antigravity)(?:\/|$)/.test(file)||
    !!(process.env.ANTIGRAVITY_HOME||process.env.ANTIGRAVITY_APP_DATA_DIR)&&!directory&&!file.includes('/')),
};
