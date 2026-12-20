import {installComponents,type Installation} from './session-components.js';
import {codexBinary,loginMode} from './login.js';
import {EventEmitter,on} from 'node:events';
import {transcript} from './transcript.js';
import { CoreError } from '@wombat/protocol/shared';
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

function configure(home:string,restricted:boolean,environment?:EnvironmentPreview,installed?:Installation) {
  if (!restricted && (environment?.permissions.network!=='none' || environment.permissions.write!=='trial-only'))
    throw new CoreError('ISOLATION_UNCONFIRMED','Codex requires an isolated trial environment.');
  prepareIsolation(home,isolationConfig(restricted?adviceProfile:trialProfile,restricted?'read':'write',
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

export const codexSessions:SessionProvider={
  reviewFiles:true,
  async bind(access,home, cwd, model, signal,settings,environment) {
    const binary = executable();
    const hash = await launcherDigest(binary, signal);
    const version = await nativeVersion({ signal }, isolationOptions(home, cwd, binary));
    const restricted=access==='read-only';
    configure(home,restricted,environment);
    await attestIsolation(home,cwd,model,binary,signal,restricted?adviceProfile:trialProfile,settings);
    return { binary, version, isolation:isolation(binary,hash) };
  },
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
      configure(home,restricted,options.access==='workspace-write'?options.environment:undefined,installed);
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
