import { enableInstalledCompileCache } from './infra/runtime.js';
enableInstalledCompileCache();
process.exitCode = await (await import('./cli.js')).runCli(process.argv.slice(2));
