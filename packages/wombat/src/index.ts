import { enableInstalledCompileCache } from './infra/runtime.js';
enableInstalledCompileCache();
try {
  process.exitCode=await (await import('./host.js')).run(process.argv.slice(2));
} catch {
  process.stderr.write('Wombat: interface startup or cleanup failed.\n');
  process.exitCode=1;
}
