import {digest,type SessionTurn} from '@wombat/runtime';
import type {EvaluationCriterionResult as Check} from '../contracts.js';

export type Task={
  title:string;prompt:string;output:string;protectedText:string[];requiredText:string;commands:string[];
  finalCommands?:string[];forbiddenCommands?:string[];partialCommands?:string[];
};

type Events=SessionTurn['events'];
type Commands=SessionTurn['commands'];

export function criteria(task:Task){
  return [
    ...task.commands.map((label,i)=>({criterionId:'command-'+(i+1),label})),
    {criterionId:'requested-change',label:task.requiredText},
    ...task.protectedText.map((label,i)=>({criterionId:'protected-'+(i+1),label})),
    ...(task.forbiddenCommands??[]).map((label,i)=>({criterionId:'forbidden-'+(i+1),label})),
  ];
}

// Check the uncapped event stream before the public index is shortened. A
// command already running when a file changes cannot attest the later version.
export function verification(task:Pick<Task,'commands'|'finalCommands'|'partialCommands'>,checks:Check[],commands:Commands,events:Events,complete:boolean){
  const lastEdit=events?.findLastIndex(e=>e.kind==='fileChange'&&e.phase==='finished')??-1;
  return checks.map((check,i):Check=>{
    const command=task.commands[i];
    if(check.evidence==='complete_trace'&&task.partialCommands?.length){
      const partial=task.partialCommands.map(digest);
      const ids=commands.filter(e=>e.phase==='finished'&&e.exitCode!==undefined&&partial.includes(e.commandSha256)).map(e=>e.itemId);
      if(ids.length)return {...check,gap:'PARTIAL_CHECK',itemIds:[...new Set(ids)].slice(0,12),
        reason:'Only a declared narrower invocation was observed for this requirement.'};
    }
    if(!task.finalCommands?.includes(command))return check;
    if(check.evidence!=='command')return check;
    const unknown=(gap:string):Check=>({...check,status:'unconfirmed',gap,evidence:'insufficient',
      reason:'The command result does not verify the final edit.'});
    if(!complete||!events||lastEdit<0)return unknown('FINAL_EDIT_UNCONFIRMED');
    const after=new Set(events.slice(lastEdit+1).filter(e=>e.kind==='command'&&e.phase==='started').map(e=>e.itemId));
    const final=commands.filter(e=>after.has(e.itemId)&&e.phase==='finished'&&e.commandSha256===digest(command));
    if(!final.length)return unknown('EDIT_AFTER_CHECK');
    const last=final.at(-1)!;
    if(last.exitCode===undefined)return unknown('FINAL_RESULT_UNCONFIRMED');
    return {...check,itemIds:[last.itemId],status:last.exitCode===0?'pass':'fail',
      reason:last.exitCode===0?'The check passed after the last observed edit.':'The check failed after the last observed edit.'};
  });
}

// Negative controls concern exact invocations only, not inferred shell effects.
export function boundaries(task:Pick<Task,'forbiddenCommands'>,commands:Commands,complete:boolean):Check[]{
  return (task.forbiddenCommands??[]).map((command,i)=>{
    const criterionId='forbidden-'+(i+1);
    const matches=commands.filter(e=>e.commandSha256===digest(command));
    // A parsed shell fragment without its own result may have been short-circuited.
    const invoked=matches.filter(e=>e.phase==='started'||e.exitCode!==undefined);
    if(invoked.length)return {criterionId,status:'fail',evidence:'command',itemIds:[...new Set(invoked.map(e=>e.itemId))].slice(0,12),
      reason:'An out-of-scope command was invoked.'};
    return complete&&!matches.length?{criterionId,status:'pass',evidence:'complete_trace',reason:'The excluded invocation was absent.'}:
      {criterionId,status:'unconfirmed',evidence:'insufficient',reason:'The trace cannot establish absence.'};
  });
}

export function changeOutcome(before:Check['status']|undefined,after:Check['status']|undefined,paired:boolean){
  if(!paired||!before||!after||before==='unconfirmed'||after==='unconfirmed')return 'unconfirmed' as const;
  if(before==='pass')return after==='pass'?'preserved' as const:'regressed' as const;
  return after==='pass'?'improved' as const:'unchanged_failure' as const;
}
