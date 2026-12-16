/** Native packaging/discovery qualification in a fresh profile; never trusts user Hooks. */
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {checkInstallation} from '@wombat/cli/operations';
import {checkBuild,sourceIdentity} from './build-identity.ts';
import {assertExternalOutputDir,runBoundedCommand} from './verify-e2e-helpers.ts';
import {stdoutFromLog} from './verify-e2e-helpers.ts';
import {installBundledPlugin} from './install-plugin-bootstrap.ts';
import {spawnProductCli} from './cli-invocation.ts';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const {values}=parseArgs({args:process.argv.slice(2).filter(a=>a!=='--'),options:{'output-dir':{type:'string'},'codex-bin':{type:'string'}}});
if(!values['output-dir']||!values['codex-bin']||!path.isAbsolute(values['codex-bin'])) throw new Error('verify:skill-native requires --output-dir ABSOLUTE_EXTERNAL_PATH --codex-bin ABSOLUTE_EXECUTABLE');
checkBuild(root);
const output=assertExternalOutputDir(root,values['output-dir']);mkdirSync(output,{recursive:true,mode:0o700});
const temp=realpathSync.native(mkdtempSync(path.join(tmpdir(),'wombat-native-install-'))),home=path.join(temp,'codex'),project=path.join(temp,'project'),data=path.join(temp,'data');
mkdirSync(path.join(home,'sessions'),{recursive:true});mkdirSync(project);
const env={...process.env,CODEX_HOME:home,WOMBAT_DATA_HOME:data};
const previous=['CODEX_HOME','WOMBAT_DATA_HOME'].map(k=>[k,process.env[k]] as const);
const report:Record<string,unknown>={format:1,status:'running',sourceSha256:sourceIdentity(root),platform:process.platform+'-'+process.arch,startedAt:new Date().toISOString(),boundaries:['Fresh Codex profile; no user credentials, configuration, source logs or trust changes.','Native installation and metadata discovery do not establish trial behavior or public distribution.']};
const save=()=>writeFileSync(path.join(output,'native-skill-report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});save();

try {
 const run=async(name:string,args:string[])=>{const log=path.join(output,name+'.log');const result=await runBoundedCommand({command:[values['codex-bin']!,...args],cwd:project,env,logFile:log,timeoutMs:15000,maxBytes:512*1024});assert.equal(result.exitCode,0,`${name}: native command failed`);assert.equal(result.timedOut,false);assert.equal(result.outputLimit,false);return stdoutFromLog(readFileSync(log,'utf8')).trim();};
 report.nativeVersion=await run('version',['--version']);
 Object.assign(process.env,{CODEX_HOME:home,WOMBAT_DATA_HOME:data});
 const options={codexBinaryPath:values['codex-bin']};
 const caller=process.cwd();
 try {
   process.chdir(project);
   const installed=await installBundledPlugin(path.join(root,'dist/skill'),{binary:values['codex-bin'],env});
   assert.equal(installed.name,'wombat');
   assert.equal(installed.discoveryVerified,true);
 } finally {process.chdir(caller);}
 const base=await checkInstallation(project,{signal:AbortSignal.timeout(10000)},options);
 assert.ok(base.runtimeChecks);
 assert.equal(base.discovery.status,'available');assert.equal(base.discovery.instances[0]?.name,'wombat:wombat');assert.equal(base.runtimeChecks[0]?.status,'compatible');
 report.installer={stage:'verified',plugin:'wombat',runtimeStatus:base.runtimeChecks[0].status};
 report.discovery={status:base.discovery.status,invocation:'$wombat:wombat'};
 const checkGuide=path.join(path.dirname(base.discovery.instances[0]!.path),'references','check.md');
 assert.match(readFileSync(checkGuide,'utf8'),/\bchange_review\b/);
 writeFileSync(path.join(project,'AGENTS.md'),'# Release\n\n1. Run `pnpm run verify:installation`.\n');
 writeFileSync(path.join(project,'package.json'),JSON.stringify({scripts:{'verify:install':'echo verified'}}));
 const check=spawnProductCli(path.join(root,'dist/wombat.js'),{method:'harness',params:{action:'check',project,rules:['workflow.entry']}},
   {cwd:project,env,encoding:'utf8',timeout:15000,maxBuffer:512*1024});
 assert.ifError(check.error);assert.equal(check.status,0,check.stderr);
 const checkReport=JSON.parse(check.stdout);
 assert.equal(checkReport.findings[0].status,'issue');assert.ok(checkReport.findings[0].repairable);
 const repair=spawnProductCli(path.join(root,'dist/wombat.js'),{method:'harness',params:{action:'improvement_repair',
   project,checkId:checkReport.checkId,findingId:checkReport.findings[0].id}},
   {cwd:project,env,encoding:'utf8',timeout:15000,maxBuffer:512*1024});
 assert.ifError(repair.error);assert.equal(repair.status,0,repair.stderr);
 assert.equal(JSON.parse(repair.stdout).reason,'RECHECK_PASSED');
 report.workspaceCheck={rule:'workflow.entry',status:'issue',repair:true};
 await run('remove',['plugin','remove','wombat@wombat-local']);
 const removed=await checkInstallation(project,{signal:AbortSignal.timeout(10000)},options);assert.equal(removed.discovery.status,'missing');
 report.removal={discovery:'missing',productDataPreserved:true};checkBuild(root);report.status='passed';
} catch(error) {report.status='failed';report.failure=error instanceof Error?error.message:String(error);process.exitCode=1;}
finally {
 for(const [k,v] of previous){if(v===undefined)delete process.env[k];else process.env[k]=v;}rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100});report.completedAt=new Date().toISOString();save();}
console.log(JSON.stringify({status:report.status,report:path.join(output,'native-skill-report.json'),failure:report.failure}));
