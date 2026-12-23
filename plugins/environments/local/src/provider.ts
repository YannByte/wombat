import {lstatSync,rmSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {CoreError} from '@wombat/runtime/contracts';
import {fingerprint,isMissing,within,type EnvironmentBinding,type EnvironmentProvider,type TrialEnvironment} from '@wombat/runtime';
import {discover,mountTools,pdfViews} from './tools.js';
import {probeTool,sandbox} from './command.js';

const unsafe=()=>new CoreError('ISOLATION_UNCONFIRMED','Local requires an isolated trial directory.');
const drift=()=>new CoreError('CHANGE_CONFLICT','Local tools or permissions changed. Create a new plan and baseline.');
export const revision=5;

async function inspect({home,cwd,project,signal,requirements}:Parameters<EnvironmentProvider['bind']>[0],
    expected?:EnvironmentBinding) {
  signal.throwIfAborted();
  const root=realpathSync(cwd);
  const privateHome=realpathSync(home);
  if (within(root,privateHome)||within(privateHome,root)||within(project,root)||within(project,privateHome)) throw unsafe();
  const tools=await discover(project,signal,requirements.map(tool=>tool.name));
  if (tools.some(t=>t.read.some(p=>[root,privateHome].some(dir=>within(dir,p)||within(p,dir))))) throw unsafe();
  // Reject replaced executables before even running their version checks.
  if (expected && (tools.length!==expected.tools.length || tools.some((tool,i)=>
      tool.name!==expected.tools[i].name || tool.sha256!==expected.tools[i].sha256))) throw drift();
  for (const {name,source} of requirements) {
    signal.throwIfAborted();
    const tool=tools.find(tool=>tool.name===name);
    if (!tool || !await probeTool(privateHome,tool,signal))
      throw new CoreError('ENVIRONMENT_UNAVAILABLE',source+' requires '+name+'. Check the installed tool and WOMBAT_TOOLS.');
  }
  signal.throwIfAborted();
  const mounted=mountTools(privateHome,tools);
  const tmp=path.join(privateHome,'task-tmp');
  mkdirSync(tmp,{mode:0o700});
  const {exec,isolateCommand,isolation}=await sandbox(root,tmp,mounted,signal);
  const permissions={network:'none',write:'trial-only'} as const;
  const facts={provider:'local',revision,platform:process.platform,arch:process.arch,isolation,permissions,
    tools:tools.map(({name,sha256,version})=>({name,sha256,version}))};
  const binding={...facts,fingerprint:fingerprint(facts)};
  const preview={tools:mounted,permissions,delegated:!!exec,fingerprint:binding.fingerprint};
  return {binding,preview,session:{...preview,home:privateHome,cwd:root,tmp,exec,isolateCommand},tools};
}

function relative(root:string,name:string) {
  if (path.isAbsolute(name)||name.split(/[\\/]/).some(part=>!part||part==='..'||part==='.')) throw unsafe();
  const file=path.resolve(root,name);
  if (!within(root,file)) throw unsafe();
  return file;
}

export const localEnvironment:EnvironmentProvider={
  async bind(context) {
    const {binding,preview}=await inspect(context);
    return {binding,preview};
  },
  async prepare(binding,{location,signal,project}):Promise<TrialEnvironment> {
    signal.throwIfAborted();
    const {fingerprint:recorded,...facts}=binding;
    if (binding.provider!=='local' || binding.revision!==revision || recorded!==fingerprint(facts)) throw drift();
    const {parent,home,workspace:cwd}=location;
    if (path.dirname(home)!==parent || path.dirname(cwd)!==parent || within(project,parent)) throw unsafe();
    mkdirSync(parent,{mode:0o700});
    const release=()=>rmSync(parent,{recursive:true,force:true});
    try {
      for (const dir of [home,cwd]) mkdirSync(dir,{mode:0o700});
      const requirements=binding.tools.map(({name})=>({name,source:'Plan'}));
      const current=await inspect({home,cwd,project,signal,requirements},binding);
      if (recorded!==current.binding.fingerprint) throw drift();
      const {session}=current;
      return {
        fingerprint:current.binding.fingerprint,
        session,release,
        read(name) {
          signal.throwIfAborted();
          const file=relative(session.cwd,name);
          const stat=lstatSync(file);
          if (!stat.isFile()||realpathSync(file)!==file||stat.nlink!==1||stat.size>4*1024*1024) throw unsafe();
          return readFileSync(file);
        },
        write(name,bytes,mode) {
          signal.throwIfAborted();
          const root=mode==='overlay'?session.home:session.cwd;
          const file=relative(root,name);
          let dir=root;
          for (const part of path.relative(root,file).split(path.sep).slice(0,-1)) {
            dir=path.join(dir,part);
            try {
              if (!lstatSync(dir).isDirectory()) throw unsafe();
            } catch (error) {
              if (!isMissing(error)) throw error;
              mkdirSync(dir,{mode:0o700});
            }
          }
          writeFileSync(file,bytes,{flag:'wx',mode:mode==='overlay'?0o400:mode==='executable'?0o700:0o600});
        },
        views:inputs=>pdfViews(inputs,current.tools,signal),
      };
    } catch (error) {
      release();
      throw error;
    }
  },
};
