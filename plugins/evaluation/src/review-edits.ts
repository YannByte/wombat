import type {Edit} from '@wombat/workspace';

export function editSummary(edits:readonly Edit[]){
  return edits.map(h=>({file:h.file,
    before:h.start,after:h.next,removed:h.before.length,added:h.after.length,
    ...h.before.length===1&&h.after.length===1?{original:h.before[0],replacement:h.after[0]}:{}}));
}

export function commandEdit(edits:readonly Edit[],command:string) {
  if(!command.trim())return;
  const literal=command.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const token=new RegExp('(?:^|[\\s`"\\x27(])'+literal+'(?=$|[\\s`"\\x27),.。])');
  const positions=(body:string[])=>body.flatMap((line,index)=>token.test(line)?[index]:[]);
  const matches=[];
  for(const {file,before,after,start,next} of edits){
    const a=positions(before),b=positions(after);
    if(!a.length&&!b.length)continue;
    if(a.length!==1||b.length!==1||before[a[0]]===after[b[0]])return;
    const original=before[a[0]],replacement=after[b[0]];
    matches.push({file,before:start+a[0],after:next+b[0],basis:'command_reference' as const,original,replacement});
  }
  return matches.length===1?matches[0]:undefined;
}
