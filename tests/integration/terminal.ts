import xterm from '@xterm/headless';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import type { TestContext } from 'node:test';

// Only the terminal streams are virtual. Import the assembled CLI and use
// the same business plugins and disk records as a direct invocation.
export function terminal(
  t: TestContext,
  program: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  lang: string,
  columns = 96,
  rows = 28,
  args: string[] = [],
) {
  const source =
    'Object.assign(process.stdin,{isTTY:true,setRawMode(){}});' +
    'Object.assign(process.stdout,{isTTY:true,columns:' +
    columns +
    ',rows:' +
    rows +
    '});';
  const child = spawn(
    process.execPath,
    ['--import', 'data:text/javascript,' + encodeURIComponent(source), program, '--lang', lang, ...args],
    {
      cwd,
      env: {
        HOME: env.HOME,
        CODEX_HOME: env.CODEX_HOME,
        PATH: env.PATH,
        WOMBAT_CODEX_BIN: env.WOMBAT_CODEX_BIN,
        WOMBAT_DATA_HOME: env.WOMBAT_DATA_HOME,
        TERM: 'xterm-256color',
      },
    },
  );
  const closed = once(child, 'close');
  const screen = new xterm.Terminal({cols:columns, rows, allowProposedApi:true});
  child.stdout.on('data', chunk=>screen.write(chunk));
  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGKILL');
    await closed;
    screen.dispose();
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (s) => (output = (output + s).slice(-128000)));
  }
  const plain = () => stripVTControlCharacters(output).replace(/[ \t\r]+\n/g, '\n');
  async function see(pattern: RegExp) {
    const deadline = Date.now() + 12000;
    while (!pattern.test(plain()) && child.exitCode === null && Date.now() < deadline) await delay(20);
    assert.match(plain(), pattern);
    return plain();
  }
  return {
    see,
    plain,
    async screen(){
      await new Promise<void>(resolve=>screen.write('',resolve));
      const buffer=screen.buffer.active;
      return Array.from({length:rows},(_,i)=>buffer.getLine(buffer.viewportY+i)?.translateToString(true)).join('\n');
    },
    closed,
    press(key: string) {
      output = '';
      child.stdin.write(key);
    },
  };
}
