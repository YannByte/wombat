import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { check, type Environment, type Profile } from './plan.ts';

export type Delivery = Record<string,string>;
export type Request =
  | { action:'execute'; profile:Profile; prompt:string; harness:string }
  | { action:'advise'; profile:Profile | {agent:'current'}; prompt:string; evidence?:Delivery }
  | { action:'probe'; profile:Profile }
  | { action:'judge'; files:Delivery };
type Execution = import('@wombat/runtime').SessionTurn;
export type Response = {
  events?:Execution['events']; commands?:NonNullable<Execution['details']>['commands'];
  traceComplete?:boolean; threadId?:string; turnId?:string; originals?:Record<string,string>;
  timeline?:unknown[]; previous?:Delivery; views?:Record<string,string>;
  version?:string; observed?:{model:string;effort:string;source:string;serviceTier?:string|null}; loaded?:string;
  tokens?:number | null; files?:Delivery; text?:string; score?:number; error?:string;
};
export type Adapter = (input:Request, signal:AbortSignal) => Promise<Response>;

function docker(args: string[], signal: AbortSignal, input = ''): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve,reject) => {
    const proc = spawn('docker', args, { stdio:['pipe','pipe','ignore'], signal, killSignal:'SIGKILL' });
    const chunks: Buffer[] = [];
    let bytes = 0;
    proc.on('error', () => reject(new Error(signal.aborted ? 'timeout' : 'Docker unavailable')));
    proc.stdout.on('data', (data:Buffer) => {
      bytes += data.length;
      if (bytes > 96 * 1024 * 1024) proc.kill('SIGKILL');
      else chunks.push(data);
    });
    proc.once('close', code => bytes > 96*1024*1024 ? reject(new Error('output limit')) : code === 0 ? resolve(Buffer.concat(chunks).toString().trim()) :
      reject(new Error('Container failed. Check Docker, image dependencies and network.')));
    proc.stdin.on('error', () => proc.kill('SIGKILL'));
    proc.stdin.end(input);
  });
}

export function verify(profile: Profile, result: Response) {
  const actual = result.observed;
  check(actual?.model && actual.effort && actual.source === 'codex.thread/start', 'unconfirmed');
  check(actual.model === profile.model && actual.effort === profile.effort, 'mismatch');
  if (profile.serviceTier) {
    check(actual.serviceTier,'unconfirmed');
    check(actual.serviceTier===profile.serviceTier,'mismatch');
  }
}

export function mounts(folder:string, id:string, action:Request['action']) {
  const task = path.join(folder, 'tasks', id);
  const pairs = [[path.join(import.meta.dirname,'container.py'),'/driver.py']];
  if (action === 'judge' || action === 'execute') pairs.push([path.join(task,'environment/workspace.tar.gz'),'/input.tar.gz']);
  if (action === 'judge') pairs.push([path.join(task,'tests'),'/tests'], [path.join(folder,'shared'),'/shared']);
  return pairs.flatMap(([src,dst]) => {
    check(!src.includes(','), 'Unsupported bind path');
    return ['--mount', `type=bind,src=${src},dst=${dst},readonly`];
  });
}

export function container(env:Extract<Environment,{image:string}>, folder:string, task:string): Adapter {
  return async (request, signal) => {
    const name = 'wombat-' + randomUUID();
    const judge = request.action === 'judge';
    let finished = false;
    try {
      const out = await docker(['run','--rm','-i','--name',name,'--pull=never','--read-only',
        '--network',judge ? 'none' : env.network,'--cpus','2','--memory','4g','--pids-limit','256',
        '--user','1000:1000','--cap-drop=ALL','--security-opt=no-new-privileges',
        '--tmpfs','/workspace:rw,uid=1000,gid=1000,size=1g','--tmpfs','/tmp:rw,size=512m',
        '--tmpfs','/logs:rw,uid=1000,gid=1000,size=128m','--workdir','/workspace',
        ...mounts(folder,task,request.action),'--entrypoint','python3',env.image,'-I','/driver.py'],
        signal, JSON.stringify(request));
      finished = true;
      const result:Response = JSON.parse(out);
      check(!result.error, result.error ?? 'invalid');
      if (!judge && env.codex) check(result.version === env.codex, 'agent drift');
      return result;
    } finally {
      // --rm handles normal exits. An interrupted Docker client can leave a running container.
      if (!finished) await docker(['rm','-f',name], AbortSignal.timeout(10000)).catch(() => {
        console.error('Could not confirm container cleanup for ' + name);
      });
    }
  };
}

export async function inspect(image:string, network:string, profiles:Profile[], signal:AbortSignal) {
  check(/^[\w][\w.:/@-]*$/.test(image) && /^[\w][\w.-]*$/.test(network), 'Supply an image and internal network');
  const short = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const id = await docker(['image','inspect','--format','{{.Id}}',image], short);
  check(/^sha256:[a-f0-9]{64}$/.test(id), 'Image digest unavailable');
  const net = await docker(['network','inspect','--format','{{.Internal}} {{.Id}}',network], short);
  check(/^true [a-f0-9]{64}$/.test(net), 'Use a dedicated internal Docker network');
  const env = { image:id, network:net.split(' ')[1], codex:'' };
  for (const profile of profiles) {
    const probe = await container(env,'','')({ action:'probe', profile }, AbortSignal.any([signal,AbortSignal.timeout(30000)]));
    verify(profile,probe);
    check(probe.version, 'Missing Codex version');
    env.codex = probe.version;
  }
  return env;
}
