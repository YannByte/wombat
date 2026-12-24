import {object} from '@wombat/runtime';
import {bootstrap} from './login.js';
import { StringDecoder } from 'node:string_decoder';
import packageMetadata from '../package.json' with { type: 'json' };
import { CoreError } from '@wombat/runtime/contracts';
type QueryOptions={signal?:AbortSignal};
import { spawnCodex, type CodexOptions } from './process.js';
import { stopProcess, NativeDiagnostics } from '@wombat/agent-support';

type Method = 'hooks/list' | 'thread/read' | 'account/read' | 'model/list' | 'skills/list' | 'thread/start' | 'turn/start';
type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};
const MAX_BYTES = 8 * 1024 * 1024;

/** Native JSON-RPC only. No generic RPC method crosses the product boundary. */
export async function connectCodex(query: QueryOptions, options: CodexOptions, observe?: (method: string, params: unknown) => void) {
  if (query.signal?.aborted) throw new CoreError('CANCELLED', 'Cancelled');
  const login=await bootstrap(options,query.signal);
  let child:ReturnType<typeof spawnCodex>;
  try { child=spawnCodex(['app-server'], options,login?.policy); }
  catch (error) { login?.cleanup(); throw error; }
  const exited = new Promise<void>(resolve => child.once('close', () => resolve()));
  let recordDisconnection!: (error: Error) => void;
  const disconnectedWith = new Promise<Error>(resolve => { recordDisconnection = resolve; });
  const pending = new Map<number, Pending>();
  const diagnostics = new NativeDiagnostics();
  let terminalError: Error | undefined;
  let sequence = 0,
    bytes = 0,
    closed = false;
  const fail = (error: Error) => {
    if (closed) return;
    closed = true;
    terminalError = error;
    recordDisconnection(error);
    for (const w of pending.values()) {
      clearTimeout(w.timer);
      w.reject(error);
    }
    pending.clear();
    stopProcess(child);
    cleanup();
  };
  const abort = () => fail(new CoreError('CANCELLED', 'Cancelled'));
  const disconnected = () => terminalError ?? diagnostics.error('CODEX_DISCONNECTED', 'Codex disconnected');
  const close = () => { fail(disconnected()); return exited; };
  const cleanup = () => {
    query.signal?.removeEventListener('abort', abort);
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
    process.off('exit', close);
  };
  query.signal?.addEventListener('abort', abort, { once: true });
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  process.once('exit', close);
  const receive = (raw: string) => {
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      fail(new CoreError('NATIVE_PROTOCOL_ERROR', 'Invalid native response'));
      return;
    }
    if (!message || typeof message !== 'object') return;
    if ('method' in message && typeof message.method === 'string' && observe) {
      if ('id' in message) { fail(new CoreError('CODEX_REQUEST_REJECTED', 'An isolated Skill evaluation cannot grant agent approval.')); return; }
      try { observe(message.method, 'params' in message ? message.params : undefined); }
      catch (error) { fail(error instanceof Error ? error : new CoreError('NATIVE_PROTOCOL_ERROR', 'Invalid native event.')); }
      return;
    }
    if (!('id' in message) || typeof message.id !== 'number') return;
    const w = pending.get(message.id);
    if (!w) return;
    pending.delete(message.id);
    clearTimeout(w.timer);
    if ('error' in message)
      w.reject(new CoreError('CODEX_REQUEST_REJECTED', JSON.stringify(message.error)));
    else if ('result' in message) { diagnostics.clear(); w.resolve(message.result); }
    else w.reject(new CoreError('NATIVE_PROTOCOL_ERROR', 'Invalid native response'));
  };
  const count = (chunk: Buffer | string) => {
    bytes += Buffer.byteLength(chunk);
    if (bytes > MAX_BYTES) {
      fail(new CoreError('OUTPUT_LIMIT', 'Native response too large'));
      return false;
    }
    return true;
  };
  child.stderr.on('data', (chunk: Buffer) => { if (count(chunk)) diagnostics.write(chunk); });
  const streamError = (error: Error) => { diagnostics.observe(error); close(); };
  child.stdin.on('error', streamError);
  child.stdout.on('error', streamError);
  child.on('error', (error) => { diagnostics.observe(error); fail(diagnostics.error('CODEX_UNAVAILABLE', 'Codex unavailable')); });
  child.on('close', close);
  let text = '';
  const decoder = new StringDecoder('utf8');
    child.stdout.on('data', (chunk: Buffer) => {
      if (!count(chunk)) return;
      text += decoder.write(chunk);
      let end: number;
      while ((end = text.indexOf('\n')) >= 0) {
        const row = text.slice(0, end);
        text = text.slice(end + 1);
        if (row.trim()) receive(row);
      }
    });
  const send = (value: unknown) => {
    if (closed) throw disconnected();
    const json = JSON.stringify(value);
    if (Buffer.byteLength(json) > MAX_BYTES)
      throw new CoreError('OUTPUT_LIMIT', 'Native request too large');
    child.stdin.write(json + '\n');
  };
  const request = (method: string, params: unknown) =>
    new Promise<unknown>((resolve, reject) => {
      if (closed) {
        reject(disconnected());
        return;
      }
      const id = ++sequence,
        timer = setTimeout(() => {
          pending.delete(id);
          reject(new CoreError('CODEX_TIMEOUT', 'Codex request timed out'));
        }, options.codexTimeoutMs ?? 20_000);
      pending.set(id, { resolve, reject, timer });
      try {
        send({ jsonrpc: '2.0', id, method, params });
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  try {
    if (query.signal?.aborted) {
      abort();
      throw new CoreError('CANCELLED', 'Cancelled');
    }
    await request('initialize', {
      clientInfo: { name: 'wombat', version: packageMetadata.version },
      capabilities: { experimentalApi: true },
    });
    send({ jsonrpc: '2.0', method: 'initialized' });
    if (login) {
      const reply=await request('account/read',{refreshToken:false});
      if (!object(reply) || !object(reply.account) || reply.account.type!=='chatgpt')
        throw new CoreError('LOGIN_REQUIRED','The native Codex login is unavailable.');
    }
    return { request: (method: Method, params: unknown) => request(method, params), close, disconnectedWith };
  } catch (error) {
    await close();
    throw error;
  } finally {
    try { login?.cleanup(); }
    catch {
      await close();
      throw new CoreError('ISOLATION_UNCONFIRMED','Cannot detach the Codex login reference.');
    }
  }
}
