import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { check, configurations, digest, directory, home, makePlan, suiteName, withDataset, read, save, rescorePlan, type Plan } from './plan.ts';
import { executeJob, runJobs } from './parallel.ts';
import { inspect } from './docker.ts';
import { report } from './report.ts';
import { inspectLocal, localAdapter } from './native.ts';
import { pairKey, runPair, loadState, importSelection, type Answer } from './run.ts';

const help = `corepack pnpm benchmark:workbuddy -- <command> [options]
  doctor | plan  --suite office|code|web --agent codex --model gpt-6.1-terra --effort medium
                 [--speed fast] [--config roles.yaml] [--set smoke|development|holdout] [--task DEVELOPMENT_ID] [--group single-rsi|multi-rsi|first-proposal]
                 [--runtime local | --image IMAGE --network INTERNAL_NETWORK]
                 [--improver codex --improver-model ID --improver-effort high | --improver current]
  run | resume --plan SHA256 [--jobs 1..8]
  report | review | rescore --plan SHA256
  resume --plan SHA256 --answer REVIEW_KEY   (read JSON result from stdin)
Build the workspace first. Plan without a target previews tasks offline.
Use comma-separated efforts for separate plans. The improver defaults to codex gpt-6.1-terra high.
Office and Code use offline rule checks. Web uses a separate public static assessment only. Results stay in ${home}.`;
const print = (value:unknown) => console.log(JSON.stringify(value,null,2));
const controller = new AbortController();
for (const name of ['SIGTERM','SIGINT']) process.once(name,()=>controller.abort());

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--') args.shift();
  const command = args.shift();
  if (!command || command === '--help') return console.log(help);
  const starting = command === 'doctor' || command === 'plan';
  check(starting || ['run','resume','report','review','rescore'].includes(command),help);
  const keys = starting ? ['config','speed','agent','model','effort','suite','set','task','group','image','network','runtime','improver','improver-model','improver-effort'] : command === 'resume' ? ['plan','answer','jobs'] : command==='run' ? ['plan','jobs'] : ['plan'];
  const { values } = parseArgs({args,options:Object.fromEntries(keys.map(k=>[k,{type:'string' as const}]))});
  const signal = controller.signal;
  if (starting) {
    const suite=suiteName(values.suite ?? 'office');
    const roles = configurations(values);
    const { image,network } = values;
    const local = values.runtime === 'local';
    check(!values.runtime || local || values.runtime === 'docker','Use --runtime local or docker');
    check(!local || (!image && !network),'Local runs do not accept Docker flags');
    check(Boolean(image) === Boolean(network),'Set both --image and --network');
    return withDataset(suite,async (_folder,tasks)=>{
      let failed = false;
      for (const group of roles) {
        const draft = makePlan(tasks,group,values.set ?? 'smoke',null,values.task,values.group,suite);
        if (!local && (!image || !network)) {
          print({status:'preview',missing:['image','internal network','target Codex attestation'],...draft});
          if (command === 'doctor') failed = true;
          continue;
        }
        try {
          const profiles = group.improver.agent === 'current' ? [group.executor] : [group.executor,group.improver];
          const environment = local ? await inspectLocal(profiles,signal,suite) : await inspect(image!,network!,profiles,signal);
          const plan = makePlan(tasks,group,draft.set,environment,values.task,values.group,suite);
          if (command === 'doctor') { print({status:'ready',environment,...group}); continue; }
          const fingerprint = digest(plan);
          save(path.join(directory(path.join(home,fingerprint)),'plan.json'),plan);
          print({status:'frozen',fingerprint,...plan});
        } catch (error) {
          signal.throwIfAborted();
          failed = true;
          print({status:'blocked',...group,reason:error instanceof Error ? error.message : 'unavailable'});
        }
      }
      if (failed) process.exitCode = 1;
    });
  }
  const id = values.plan;
  check(id && /^[a-f0-9]{64}$/.test(id),'Supply a frozen --plan SHA256');
  const dir = directory(path.join(home,id));
  const plan = read<Plan>(path.join(dir,'plan.json'));
  check(digest(plan) === id && plan.environment,'Invalid frozen plan');
  if (command === 'report') return print(report(plan,dir));
  const env = plan.environment;
  const suite=suiteName(plan.suite ?? 'office');
  const jobs=Number(values.jobs ?? 1);
  check(Number.isSafeInteger(jobs) && jobs>=1 && jobs<=8,'Choose 1 to 8 jobs');
  check(jobs===1 || (plan.improver.agent==='codex' && !values.answer),'Interactive reviews require one job');
  check(!plan.rescoreOf,'A scoring-only plan supports report only');
  function pending() {
    for (const {seed,tasks} of plan.orders) for (const {id:task} of tasks) {
      const key = pairKey(plan,seed,task);
      const review = loadState(path.join(dir,key),key)?.pending;
      if (review) return {task,...review};
    }
  }
  if (command === 'review') return print(pending() ?? {status:'no pending review'});
  const lock = path.join(dir,'owner');
  if (existsSync(lock)) {
    const owner = Number(readFileSync(lock,'utf8'));
    check(Number.isSafeInteger(owner) && owner>0,'Invalid lock');
    try { process.kill(owner,0); throw new Error('Already running'); }
    catch (e) {
      if (!(e instanceof Error && 'code' in e && e.code === 'ESRCH')) throw e;
      unlinkSync(lock);
    }
  }
  writeFileSync(lock,String(process.pid),{flag:'wx'});
  try {
    if (command === 'rescore') {
      check(suite!=='web' && 'local' in env && plan.set !== 'holdout','Rescore is only available for local development tasks');
      return await withDataset(suite,async (folder,tasks)=>{
        const {executor,improver,judge} = plan;
        const expected = makePlan(tasks,{executor,improver,judge},plan.set,env,plan.task,plan.groups[1],suite);
        check(digest({...expected,revision:plan.revision}) === id,'Frozen protocol changed');
        const current = await inspectLocal([executor],signal,suite);
        signal.throwIfAborted();
        const revised = rescorePlan(plan,current);
        const fingerprint = digest(revised);
        const out = directory(path.join(home,fingerprint));
        save(path.join(out,'plan.json'),revised);
        print({fingerprint,rescoreOf:id});
        for (const {seed,tasks} of revised.orders) for (const {id:task} of tasks) {
          const source = pairKey(plan,seed,task), key = pairKey(revised,seed,task);
          if (!loadState(path.join(dir,source),source)?.selection) continue;
          const target = path.join(out,key);
          importSelection(path.join(dir,source),source,target,key);
          const grade = localAdapter(current,folder,task);
          const state = await runPair(revised,target,key,'',(req,signal)=>{
            check(req.action === 'judge','Scoring only');
            return grade(req,signal);
          },signal);
          if (state.failure) process.exitCode = 1;
          console.error(task+' '+(state.failure ?? 'paired'));
        }
        print(report(revised,out).summary);
      });
    }
    let answer:Answer | undefined;
    if (values.answer) {
      const review = pending();
      check(review && review.key === values.answer,'Stale or unrelated review');
      const raw = readFileSync(0);
      check(raw.length <= 131072,'Response too large');
      answer = {key:review.key,result:JSON.parse(raw.toString())};
    }
    const started = path.join(dir,'started');
    check((command==='resume') === existsSync(started),'Use run once, then resume with the same fingerprint');
    await withDataset(suite,async (folder,tasks)=>{
      const {executor,improver,judge} = plan;
      check(digest(makePlan(tasks,{executor,improver,judge},plan.set,env,plan.task,plan.groups[1],suite)) === id,'Conditions changed. Freeze a new plan.');
      const profiles = improver.agent === 'current' ? [executor] : [executor,improver];
      const current = 'local' in env ? await inspectLocal(profiles,signal,suite) : await inspect(env.image,env.network,profiles,signal);
      check(digest(current) === digest(env),'Target changed. Freeze a new plan.');
      if (command === 'run') writeFileSync(started,id,{flag:'wx'});
      const queue=plan.orders.flatMap(({seed,tasks})=>tasks.map(t=>({fingerprint:id,folder,seed,task:t.id})));
      if (jobs>1) {
        if (await runJobs(queue,jobs,signal)) process.exitCode=1;
      } else for (const job of queue) {
        signal.throwIfAborted();
        const result=await executeJob(job,plan,signal,answer);
        if (result.pending) return print({status:'awaiting review',task:job.task,key:result.pending.key,role:result.pending.role});
        if (result.failure) process.exitCode=1;
      }
      print(report(plan,dir).summary);
    });
  } finally { unlinkSync(lock); }
}

main().catch(error=>{
  console.error(controller.signal.aborted ? 'Cancelled' : error.message);
  process.exitCode = 1;
});
