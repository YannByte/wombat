import {invalid,requireProject,row,sessionRoot,taskSource,turns} from '@wombat/agent-support';

export const codexSource=taskSource('codex',sessionRoot('CODEX_HOME','.codex','sessions'),(rows,project)=>{
  if (rows[0]?.type!=='session_meta') invalid();
  const header=row(rows[0].payload);
  if (!header.id) invalid();
  requireProject(header.cwd,project);
  const log=turns();
  for (const event of rows.slice(1)) {
    const payload=row(event.payload);
    if (event.type==='session_meta') invalid();
    if (event.type==='turn_context') {
      if (payload.cwd) requireProject(payload.cwd,project);
      continue;
    }
    if (event.type==='event_msg' && payload.type==='task_started') log.end();
    if (event.type==='event_msg' && payload.type==='user_message') log.start(payload.message);
    if (event.type==='response_item' && (payload.role==='assistant'||[
      'function_call','function_call_output','custom_tool_call','custom_tool_call_output','web_search_call',
    ].includes(String(payload.type)))) log.add(event);
    if (event.type==='event_msg' && [
      'user_message','agent_message','exec_command_begin','exec_command_end','patch_apply_begin',
      'patch_apply_end','mcp_tool_call_begin','mcp_tool_call_end','task_complete','turn_aborted',
    ].includes(String(payload.type))) log.add(event);
    if (event.type==='event_msg' && (payload.type==='task_complete'||payload.type==='turn_aborted')) log.end();
  }
  return log.tasks;
});
