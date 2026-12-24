// Parse only the frozen, counted hunks emitted by Workspace. Never look up live files.
type Hunk={file:string;start:number;next:number;before:string[];after:string[]};
function hunks(diff:string):Hunk[] {
  const lines=diff.split('\n');
  const result:Hunk[]=[];
  for(let i=0;i<lines.length-1;){
    const old=lines[i++],next=lines[i++];
    const header=/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(lines[i++]);
    if(!header||!next.startsWith('+++ b/'))return [];
    const file=next.slice(6);
    if(old!=='--- a/'+file&&old!=='--- /dev/null'||!file||file.startsWith('/')||
      file.split('/').includes('..')||/[\\\x00-\x1f]/.test(file))return [];
    const read=(prefix:string,count:number)=>{
      const body:string[]=[];
      while(body.length<count&&lines[i]?.startsWith(prefix)){
        body.push(lines[i++].slice(1));
        if(lines[i]==='\\ No newline at end of file')i++;
      }
      return body;
    };
    const before=read('-',Number(header[2])),after=read('+',Number(header[4]));
    if(before.length!==Number(header[2])||after.length!==Number(header[4]))return [];
    result.push({file,start:Number(header[1]),next:Number(header[3]),before,after});
  }
  return result;
}

export function editSummary(diff:string){
  return hunks(diff).map(h=>({file:h.file,
    before:h.start,after:h.next,removed:h.before.length,added:h.after.length,
    ...h.before.length===1&&h.after.length===1?{original:h.before[0],replacement:h.after[0]}:{}}));
}

export function commandEdit(diff:string,command:string) {
  if(!command.trim())return;
  const literal=command.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const token=new RegExp('(?:^|[\\s`"\\x27(])'+literal+'(?=$|[\\s`"\\x27),.。])');
  const positions=(body:string[])=>body.flatMap((line,index)=>token.test(line)?[index]:[]);
  const matches=[];
  for(const {file,before,after,start,next} of hunks(diff)){
    const a=positions(before),b=positions(after);
    if(!a.length&&!b.length)continue;
    if(a.length!==1||b.length!==1||before[a[0]]===after[b[0]])return;
    const original=before[a[0]],replacement=after[b[0]];
    matches.push({file,before:start+a[0],after:next+b[0],basis:'command_reference' as const,original,replacement});
  }
  return matches.length===1?matches[0]:undefined;
}
