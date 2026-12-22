import {existsSync,lstatSync,readlinkSync,realpathSync,symlinkSync,unlinkSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';
import {within} from '@wombat/runtime';
import {CoreError} from '@wombat/runtime/contracts';
import {verifyNative} from '@wombat/agent-support';
import type {CodexOptions} from './process.js';

export const desktopCodex='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';

export function codexBinary() {
  return process.env.WOMBAT_CODEX_BIN ?? (process.platform==='darwin' && existsSync(desktopCodex)?desktopCodex:'codex');
}

export function loginMode(binary:string) {
  if (process.env.CODEX_API_KEY || process.env.OPENAI_API_KEY) return 'api_key';
  if (process.platform!=='darwin' || binary!==desktopCodex) return 'unknown';
  return existsSync(loginPath())?'native':'signed_out';
}

const loginPath=()=>path.join(process.env.CODEX_HOME || path.join(homedir(),'.codex'),'auth.json');

// Only the signed app-server sees the reference, and only during initialization.
// The sandbox denies writes to its source, including rename and replacement.
export async function bootstrap(options:CodexOptions,signal?:AbortSignal) {
  const binary=options.codexBinaryPath??codexBinary();
  const home=options.codexHome;
  if (!home || loginMode(binary)!=='native') return;
  await verifyNative(binary,'2DC432GLL2','codex',signal);
  const source=loginPath();
  const info=lstatSync(source);
  const target=path.join(realpathSync(home),'auth.json');
  const cwd=options.cwd && realpathSync(options.cwd);
  if (!info.isFile() || info.uid!==process.getuid?.() || (info.mode & 0o077)!==0 ||
      !path.isAbsolute(source) || realpathSync(source)!==source || target===source ||
      !cwd || within(cwd,target) || within(cwd,source) || within(realpathSync(home),cwd))
    throw new CoreError('ISOLATION_UNCONFIRMED','Unsafe Codex login location.');
  // Seatbelt cannot reapply a profile in a sandboxed process. Only the
  // system launcher starts fresh to apply Codex's own task restrictions.
  const policy='(version 1)(allow default)(deny file-write* (subpath '+JSON.stringify(path.dirname(source))+'))'+
    '(allow process-exec (literal "/usr/bin/sandbox-exec") (with no-sandbox))';
  signal?.throwIfAborted();
  symlinkSync(source,target);
  const onExit=()=>{ try { cleanup(); } catch { /* Never remove a replacement. */ } };
  const cleanup=()=>{
    if (readlinkSync(target)!==source)
      throw new CoreError('ISOLATION_UNCONFIRMED','Codex login reference changed.');
    unlinkSync(target);
    process.off('exit',onExit);
  };
  process.once('exit',onExit);
  return {policy,cleanup};
}
