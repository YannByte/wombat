import {chmodSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {build} from 'esbuild';
import {build as buildWorkspace} from './build.ts';
import {contracts} from './operation-schemas.ts';
import {resolveNodeRuntimeLicense,currentNativeTarget,sha256,type NativeTarget} from './native-platforms.ts';
import {codexDelivery,installCodex} from '../plugins/agents/codex/native/delivery.ts';
import {assembleSkills,topics,nameFor} from '../plugins/interfaces/native/assembly.ts';
export {topics,nameFor,type Topic} from '../plugins/interfaces/native/assembly.ts';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=(file:string)=>readFileSync(path.join(root,file),'utf8').trim();
const version:string=JSON.parse(read('package.json')).version;
export function assemble(directory:string,multi:boolean,sources:Record<string,{version:string;sha256:string}>={}) {
  const {marketplace,manifest,provider}=codexDelivery(version);
  const plugin=path.join(directory,provider);
  function put(file:string,value:string|object,mode=0o644){
    mkdirSync(path.dirname(file),{recursive:true});
    writeFileSync(file,(typeof value==='string'?value:JSON.stringify(value,null,2))+'\n',{flag:'wx',mode});
  }
  put(path.join(directory,'.agents/plugins/marketplace.json'),marketplace);
  put(path.join(plugin,'.codex-plugin/plugin.json'),manifest);
  const source=(file:string)=>{
    const owner=file.split('/native/')[0];
    const pkg=owner==='plugins/interfaces'?owner+'/native':owner;
    sources[file]={version:JSON.parse(read(pkg+'/package.json')).version,sha256:sha256(path.join(root,file))};
    return read(file);
  };
  assembleSkills(source('plugins/agents/codex/native/guidance.md'),multi,source,(file,value)=>put(path.join(plugin,file),value));
  mkdirSync(path.join(plugin,'bin'));
  return plugin;
}

export async function buildNativeProgram(outfile:string){
  await build({absWorkingDir:root,entryPoints:['packages/wombat/src/composition/native.ts'],
    bundle:true,platform:'node',target:'node26',format:'esm',minify:true,outfile,
    define:{NATIVE_SCHEMAS:JSON.stringify(contracts.command.oneOf)},
    banner:{js:'import {createRequire} from "node:module"; const require=createRequire(import.meta.url);'}});
}

export async function packNative(destination:string,multi=false,license?:string,
  release?:{target:NativeTarget;runtime:string;licenses:string;nodeVersion:string}){
  if(process.platform==='win32')throw Error('POSIX launcher required');
  if(existsSync(destination))throw Error('Choose a new output directory');
  mkdirSync(path.dirname(destination),{recursive:true});
  const stage=mkdtempSync(path.join(path.dirname(destination),'.codex-stage-'));
  try {
    const sources={};
    const plugin=assemble(stage,multi,sources);
    const bin=path.join(plugin,'bin');
    await buildNativeProgram(path.join(bin,'native.mjs'));
    copyFileSync(release?.runtime??process.execPath,path.join(bin,'node'));
    chmodSync(path.join(bin,'node'),0o755);
    for(const file of ['LICENSE','licenses/cordis-4.0.0-rc.15.txt']){
      copyFileSync(path.join(root,file),path.join(plugin,path.basename(file)));
    }
    const licenses=release?.licenses??path.join(root,'licenses');
    copyFileSync(path.join(licenses,'node-dependencies.txt'),path.join(plugin,'node-dependencies.txt'));
    copyFileSync(release?path.join(licenses,'node-runtime.txt'):resolveNodeRuntimeLicense(license),path.join(plugin,'node-runtime.txt'));
    copyFileSync(release?path.join(licenses,'inventory.json'):path.join(root,'docs/dependency-licenses.json'),path.join(plugin,'inventory.json'));
    writeFileSync(path.join(plugin,'THIRD_PARTY_NOTICES.md'),read('licenses/THIRD_PARTY_NOTICES.md')
      .replace('(../LICENSE)','(LICENSE)').replace('(../docs/dependency-licenses.json)','(inventory.json)')
      .replace('lib/licenses/node-runtime.txt','node-runtime.txt')+'\n');
    if(release){
      await build({absWorkingDir:root,entryPoints:['scripts/install/codex.ts'],bundle:true,platform:'node',
        target:'node26',format:'esm',outfile:path.join(stage,'install.mjs')});
    }
    copyFileSync(path.join(root,'plugins/interfaces/native/bootstrap.mjs'),path.join(bin,'bootstrap.mjs'));
    const launcher=path.join(bin,'wombat-native');
    copyFileSync(path.join(root,'plugins/interfaces/native/launcher.sh'),launcher);
    chmodSync(launcher,0o755);
    const files=['node','native.mjs','wombat-native','bootstrap.mjs'];
    const entries=[...new Set(topics.map(t=>nameFor(t,multi)))];
    const guidance=entries.flatMap(n=>['SKILL.md',...topics.map(t=>'references/'+t+'.md')].map(f=>'skills/'+n+'/'+f));
    writeFileSync(path.join(plugin,'runtime.json'),JSON.stringify({version,sources,entries,
      guidance:Object.fromEntries(guidance.map(f=>[f,sha256(path.join(plugin,f))])),nodeVersion:release?.nodeVersion??process.version,target:release?.target??currentNativeTarget(),protocol:1,
      sha256:Object.fromEntries(files.map(f=>[f,sha256(path.join(bin,f))]))},null,2)+'\n');
    renameSync(stage,destination);
  } finally {rmSync(stage,{force:true,recursive:true});}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {values}=parseArgs({args:process.argv.slice(2).filter(s=>s!=='--'),options:{
    out:{type:'string'},install:{type:'boolean'},multi:{type:'boolean'},'runtime-license':{type:'string'}}});
  const out=path.resolve(values.out??'dist/codex-local');
  if(existsSync(out))throw Error('Choose a new output directory');
  const license=resolveNodeRuntimeLicense(values['runtime-license']);
  buildWorkspace(root);
  await packNative(out,values.multi,license);
  if(values.install){
    const {runCodex}=await import('../plugins/agents/codex/dist/process.js');
    const signal=AbortSignal.timeout(60000);
    const installed=await installCodex(out,args=>runCodex(args,{signal},{cwd:root,codexTimeoutMs:30000}));
    console.log('Installed '+installed);
  }
  console.log(out);
}
