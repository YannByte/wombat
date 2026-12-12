/** Verification transport: human arguments or a generated request, never legacy command aliases. */
import { spawnSync, type SpawnSyncOptionsWithStringEncoding, type SpawnSyncReturns } from 'node:child_process';
import type { AgentRequest } from '@wombat/protocol';

export type CliInput = string[] | AgentRequest;
export function cliInvocation(input: CliInput): { args: string[]; input?: string } {
  return Array.isArray(input) ? { args: input } : { args: ['system','call'], input: JSON.stringify(input) };
}
export function spawnProductCli(entry: string, input: CliInput, options: SpawnSyncOptionsWithStringEncoding, nodeArgs: string[] = [], runtime = process.execPath): SpawnSyncReturns<string> {
  const invocation = cliInvocation(input);
  return spawnSync(runtime, [...nodeArgs, entry, ...invocation.args], { ...options, ...(invocation.input === undefined ? {} : { input: invocation.input }) });

}
