type File={path:string;content:string};

// Parent labels are claims, not evidence. Keep only observable changes on the
// same path. A paraphrase may still be useful but its origin remains unknown.
export function retainedEdit(base:File[],parent:File[],merged:File[]){
  const before=new Map(base.map(f=>[f.path,f.content]));
  const result=new Map(merged.map(f=>[f.path,f.content]));
  function lines(text:string){
    const counts=new Map<string,number>();
    for(const line of text.split(/\r?\n/))if(line.trim())counts.set(line,(counts.get(line)??0)+1);
    return counts;
  }
  return parent.some(({path,content})=>{
    const source=before.get(path),after=result.get(path);
    if(after===undefined||after===source||content===source)return false;
    if(after===content)return true;
    const a=lines(source??''),b=lines(content),c=lines(after);
    for(const line of new Set([...a.keys(),...b.keys()])){
      const n=a.get(line)??0;
      if(((b.get(line)??0)-n)*((c.get(line)??0)-n)>0)return true;
    }
    return false;
  });
}
