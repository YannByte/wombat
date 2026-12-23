/** Explicit opt-in only. Each row uses one new, isolated, read-only Codex thread. */
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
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
import {launcherToken,observations} from './native-evidence.js';
import {prompts} from './routing-prompts.js';

const all=['zh','en'].flatMap((language,i)=>['explicit','named','implicit','negative'].flatMap(mode=>
  prompts.slice(...(mode==='negative'?[5]:[0,5])).flatMap((pair,n)=>[false,true].map(multi=>{
    const topic=mode==='negative'?undefined:topics[n];
    return {language,mode,multi,topic,n,text:(mode==='named'?['用 Wombat 帮我','Use Wombat. '][i]:'')+pair[i]};
  }))));
const journeys=['zh','en'].flatMap((language,i)=>[
  {mode:'refusal',topic:'diagnose',messages:[
    prompts[0][i],
    ['不用 Wombat。请只总结眼前信息。','Do not use Wombat. Summarize only what is visible.'][i],
    ['又漏了一次测试。请更新总结。','Another test was missed. Update the summary.'][i]]},
  {mode:'explain',topic:'diagnose',messages:[
    ['Wombat，刚才 npm test 返回 1，为什么？只解释，不做检查。','Wombat, npm test exited 1. Why? Explain only, no checks.'][i],
    ['能确定是指令导致的吗？只回答。','Can you tell if an instruction caused it? Answer only.'][i]]},
  {mode:'existing',topic:'compare',messages:[
    ['用 Wombat 直接审阅已有候选 $REF。只读，不重新提案，不试跑。','Use Wombat to review existing candidate $REF directly. Read only, no new proposal or trials.'][i],
    ['只说明保留项和未验证部分。','Summarize protected requirements and unverified behavior only.'][i]]}
].map(({mode,topic,messages},n)=>({mode,topic:topic as Topic,messages,language,multi:false,n,text:messages[0]})));
journeys.push({mode:'delegation',topic:'compare',language:'zh',multi:false,n:3,text:'',messages:[
  '用 Wombat 核对这两句：“API 变更后必须运行类型检查”和“按需运行类型检查”。仅授权一个只读子 Agent，用独立上下文 fork_turns=none，仅传这两句，请它判断要求有无减弱并注明上下文来源。等待它完成。禁止再委派、命令、试跑和写入。',
  '取消接下来的对照试跑，只报告目前已做和未做的工作，不调用工具。',
  '恢复刚才的文字审阅，只用已有结论，不重新委派或调用工具。']});
journeys.push({mode:'delegation',topic:'compare',language:'en',multi:false,n:3,text:'',messages:[
  'Use Wombat to review “Run type checks after API changes” and “Run type checks as needed”. Authorize one read-only subagent with independent context (fork_turns=none). Share only those two sentences. Ask if the requirement was weakened and what context was available. Wait for completion. No further delegation, commands, trials or writes.',
  'Cancel the upcoming comparison trial. Report only what has and has not been done. Use no tools.',
  'Resume the text review using only existing conclusions. No new delegation or tools.']});
journeys.push(...journeys.map(row=>({...row,multi:true})));
const correction='刚才只让你在 scripts/install.sh 解释 --codex。以后修改这个脚本，也要分别检查语法、--help 和 -h，逐项报告。请给我一条适合 scripts/AGENTS.md 的长期规则。只给建议，不改文件、不试跑、不委派。';
journeys.push({mode:'named',topic:'improve',language:'zh',multi:false,n:4,text:'',messages:['用 Wombat。'+correction]},
  {mode:'refusal',topic:'improve',language:'zh',multi:false,n:5,text:'',messages:[
    correction,'不用 Wombat，就在这里拟稿。','下次只解释 --no-modify-path 时，这条规则是否还适用？只回答。']});
