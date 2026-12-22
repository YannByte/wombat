import {installCodex} from '../plugins/agents/codex/native/delivery.ts';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {assembleSkills} from '../plugins/interfaces/native/assembly.ts';
import {assemble,topics} from './build-codex-plugin.ts';

test('Codex delivers one Plugin and the same business guides under both entry layouts',t=>{
  const root=mkdtempSync(path.join(tmpdir(),'wombat-codex-layout-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const read=(file:string)=>readFileSync(file,'utf8');
  const guides=new Map<string,string>();
  for(const multi of [false,true]){
    const dir=path.join(root,String(multi));
    const plugin=assemble(dir,multi);
    const market=JSON.parse(read(path.join(dir,'.agents/plugins/marketplace.json')));
    assert.equal(market.plugins.length,1);
    assert.equal(path.resolve(dir,market.plugins[0].source.path),plugin);
    const manifest=JSON.parse(read(path.join(plugin,'.codex-plugin/plugin.json')));
    assert(!manifest.mcpServers&&!manifest.hooks);
    const skills=path.resolve(plugin,manifest.skills);
    const entries=readdirSync(skills);
    assert.equal(entries.length,multi?5:1);
    if(!multi)assert.deepEqual(entries,['wombat']);
    for(const name of entries){
      const folder=path.join(skills,name);
      const entry=read(path.join(folder,'SKILL.md'));
      assert(entry.includes('name: '+name+'\n'));
      assert(!entry.includes('{{'));
      assert(entry.includes('../../bin/wombat-native'));
      assert(entry.includes('/skills/<entry>/SKILL.md'));
      assert(entry.includes('requires no MCP server'));
      assert(entry.includes('Do not repeat the offer after a refusal'));
      assert(entry.includes('save this lesson')&&entry.includes('沉淀经验'));
      assert(entry.indexOf('Do not open references')<entry.indexOf('references/diagnose.md'));
      assert(entry.includes('without running commands or delegating'));
      assert(entry.includes('Automatic Skill selection is not consent'));
      assert(entry.includes('including capabilities or help'));
      assert(!existsSync(path.join(folder,'bin')));
      for(const topic of topics){
        const ref='references/'+topic+'.md';
        assert(entry.includes(']('+ref+')'));
        const guide=read(path.join(folder,ref));
        if(!multi)guides.set(topic,guide);
        assert.equal(guide,guides.get(topic));
        assert(!/\bwombat\s+(?:diagnose|improve|change|system)\b/.test(guide));
      }
    }
    assert.throws(()=>assemble(dir,multi),/EEXIST/);
  }
});

test('rebuilding a single owner changes only its guide and selects the host separately',()=>{
  const build=(host:string,override=false)=>{
    const output=new Map<string,string>();
    assembleSkills(host,false,file=>override&&file==='plugins/diagnosis/native/diagnose.md'?
      'Revised diagnosis':readFileSync(file,'utf8'),(file,value)=>output.set(file,value));
    return output;
  };
  const initial=build('Host A'),updated=build('Host A',true),different=build('Host B');
  const changed=(current:Map<string,string>)=>[...initial.keys()].filter(k=>initial.get(k)!==current.get(k));
  assert.deepEqual(changed(updated),['skills/wombat/references/diagnose.md']);
  assert.deepEqual(changed(different),['skills/wombat/SKILL.md']);
  assert.ok(!different.get('skills/wombat/SKILL.md')?.includes('Host A'));
});
test('local Codex installation keeps the source path intact and stops on failure',async()=>{
  const source="/tmp/space and ' 单元";
  const calls:string[][]=[];
  const receipt=await installCodex(source,async args=>{calls.push(args);return '{"installedPath":"/profile/plugin"}';});
  assert.equal(receipt,'/profile/plugin');
  assert.deepEqual(calls,[['plugin','marketplace','add',source,'--json'],['plugin','add','wombat@wombat-local','--json']]);
  await assert.rejects(installCodex(source,async args=>{calls.push(args);throw Error('denied');}),/denied/);
  assert.equal(calls.length,3);
  await assert.rejects(installCodex(source,async()=> '{}'),/confirm/);
});
