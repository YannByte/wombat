import {installComponents,type Installation} from './session-components.js';
import {codexBinary,loginMode} from './login.js';
import {EventEmitter,on} from 'node:events';
import {transcript} from './transcript.js';
import { CoreError } from '@wombat/runtime/contracts';
import { digest } from '@wombat/runtime';
import type { SessionEvent, SessionProvider } from '@wombat/runtime';
import { launcherDigest } from '@wombat/agent-support';
import { existsSync, realpathSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { adviceProfile, attestIsolation, openThread, skillProbeProfile, isolationConfig, isolationOptions, prepareIsolation, trialProfile } from './isolated-session.js';
import type {EnvironmentPreview} from '@wombat/runtime';
import { nativeVersion } from './process.js';

const adviceConfig = isolationConfig(adviceProfile, 'read');
const config = isolationConfig(trialProfile, 'write');

function configure(home:string,restricted:boolean,environment?:EnvironmentPreview,installed?:Installation,instructionPrefix?:string) {
  if (!restricted && (environment?.permissions.network!=='none' || environment.permissions.write!=='trial-only'))
    throw new CoreError('ISOLATION_UNCONFIRMED','Codex requires an isolated trial environment.');
  const instructions=restricted && instructionPrefix?'developer_instructions = '+JSON.stringify(instructionPrefix)+'\n':'';
  prepareIsolation(home,instructions+isolationConfig(restricted?adviceProfile:trialProfile,restricted?'read':'write',
    restricted?undefined:environment?.tools,installed));
}

function isolation(binary:string,hash:string) {
  return digest(JSON.stringify([config,adviceConfig,process.platform,process.arch,binary,hash,loginMode(binary)]));
}

function executable(): string {
  const selected = codexBinary();
  const paths = path.isAbsolute(selected) ? [selected] : (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
    .flatMap(directory => process.platform === 'win32' && !path.extname(selected)
      ? [path.resolve(directory, selected + '.exe'), path.resolve(directory, selected + '.cmd')]
      : [path.resolve(directory, selected)]);
  const found = paths.find(file => existsSync(file));
  if (!found) throw new CoreError('CODEX_UNAVAILABLE', 'Codex executable was not found.');
  return realpathSync(found);
}

// Each caller owns a temporary home and deadline. A waiter may leave without
// cancelling the probe that is still serving the original caller.
function waitForProbe(probe:Promise<string>,signal:AbortSignal) {
  return new Promise<string|undefined>((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    // If the owner failed or timed out, this caller still needs its own check.
    probe.then(resolve,()=>resolve(undefined)).finally(()=>signal.removeEventListener('abort',abort));
  });
}

// Keep only successful checks within one Cordis request. No live thread,
// process or workspace is shared between independent trials.
function preflight():SessionProvider['bind'] {
  let last:{identity:string;version?:string;checks:Map<string,Promise<string>>}|undefined;
  return async (access,home,cwd,model,signal,settings,environment)=>{
    signal.throwIfAborted();
    const binary=executable();
    const identity=isolation(binary,await launcherDigest(binary,signal));
    signal.throwIfAborted();
    const restricted=access==='read-only';
    configure(home,restricted,environment);
    if (last?.identity!==identity) last={identity,checks:new Map()};
    const facts=last;
    const key=JSON.stringify([access,model,settings?.effort,settings?.speed,
      environment?.fingerprint,environment?.tools?.read,environment?.delegated]);
    const reusable=!environment?.tools || !!environment.fingerprint;
    const verify=async()=>{
      const version=facts.version??await nativeVersion({signal},isolationOptions(home,cwd,binary));
      await attestIsolation(home,cwd,model,binary,signal,restricted?adviceProfile:trialProfile,settings);
      signal.throwIfAborted();
      facts.version=version;
      return version;
    };
    while (reusable && facts.checks.has(key)) {
      const version=await waitForProbe(facts.checks.get(key)!,signal);
      signal.throwIfAborted();
      if (version!==undefined) return {binary,version,isolation:identity};
    }
    const probe=verify();
    if (reusable) facts.checks.set(key,probe);
    try { return {binary,version:await probe,isolation:identity}; }
    catch (error) { facts.checks.delete(key); throw error; }
  };
}

export function requestSessions():SessionProvider {
  return {...codexSessions,bind:preflight()};
}

export const codexSessions:SessionProvider={
  reviewFiles:true,separateInstructions:true,
  bind:(...args)=>preflight()(...args),
  async open(options) {
    const {model,settings,access}=options;
    const {home,cwd}=options.access==='workspace-write'?options.environment:options;
    const restricted=access==='read-only';
    const files=restricted?options.files:undefined;
    if (files) {
      const directory=path.join(cwd,'evidence');
      mkdirSync(directory,{mode:0o700});
      for (const [name,base64] of Object.entries(files)) {
        if (!/^[a-z0-9]+-[a-z0-9]+\.[a-z0-9]+(?:\.txt)?$/i.test(name)) throw new CoreError('INVALID_RECORD','Invalid review file.');
        writeFileSync(path.join(directory,name),Buffer.from(base64,'base64'),{flag:'wx',mode:0o400});
      }
    }
    const profile=restricted?adviceProfile:access==='workspace-write'?trialProfile:skillProbeProfile;
    const installed=options.access==='workspace-write' && options.components?.length?
      installComponents(options.environment,options.components):undefined;
    if (options.access!=='workspace-read') {
      const {binary,isolation:expected}=options.binding;
      if (isolation(binary,await launcherDigest(binary,options.signal))!==expected)
        throw new CoreError('CHANGE_CONFLICT','Agent changed after planning.');
      configure(home,restricted,options.access==='workspace-write'?options.environment:undefined,installed,restricted?options.instructionPrefix:undefined);
    }
    const binary=access==='workspace-read'?undefined:options.binding.binary;
    const approved=access==='workspace-write'?options.binding.userFiles?.map(file=>path.join(home,file.path.slice('.codex/'.length)))??[]:[];
    const controller=new AbortController();
    const signal=AbortSignal.any([options.signal,controller.signal]);
    const stream=new EventEmitter();
    const thread=await openThread(home,cwd,model,profile,signal,binary,approved,settings,event=>stream.emit('item',event),installed);
    let active=false;
    let closing:Promise<void>|undefined;
    const close=()=>{
      if (!closing) {
        options.signal.removeEventListener('abort',close);
        stream.emit('end');
        closing=thread.close();
        controller.abort();
      }
      return closing;
    };
    options.signal.addEventListener('abort',close,{once:true});
    if (options.signal.aborted) {
      await close();
      throw new CoreError('CANCELLED','The session was cancelled.');
    }
    return {
      close,
      cancel:close,
      cumulativeTurns:true,
      async *events() {
        if (closing) return;
        for await (const [event] of on(stream,'item',{close:['end']})) yield event as SessionEvent;
      },
      async send(message) {
        if (active || closing || signal.aborted) throw new CoreError('CHANGE_CONFLICT','The session is busy or closed.');
        if (message.skill && access!=='workspace-read') throw new CoreError('INVALID_ARGUMENT','Unexpected explicit Skill input.');
        active=true;
        try {
          const input:object[]=[{type:'text',text:message.text}];
          if (message.skill) input.push({type:'skill',name:message.skill.name,path:message.skill.path});
          const turn=await thread.send(input);
          if (turn.status!=='completed') await close();
          return {...transcript(turn,cwd,restricted,!!files),instructionSources:thread.instructionSources,actual:thread.actual};
        } finally { active=false; }
      },
    };
  },
};
