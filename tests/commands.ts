import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OperationInput as Request } from '@wombat/host/contracts';

// CLI callers may omit --project. The parser must supply the working directory.
type CliInput<T> = T extends {project:string;action:'propose'|'exploration_submit'|`change_${string}`} ? Omit<T,'project'> & {project?:string} : T;
export type OperationInput = CliInput<Request>;

import {detailCommand,flag,fieldKinds} from '../plugins/interfaces/cli/src/commands/routes.js';

export function nativeArgs(input:OperationInput,root:string) {
  if (input.action==='lesson_confirm'||input.action==='lesson_review') {
    const {lesson,project}=input;
    return ['lesson',input.action==='lesson_review'?'review':'confirm',lesson.lessonId,...project?['--project',project]:[],
      ...lesson.revision?['--revision',lesson.revision]:[],'--json'];
  }
  const args=[...input.action==='check'?['diagnose']:input.action==='check_findings'?['diagnose','findings']:input.action==='recheck'?['diagnose','recheck']:detailCommand(input.action),'--json'];
  for (const [key,value] of Object.entries(input)) {
    if (key==='action'||value===undefined) continue;
    const option=flag(key);
    if (Array.isArray(value)&&fieldKinds[key]==='many') {
      for (const item of value) args.push(option+'='+item);
    } else if (key==='content'||value!==null&&typeof value==='object') {
      const file=join(root,randomUUID()+(key==='content'?'.txt':'.json'));
      writeFileSync(file,key==='content'?String(value):JSON.stringify(value),{mode:0o600});
      args.push(option,file);
    } else if (fieldKinds[key]==='boolean') {
      if (value) args.push(option);
    } else args.push(option+'='+(value===null?'absent':value));
  }
  return args;
}
