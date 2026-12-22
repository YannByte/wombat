import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import path from 'node:path';
import { CoreError } from '@wombat/runtime/contracts';
import { object, within } from '@wombat/runtime';
import type { CommandExecution } from '@wombat/runtime';
import { launcherDigest } from '@wombat/agent-support';

const failure = 'Wombat shell unavailable';
const unavailable = () => new CoreError('ISOLATION_UNCONFIRMED', failure + '.');

// The native sandbox-local runner gets a Bubblewrap policy followed by argv.
// The client only transports it. No task code runs with the Agent's gateway grant.
const client = [
  "const socket = require('node:net').createConnection(process.argv[1]);",
  "process.exitCode = 125;",
  "socket.on('error', () => console.error('Wombat shell unavailable'));",
  "socket.on('connect', () => socket.write(JSON.stringify([process.cwd(), ...process.argv.slice(2)]) + '\\n'));",
  "let pending = '';",
  "socket.setEncoding('utf8').on('data', chunk => {",
  "  const lines = (pending + chunk).split('\\n'); pending = lines.pop();",
  "  for (const line of lines) {",
  "    const [channel, value] = JSON.parse(line);",
  "    if (channel === 'exit') process.exitCode = value;",
  "    else process[channel].write(Buffer.from(value, 'base64'));",
  "  }",
  "});",
].join(' ');

export function runnerConfig(socket: string) {
  return {
    runnerCommand: [realpathSync(process.execPath), '--input-type=commonjs', '-e', client, '--', socket],
    runnerFailureSignatures: [failure, 'sandbox-exec:'],
  };
}

export function shellRequest(root: string, request: unknown) {
  const prefix = ['--ro-bind','/','/','--dev','/dev','--unshare-pid','--proc','/proc','--die-with-parent',
    '--tmpfs','/tmp','--bind',root,root,'--','bash','-c'];
  if (!Array.isArray(request) || request.length !== prefix.length + 2 ||
      !request.every(x => typeof x === 'string' && !x.includes('\0')) ||
      prefix.some((value,i) => value !== request[i+1])) throw unavailable();
  if (!path.isAbsolute(request[0])) throw unavailable();
  const cwd = realpathSync(request[0]);
  if (!within(root,cwd)) throw unavailable();
  return {cwd, command: request[request.length-1]};
}

export async function prepareRunner(signal:AbortSignal) {
  const socket='/private/tmp/wombat-dsh-'+randomUUID()+'/run';
  return {socket,identity:await launcherDigest(process.execPath,signal)};
}

type Runner=Awaited<ReturnType<typeof prepareRunner>> & {root:string;exec:CommandExecution;
  component?:(request:Record<string,unknown>,signal:AbortSignal)=>Promise<string>};

function serve(socket: Socket, box: Runner, signal: AbortSignal) {
  const controller = new AbortController();
  socket.on('error',()=>socket.destroy());
  socket.on('close',()=>controller.abort());
  socket.setTimeout(5000,()=>socket.destroy());
  const send = (channel: string, data: string|number) => socket.write(JSON.stringify([channel,data])+'\n');
  return new Promise<void>(resolve => {
    let pending = '', size = 0;
    socket.once('close',resolve);
    socket.setEncoding('utf8').on('data',async chunk => {
      size += Buffer.byteLength(chunk);
      if (size > 256*1024) return socket.destroy();
      pending += chunk;
      if (!pending.includes('\n')) return;
      socket.removeAllListeners('data');
      socket.removeListener('close',resolve);
      socket.setTimeout(0);
      try {
        const request:unknown=JSON.parse(pending);
        const combined = AbortSignal.any([signal,controller.signal]);
        if (object(request) && box.component) {
          send('component',await box.component(request,combined));
          return;
        }
        const {cwd,command} = shellRequest(box.root,request);
        const code = await box.exec(cwd,command,combined,(channel,bytes)=>send(channel,Buffer.from(bytes).toString('base64')));
        send('exit',code);
      } catch {
        send('stderr',Buffer.from(failure+'\n').toString('base64'));
        send('exit',125);
      } finally {
        socket.end();
        resolve();
      }
    });
  });
}

// Keep the native runner transport scoped to this turn.
export async function withShell<T>(shell: Runner, signal: AbortSignal, run: () => Promise<T>) {
  const dir = path.dirname(shell.socket);
  const active = new Map<Socket,Promise<void>>();
  const server = createServer(socket => {
    active.set(socket,serve(socket,shell,signal).finally(()=>active.delete(socket)));
  });
  server.maxConnections = 16;
  mkdirSync(dir,{mode:0o700});
  try {
    server.listen(shell.socket);
    await once(server,'listening');
    signal.throwIfAborted();
    return await run();
  } finally {
    server.close();
    for (const socket of active.keys()) socket.destroy();
    await Promise.all(active.values());
    rmSync(dir,{recursive:true,force:true});
  }
}
