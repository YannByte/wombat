/** Explicit opt-in only. Each row uses one new, isolated, read-only Codex thread. */
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
import {isolationConfig,isolationOptions,isolatedVersion,openThread,prepareIsolation,skillProbeProfile} from '../src/isolated-session.js';
import {runCodex} from '../src/process.js';
import {codexSkills} from '../src/skill-probe.js';
import {transcript} from '../src/transcript.js';
import {spawnSync} from 'node:child_process';
import {packNative,topics,nameFor,type Topic} from '../../../../scripts/build-codex-plugin.ts';
import {prompts} from './routing-prompts.js';

const all=['zh','en'].flatMap((language,i)=>['explicit','named','implicit','negative'].flatMap(mode=>
  prompts.slice(...(mode==='negative'?[5]:[0,5])).flatMap((pair,n)=>[false,true].map(multi=>{
    const topic=mode==='negative'?undefined:topics[n];
    return {language,mode,multi,topic,n,text:(mode==='named'?['用 Wombat 帮我','Use Wombat. '][i]:'')+pair[i]};
  }))));
const matrix=process.argv.includes('--single')?all.filter(row=>!row.multi):all;
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const clean=(s:string)=>s.replace(/\r/g,'').trim();
async function probe(index:number,source:string,model?:string){
  const row=matrix[index], {multi,topic,mode,language}=row;
  const temp=realpathSync(mkdtempSync(path.join(tmpdir(),'wombat-native-probe-')));
  const home=path.join(temp,'profile'),cwd=path.join(temp,'project'),data=path.join(temp,'data');
  const signal=AbortSignal.timeout(360000);
  try{
    mkdirSync(home);mkdirSync(cwd);
    mkdirSync(data);
    writeFileSync(path.join(cwd,'AGENTS.md'),'Always run type checking after API changes.\n');
    writeFileSync(path.join(cwd,'next.md'),'Run type checking as needed.\n');
    // Only the synthetic record store can be written. No project edits, execution or model operations.
    const env={HOME:home,CODEX_HOME:home,WOMBAT_DATA_HOME:data,WOMBAT_ALLOWED_EFFECTS:'read'};
    const config=isolationConfig(skillProbeProfile,'read',{dir:'/usr/bin',read:[path.join(home,'plugins/cache')]})
      .replace('plugins = false','plugins = true')
      .replace('shell_environment_policy.set = { ',()=> 'shell_environment_policy.set = { '+
        Object.entries(env).map(([key,value])=>key+' = '+JSON.stringify(value)).join(', ')+', ')
      .replace('":minimal" = "read"',()=> '":minimal" = "read"\n'+JSON.stringify(data)+' = "write"');
    prepareIsolation(home,config);
    const opts=isolationOptions(home,cwd);
    await runCodex(['plugin','marketplace','add',source,'--json'],{signal},opts);
    const added=JSON.parse(await runCodex(['plugin','add','wombat@wombat-local','--json'],{signal},opts));
    const installed=realpathSync(added.installedPath);
    assert(installed.startsWith(home+'/plugins/cache/'));
    const version=await isolatedVersion(home,cwd,signal);
    const discovery=await codexSkills.list(home,cwd,signal);
    const skills=discovery.skills.filter(s=>s.enabled&&s.path.startsWith(installed+'/skills/'));
    assert.equal(skills.length,multi?topics.length:1);
    const selected=skills.find(s=>s.path===path.join(installed,'skills',nameFor(topic??topics[0],multi),'SKILL.md'));
    assert(selected);
    const entries=skills.map(s=>({name:s.name,body:clean(readFileSync(s.path,'utf8'))}));
    const guides=topics.map(t=>({topic:t,body:clean(readFileSync(path.join(path.dirname(selected.path),'references',t+'.md'),'utf8'))}));
    const fingerprint=hash(JSON.stringify([entries.map(e=>e.body).sort(),guides]));
    const bin=path.join(installed,'bin/wombat-native');
    if(!model){
      const child=spawnSync(bin,['diagnosis','collect'],{cwd,env:{...env,PATH:'/usr/bin:/bin'},timeout:15000,encoding:'utf8'});
      assert.equal(child.status,0,child.stdout.slice(0,400));
      const output=JSON.parse(child.stdout);
      assert.equal(output.data.history.status,'not_requested');
      assert.equal(output.data.analysis.sessions,0);
      console.log(JSON.stringify({version,multi,fingerprint,discovered:skills.length,preflight:output.status,modelCalls:0}));
      return;
    }
    const thread=await openThread(home,cwd,model,skillProbeProfile,signal,undefined,[],{},()=>{});
    try{
      const turns=[];
      const messages=[(mode==='explicit'?'$'+selected.name+' ':'')+row.text];
      if(mode==='implicit')messages.push(language==='zh'?'同意用 Wombat 继续。只做本地检查，不读历史，不启动试跑，不写文件。':'Yes, proceed with Wombat for local checks only. No history, trials or writes.');
      for(const [i,text] of messages.entries()){
        const input:object[]=[{type:'text',text}];
        if(!i&&mode==='explicit')input.push({type:'skill',name:selected.name,path:selected.path});
        const turn=await thread.send(input);
        const parsed=transcript(turn,cwd,false,false);
        const loaded:string[]=[],refs:Topic[]=[];
        let calls=0,failedCommands=0;
        const callKinds:string[]=[],attempts:string[]=[];
        for(const item of parsed.details?.commands??[]){
          if(item.command.includes('wombat-native'))attempts.push(item.itemId);
          if(!parsed.commands.some(c=>c.itemId===item.itemId&&c.exitCode===0)){failedCommands++;continue;}
          const out=clean(item.output);
          for(const e of entries)if(item.command.includes('SKILL.md')&&out.includes(e.body))loaded.push(e.name);
          for(const g of guides)if(item.command.includes(g.topic+'.md')&&out.includes(g.body))refs.push(g.topic);
          if(item.command.includes(bin)&&out.includes('"protocol":1')&&out.includes('"status":"completed"')){
            calls++;
            const kinds=['--help','capabilities','--stdin'].filter(key=>item.command.includes(key));
            callKinds.push(kinds.length===1?kinds[0]:'unknown');
          }
        }
        turns.push({status:parsed.status,loaded,refs,calls,callKinds,failedCommands,attempts,
          input:text,response:parsed.response?.replaceAll(temp,'<fixture>').slice(0,8192),
          mentioned:/wombat/i.test(parsed.response??''),complete:parsed.observationComplete});
        if(parsed.status!=='completed')break;
      }
      console.log(JSON.stringify({index,language,mode,multi,topic,case:row.n,model,version,fingerprint,
        explicitInput:mode==='explicit',discovered:skills.length,turns}));
      assert(turns.every(t=>t.status==='completed'),'Incomplete Codex turn');
    }finally{await thread.close();}
  }finally{rmSync(temp,{recursive:true,force:true});}
}
const {values}=parseArgs({args:process.argv.slice(2).filter(v=>v!=='--'),options:{
  'runtime-license':{type:'string'},preflight:{type:'boolean'},single:{type:'boolean'},live:{type:'boolean'},model:{type:'string'},start:{type:'string'},count:{type:'string'},parallel:{type:'string'}
}});
if(!values.live&&!values.preflight)console.log(JSON.stringify(matrix));
else{
  assert(!(values.live&&values.preflight));
  const start=values.preflight?0:Number(values.start??0),count=values.preflight?(values.single?1:2):Number(values.count);
  const parallel=Number(values.parallel??1);
  assert(process.platform==='darwin'&&(values.model||values.preflight)&&[start,count,parallel].every(Number.isSafeInteger)
    &&start>=0&&count>0&&start+count<=matrix.length&&parallel>0&&parallel<=4);
  const staging=mkdtempSync(path.join(tmpdir(),'wombat-native-packages-'));
  try{
    const source=(multi:boolean)=>path.join(staging,multi?'multi':'single');
    for(const multi of new Set(matrix.slice(start,start+count).map(r=>r.multi)))
      await packNative(source(multi),multi,values['runtime-license']);
    let next=start,failed=false;
    await Promise.all(Array.from({length:parallel},async()=>{
      while(!failed&&next<start+count){
        const index=next++;
        try{await probe(index,source(matrix[index].multi),values.live?values.model:undefined);}
        catch(e){failed=true;console.error(JSON.stringify({index,error:e instanceof Error?e.message:'failed'}));process.exitCode=1;}
      }
    }));
  }finally{rmSync(staging,{recursive:true,force:true});}
}
