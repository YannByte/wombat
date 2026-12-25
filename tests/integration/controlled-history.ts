import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function controlledHistory(cwd: string, dir: string, when = 1000) {
  const msg = (type: string, data: object = {}) => ({
    type: 'event_msg',
    timestamp: new Date(when).toISOString(),
    payload: { type, ...data },
  });
  function record(id: string, goal: string | undefined, actions: object[]) {
    const rows = [
      { type: 'session_meta', payload: { id, cwd, cli_version: 'fixture' } },
      msg('task_started', { turn_id: id }),
      ...(goal === undefined ? [] : [msg('user_message', { message: goal })]),
      ...actions,
      msg('task_complete', { turn_id: id }),
    ];
    writeFileSync(join(dir, id + '.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n'));
    return id + '.jsonl';
  }
  const call = (call_id: string, cmd: string, output: unknown) => [
    {
      type: 'response_item',
      payload: {
        type: 'function_call',
        name: 'exec_command',
        arguments: JSON.stringify({ cmd, workdir: cwd }),
        call_id,
      },
    },
    { type: 'response_item', payload: { type: 'function_call_output', call_id, output } },
  ];
  return { record, call, msg };
}
