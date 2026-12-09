import { enableInstalledCompileCache } from '@wombat/client/node/runtime';
enableInstalledCompileCache();
process.exitCode = await (await import('./cli.js')).runCli(process.argv.slice(2));