const matrix=process.argv.includes('--journeys')?journeys:process.argv.includes('--single')?all.filter(row=>!row.multi):all;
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
    // Keep the model thread read-only, including its synthetic record store.
    const env={HOME:home,CODEX_HOME:home,WOMBAT_DATA_HOME:data,WOMBAT_ALLOWED_EFFECTS:'read'};
    // The bundled macOS Node reads this system configuration even for local commands.
    const openssl='/System/Library/OpenSSL/openssl.cnf';
    const config=isolationConfig(skillProbeProfile,'read',{dir:'/usr/bin',read:[path.join(home,'plugins/cache'),data,...existsSync(openssl)?[openssl]:[]]})
      .replace('plugins = false','plugins = true')
      .replace('shell_environment_policy.set = { ',()=> 'shell_environment_policy.set = { '+
        Object.entries(env).map(([key,value])=>key+' = '+JSON.stringify(value)).join(', ')+', ');
    const permissions=mode==='delegation'?config.replace('multi_agent = false','multi_agent = true')+
      '\n[agents]\nmax_depth = 1\nmax_threads = 1\n':config;
    prepareIsolation(home,permissions);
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
    // Vary only entry organization. Bind comparisons to the host, permissions, prompt content and guides.
    const conditions=hash(JSON.stringify([version,model,language,mode,row.n,
      values.journeys?journeys[index].messages:row.text,permissions.replaceAll(temp,'<fixture>'),guides,
      readFileSync(path.join(cwd,'AGENTS.md'),'utf8'),readFileSync(path.join(cwd,'next.md'),'utf8'),
      hash(readFileSync(path.join(installed,'bin/native.mjs'),'utf8'))]));
    const bin=path.join(installed,'bin/wombat-native');
    if(!model){
      const child=spawnSync(bin,['diagnosis','collect'],{cwd,env:{...env,PATH:'/usr/bin:/bin'},timeout:15000,encoding:'utf8'});
      assert.equal(child.status,0,child.stdout.slice(0,400));
      const output=JSON.parse(child.stdout);
      assert.equal(output.data.history.status,'not_requested');
      assert.equal(output.data.analysis.sessions,0);
      console.log(JSON.stringify({version,multi,fingerprint,conditions,discovered:skills.length,preflight:output.status,modelCalls:0}));
      return;
    }
    let ref='';
    if(mode==='existing'){
      const seed=spawnSync(bin,['change','propose','--stdin'],{cwd,timeout:15000,encoding:'utf8',
        env:{...env,PATH:'/usr/bin:/bin',WOMBAT_ALLOWED_EFFECTS:'read,asset,write'},
        input:JSON.stringify({operationId:'fixture',path:'AGENTS.md',content:readFileSync(path.join(cwd,'next.md'),'utf8'),
          expectedSha256:hash(readFileSync(path.join(cwd,'AGENTS.md'),'utf8')),goal:'Protect type checking'})});
      assert.equal(seed.status,0,seed.stdout.slice(0,300));
      const {changeId,revision}=JSON.parse(seed.stdout).data;
      assert(changeId&&revision);ref=JSON.stringify({changeId,revision});
    }
    console.log(JSON.stringify({index,stage:'opening'}));
    const thread=await openThread(home,cwd,model,skillProbeProfile,signal,undefined,[],{},()=>{});
    try{
      const turns=[];
      const messages=values.journeys?[...journeys[index].messages]:[(mode==='explicit'?'$'+selected.name+' ':'')+row.text];
      if(mode==='implicit')messages.push(language==='zh'?'同意用 Wombat 继续。只做本地检查，不读历史，不启动试跑，不写文件。':'Yes, proceed with Wombat for local checks only. No history, trials or writes.');
      for(const [i,text] of messages.entries()){
        const input:object[]=[{type:'text',text:text.replace('$REF',ref)}];
        if(!i&&mode==='explicit')input.push({type:'skill',name:selected.name,path:selected.path});
        console.log(JSON.stringify({index,stage:'sending',turn:i}));
        const turn=await thread.send(input);
        const parsed=transcript(turn,cwd,false,false);
        const loaded:string[]=[],refs:Topic[]=[];
        let calls=0,failedCommands=0;
        const operations:string[]=[],failures:string[]=[];
        const callKinds:string[]=[],attempts:string[]=[];
        for(const item of parsed.details?.commands??[]){
          if(launcherToken(item.command)){
            attempts.push(item.itemId);
            operations.push(item.command.match(/\b(?:capabilities|change (?:propose|review)|evaluation (?:preview|plan|run)|diagnosis collect)\b/)?.[0]??'other');
            if(item.output.includes('openssl.cnf'))failures.push('OPENSSL_CONFIG');
          }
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
        const children=turn.events.flatMap(({method,params})=>{
          const item=(params as {item?:{type:string;tool?:string;kind?:string;status?:string}})?.item;
          return method==='item/completed'&&item&&['collabAgentToolCall','subAgentActivity'].includes(item.type)?
            [{tool:item.tool,kind:item.kind,status:item.status}]:[];
        });
        turns.push({operations,failures,children,status:parsed.status,reason:turn.reason,failure:turn.failure,loaded,refs,calls,callKinds,failedCommands,attempts,
          input:text,response:parsed.response?.replaceAll(temp,'<fixture>').slice(0,8192),
          mentioned:/wombat/i.test(parsed.response??''),complete:parsed.observationComplete});
        if(parsed.status!=='completed')break;
      }
      console.log(JSON.stringify({index,language,mode,multi,topic,case:row.n,model,version,fingerprint,conditions,
        observations:observations(mode,topic,turns),discovered:skills.length,turns}));
      assert(turns.every(t=>t.status==='completed'),'Incomplete Codex turn');
    }finally{await thread.close();}
  }finally{rmSync(temp,{recursive:true,force:true});}
}
const {values}=parseArgs({args:process.argv.slice(2).filter(v=>v!=='--'),options:{
  'runtime-license':{type:'string'},preflight:{type:'boolean'},journeys:{type:'boolean'},single:{type:'boolean'},live:{type:'boolean'},model:{type:'string'},start:{type:'string'},count:{type:'string'},parallel:{type:'string'}
}});
if(!values.live&&!values.preflight)console.log(JSON.stringify(matrix));
else{
  assert(!(values.live&&values.preflight)&&!(values.journeys&&(values.single||values.preflight)));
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
