import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { toolCommand } from './run-tool.ts';

export function releaseOptions(argv: string[], flags: string[], usage: () => never) {
  const options = {
    version: { type: 'string' },
    branch: { type: 'string' },
    repo: { type: 'string' },
    ...Object.fromEntries(flags.map((name) => [name, { type: 'boolean' }])),
  } as const;
  let parsed;
  try {
    parsed = parseArgs({ args: argv.filter((a) => a !== '--'), options, tokens: true });
  } catch {
    return usage();
  }
  const seen = new Set<string>();
  for (const token of parsed.tokens) {
    if (token.kind !== 'option') return usage();
    if (seen.has(token.name)) throw new Error(`Duplicate release option: --${token.name}`);
    if (token.value !== undefined && (!token.value || token.value.startsWith('-'))) return usage();
    seen.add(token.name);
  }
  const { version, branch = 'main', repo: repository } = parsed.values;
  if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.startsWith('/') || branch.endsWith('/')) {
    throw new Error(`Invalid release branch: ${branch}`);
  }
  if (repository && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error(`Invalid GitHub repository: ${repository}`);
  }
  return { version, branch, repository, flags: seen };
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function releaseTools(root: string, maxBuffer: number) {
  function command(program: string, args: string[], timeout = 60_000, inherit = false) {
    return spawnSync(...toolCommand(program, args), {
      cwd: root,
      encoding: inherit ? undefined : 'utf8',
      stdio: inherit ? 'inherit' : 'pipe',
      timeout,
      maxBuffer: maxBuffer,
    });
  }

  function failure(program: string, args: string[], result: ReturnType<typeof command>): string {
    const stderr = typeof result.stderr === 'string' ? result.stderr.trim() : '';
    return result.error?.message || stderr || `exit ${String(result.status)}`;
  }

  function required(program: string, args: string[], timeout?: number): string {
    const result = command(program, args, timeout);
    if (result.error || result.status !== 0) {
      throw new Error(`${program} ${args.join(' ')} failed: ${failure(program, args, result)}`);
    }
    return String(result.stdout ?? '').trim();
  }

  function run(program: string, args: string[], timeout = 60_000): void {
    console.log(`+ ${program} ${args.join(' ')}`);
    const result = command(program, args, timeout, true);
    if (result.error || result.status !== 0) {
      throw new Error(`${program} ${args.join(' ')} failed: ${failure(program, args, result)}`);
    }
  }

  function parsedJson(program: string, args: string[], timeout?: number): unknown {
    const output = required(program, args, timeout);
    try {
      return JSON.parse(output);
    } catch {
      throw new Error(`${program} returned invalid JSON for ${args.join(' ')}`);
    }
  }

  function packageMetadata(): { version: string; repository: string } {
    const value: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (!record(value) || typeof value.version !== 'string')
      throw new Error('package.json version is missing');
    const repository =
      typeof value.repository === 'string'
        ? value.repository
        : record(value.repository) && typeof value.repository.url === 'string'
          ? value.repository.url
          : undefined;
    if (!repository) throw new Error('package.json repository URL is missing');
    return { version: value.version, repository };
  }

  return { command, required, run, parsedJson, packageMetadata, failure };
}
