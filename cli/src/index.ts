import { enableInstalledCompileCache } from '@wombat/engine/runtime';
enableInstalledCompileCache();
process.exitCode = await (await import('./cli.js')).runCli(process.argv.slice(2));
