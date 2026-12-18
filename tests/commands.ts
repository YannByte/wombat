import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OperationInput } from '@wombat/protocol';

// Build real argv and fixture files outside the project under test.
const commands:Record<string,string>={
  case_archive:'case archive',
  case_save:'case create',
  case_draft:'case draft',
  case_export:'case export',
  case_get:'case inspect',
  case_refresh:'case refresh',
  case_list:'case search',
  case_update:'case update',
  change_apply:'change apply',
  propose:'change propose',
  change_recheck:'change recheck',
  change_reselect:'change reselect',
  change_review:'change review',
  change_undo:'change undo',
  check_findings:'check findings',
  recheck:'check recheck',
  check:'check scan',
  evaluation_assessment:'eval assessment',
  evaluation_cancel:'eval cancel',
  evaluation_pause:'eval pause',
  evaluation_plan:'eval plan',
  evaluation_rerun:'eval rerun',
  evaluation_rescore:'eval rescore',
  evaluation_resume:'eval resume',
  evaluation_run:'eval run',
  evaluation_status:'eval status',
  evaluation_stop:'eval stop',
  exploration_cancel:'explore cancel',
  exploration_pause:'explore pause',
  exploration_status:'explore status',
  exploration_stop:'explore stop',
  exploration_submit:'explore submit',
  improvement_plan:'improve plan',
  improvement_resume:'improve resume',
  improvement_start:'improve start',
  improvement_status:'improve status',
  improvement_stop:'improve stop',
  lesson_holdout:'lesson holdout',
  lesson_propose:'lesson propose',
  lesson_query:'lesson query',
  lesson_suspend:'lesson suspend',
  reflection:'reflection create',
  reflection_review:'reflection review',
  report_render:'report render',
  skill_evaluate:'skill evaluate',
  suite_cancel:'suite cancel',
  suite_pause:'suite pause',
  suite_plan:'suite plan',
  suite_resume:'suite resume',
  suite_run:'suite start',
  suite_status:'suite status',
  suite_stop:'suite stop',
  task_read:'task read',
  task_resolve:'task resolve',
};
const repeated:Record<string,string>={
  files:'input', rules:'rule', tags:'tag', configurationAgents:'agent', sourceSkillRoots:'skill-root',
  requiredInstructions:'instruction', generatedTargets:'generated-target', caseIds:'case', userFiles:'user-file',
  neighbors:'neighbor', dependencies:'dependency', currentRoles:'current-role', attemptIds:'attempt',
};

export function nativeArgs(input:OperationInput,root:string) {
  if (input.action==='lesson_confirm'||input.action==='lesson_review') {
    const {lesson,project}=input;
    return ['lesson',input.action==='lesson_review'?'review':'confirm',lesson.lessonId,'--project',project,
      ...lesson.revision?['--revision',lesson.revision]:[],'--json'];
  }
  const args=[...commands[input.action].split(' '),'--json'];
  for (const [key,value] of Object.entries(input)) {
    if (key==='action'||value===undefined) continue;
    const flag='--'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
    if (Array.isArray(value)&&repeated[key]) {
      for (const item of value) args.push('--'+repeated[key]+'='+item);
    } else if (key==='content'||value!==null&&typeof value==='object') {
      const file=join(root,randomUUID()+(key==='content'?'.txt':'.json'));
      writeFileSync(file,key==='content'?String(value):JSON.stringify(value),{mode:0o600});
      args.push(flag+'-file',file);
    } else if (key==='descriptionOnly') {
      if (value) args.push(flag);
    } else args.push(flag+'='+(value===null?'absent':value));
  }
  return args;
}
