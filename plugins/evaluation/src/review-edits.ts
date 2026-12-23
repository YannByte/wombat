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

const instruction=(file:string)=>['AGENTS.md','CLAUDE.md','SKILL.md'].includes(file.split('/').at(-1)??'');
// A reference authorizes a location, not arbitrary adjacent prose or command arguments.
// Accept a complete instruction from a closed vocabulary or withhold both sentences.
const safeInstruction=/^(?:[-*] )?(?:(?:(?:always|optionally|never|must|please|do not) )?(?:run|execute) |(?:请|必须|务必|始终|可选|可以|不要|可按需|按需|可选地)?(?:运行|执行) ?)?(`?)(?:npm|pnpm|yarn|bun)(?: run)? (?:typecheck|test|lint|build)\1[.。]?$/i;
function excerpt(file:string,original:string,replacement:string){
  return instruction(file)&&safeInstruction.test(original)&&safeInstruction.test(replacement)
    ?{original,replacement}:{};
}

export function editSummary(diff:string){
  return hunks(diff).map(h=>({file:instruction(h.file)?h.file.split('/').at(-1):undefined,
    before:h.start,after:h.next,removed:h.before.length,added:h.after.length,
    ...h.before.length===1&&h.after.length===1?excerpt(h.file,h.before[0],h.after[0]):{}}));
}

export function commandEdit(diff:string,command:string,includeText=true) {
  if(!/^[a-z]+(?: [a-z]+){1,2}$/.test(command))return;
  const token=new RegExp('(?:^|[\\s`"\\x27(])'+command+'(?=$|[\\s`"\\x27),.。])');
  const positions=(body:string[])=>body.flatMap((line,index)=>token.test(line)?[index]:[]);
  const matches=[];
  for(const {file,before,after,start,next} of hunks(diff)){
    const a=positions(before),b=positions(after);
    if(!a.length&&!b.length)continue;
    if(a.length!==1||b.length!==1||before[a[0]]===after[b[0]])return;
    const original=before[a[0]],replacement=after[b[0]];
    matches.push({file,before:start+a[0],after:next+b[0],basis:'command_reference' as const,
      ...includeText?excerpt(file,original,replacement):{}});
  }
  return matches.length===1?matches[0]:undefined;
}
