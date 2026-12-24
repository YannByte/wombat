import {spawnSync} from 'node:child_process';

const maxBlob=32*1024*1024;
const maxBatch=16*1024*1024;

function gitBatch(cwd:string,mode:string,ids:string[],maxBuffer:number){
  const result=spawnSync('git',['cat-file',mode],{cwd,input:ids.join('\n')+'\n',timeout:60000,maxBuffer});
  if(result.error||result.status!==0)throw Error('git cat-file failed: '+(result.error?.message??result.stderr?.toString().trim()));
  return result.stdout;
}

// Read by byte count, never by line. Missing objects and truncated batches fail
// the check. A binary object cannot hide the next header or a later text file.
export function* decodeBlobs(data:Buffer,ids:string[]){
  let at=0;
  for(const id of ids){
    const end=data.indexOf(10,at);
    const header=end<0?[]:data.toString('ascii',at,end).split(' ');
    const size=Number(header[2]);
    if(header.length!==3||header[0]!==id||header[1]!=='blob'||!/^\d+$/.test(header[2])||
      !Number.isSafeInteger(size)||size>maxBlob||data[end+1+size]!==10)throw Error('Invalid Git blob response for '+id);
    yield [id,data.subarray(end+1,end+1+size)] as const;
    at=end+size+2;
  }
  if(at!==data.length)throw Error('Unexpected bytes after Git blob response');
}

export function* readBlobs(cwd:string,ids:string[]){
  function* read(batch:string[]){
    if(batch.length)yield* decodeBlobs(gitBatch(cwd,'--batch',batch,maxBlob+1024),batch);
  }
  for(let start=0;start<ids.length;start+=1024){
    const group=ids.slice(start,start+1024);
    const rows=gitBatch(cwd,'--batch-check',group,256*1024).toString('ascii').trimEnd().split('\n');
    if(rows.length!==group.length)throw Error('Incomplete Git object inventory');
    let batch:string[]=[],bytes=0;
    for(const [index,id] of group.entries()){
      const [oid,type,size]=rows[index].split(' ');
      if(oid!==id||type!=='blob'||!/^\d+$/.test(size)||Number(size)>maxBlob)
        throw Error('Missing, invalid or oversized Git blob '+id);
      const cost=Number(size)+128;
      if(bytes+cost>maxBatch){
        yield* read(batch);
        batch=[];bytes=0;
      }
      batch.push(id);bytes+=cost;
    }
    yield* read(batch);
  }
}
