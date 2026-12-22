import {createHash} from 'node:crypto';
import {createReadStream,lstatSync,readFileSync} from 'node:fs';

const file=(name)=>new URL(name,import.meta.url);
const json=(name)=>JSON.parse(readFileSync(file(name),'utf8'));
function stop(code){
  process.stdout.write(JSON.stringify({protocol:1,status:'blocked',error:{code,
    recovery:'Verify the installed Codex Plugin version and platform. Restore the complete package before continuing.'}})+'\n');
  process.exitCode=1;
}

async function verify(){
  const record=json('../runtime.json');
  if(record.version!==json('../.codex-plugin/plugin.json').version||record.protocol!==1||
    record.target!==process.platform+'-'+process.arch||record.nodeVersion!==process.version)
    return 'INCOMPATIBLE_RUNTIME';
  if(!Array.isArray(record.entries)||!record.entries.length)return 'DAMAGED_GUIDANCE';
  for(const entry of record.entries){
    if(!/^[a-z][a-z0-9-]+$/.test(entry))return 'DAMAGED_GUIDANCE';
    for(const relative of ['SKILL.md',...['diagnose','improve','compare','skill','lesson'].map(t=>'references/'+t+'.md')]){
      const key='skills/'+entry+'/'+relative;
      const url=file('../'+key);
      const stat=lstatSync(url,{throwIfNoEntry:false});
      if(!stat?.isFile()||stat.size>65536||createHash('sha256').update(readFileSync(url)).digest('hex')!==record.guidance?.[key])
        return 'DAMAGED_GUIDANCE';
    }
  }
  for(const name of ['node','native.mjs','wombat-native','bootstrap.mjs']){
    const url=file(name);
    if(!lstatSync(url).isFile())return 'DAMAGED_RUNTIME';
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(url))hash.update(chunk);
    if(hash.digest('hex')!==record.sha256[name])return 'DAMAGED_RUNTIME';
  }
}

const failure=await verify().catch(()=>'DAMAGED_RUNTIME');
if(failure)stop(failure);
else await import('./native.mjs').catch(()=>stop('UNAVAILABLE'));
