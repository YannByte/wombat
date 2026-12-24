import { StringDecoder } from 'node:string_decoder';
import { CoreError } from '@wombat/runtime/contracts';

/** Recognize local OS denials. */
export function isLocalAccessDenied(error: unknown): boolean {
  return error !== null && typeof error === 'object' && 'code' in error &&
    (error.code === 'EPERM' || error.code === 'EACCES');
}

export function localAccessError(message='Local process access was denied'): CoreError {
  return new CoreError('LOCAL_ACCESS_DENIED', message);
}

/** Keep bounded diagnostic output. */
export class NativeDiagnostics {
  private readonly decoder = new StringDecoder('utf8');
  private output = '';
  private tail = '';
  private truncated = false;
  private denied = false;

  observe(error: unknown): void {
    this.denied ||= isLocalAccessDenied(error);
    this.output=String(error).slice(-2048);
  }

  clear(): void {
    this.denied = false;
    this.output = '';
    this.tail = '';
    this.truncated = false;
  }

  write(chunk: Buffer): void {
    const text=this.decoder.write(chunk);
    this.output=(this.output+text).slice(-2048);
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!this.truncated) {
        this.tail += lines[i];
        if (this.tail.length > 2048) {
          this.tail = '';
          this.truncated = true;
        } else {
          // Node's syscall diagnostic, or the equivalent native OS diagnostic.
          this.denied ||= /^sandbox-exec: sandbox_apply: (?:Operation not permitted|Permission denied)$/.test(this.tail) ||
            /^Error: (?:(?:listen|connect|bind|spawn) (?:EPERM|EACCES)\b|(?:EPERM|EACCES): .*\b(?:open|listen|connect|bind|spawn)\b)/.test(this.tail) ||
            /^Error: .*\b(?:bind|listen|connect|spawn)\b.*(?:Operation not permitted \(os error 1\)|Permission denied \(os error 13\))/.test(this.tail);
        }
      }
      if (i < lines.length - 1) {
        this.tail = '';
        this.truncated = false;
      }
    }
  }

  error(code: string, message: string): CoreError {
    return this.denied ? localAccessError(this.output||undefined) : new CoreError(code, this.output||message);
  }
}
