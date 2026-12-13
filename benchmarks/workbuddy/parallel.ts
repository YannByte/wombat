import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { check, digest, home, read, revision, type Plan } from './plan.ts';
import { localAdapter } from './native.ts';
import { container } from './docker.ts';
import { pairKey, recordUnavailable, runPair, type Answer } from './run.ts';

type Job={fingerprint:string;folder:string;seed:string;task:string};
const fatal=['unconfirmed','unsupported','mismatch','isolation','loading','agent drift','invalid seal','invalid checkpoint'];

export async function executeJob(job:Job,plan:Plan,signal:AbortSignal,answer?:Answer) {
  const {folder,seed,task,fingerprint}=job;
  const env=plan.environment;
  check(env && !plan.rescoreOf && digest(plan)===fingerprint &&
    plan.orders.some(row=>row.seed===seed && row.tasks.some(t=>t.id===task)),'Invalid plan member');
  const key=pairKey(plan,seed,task);
  const dir=path.join(home,fingerprint,key);
  const input=path.join(folder,'tasks',task);
  if (existsSync(path.join(input,'environment','harness'))) {
    recordUnavailable(dir,key);
    console.error(task+' missing task-specific harness');
    return {failure:'dependencies'};
  }
  const prompt=readFileSync(path.join(input,'instruction.md'),'utf8');
  const adapter='local' in env ? localAdapter(env,folder,task) : container(env,folder,task);
  const result=await runPair(plan,dir,key,prompt,adapter,signal,answer);
  if (result.pending) return {pending:result.pending};
  console.error(task+' '+(result.failure ?? 'paired'));
  if (result.failure && fatal.includes(result.failure)) throw new Error(result.failure);
  return {failure:result.failure};
}

// Each worker owns a separate process.env, including its engine data directory.
if (!isMainThread && workerData?.kind==='wombat-pair') {
  const stop=new AbortController();
  parentPort!.once('message',()=>stop.abort());
  try {
    const job:Job=workerData.job;
    const plan=read<Plan>(path.join(home,job.fingerprint,'plan.json'));
    check(digest(plan.revision)===digest(revision()) && plan.improver.agent==='codex','Conditions changed');
    const outcome=await executeJob(job,plan,stop.signal);
    parentPort!.postMessage({failed:Boolean(outcome.failure)});
  } finally {
    parentPort!.close();
  }
}

function worker(job:Job,signal:AbortSignal) {
  signal.throwIfAborted();
  return new Promise<boolean>((resolve,reject)=>{
    const child=new Worker(import.meta.filename,{workerData:{kind:'wombat-pair',job}});
    const abort=()=>child.postMessage('cancel');
    signal.addEventListener('abort',abort,{once:true});
    let failed:boolean|undefined;
    let error:unknown;
    child.once('message',result=>{failed=result.failed;});
    child.once('error',reason=>{error=reason;});
    child.once('exit',code=>{
      signal.removeEventListener('abort',abort);
      if (code || failed===undefined || error) reject(error ?? new Error('Worker stopped'));
      else resolve(failed);
    });
  });
}

export async function runJobs(jobs:Job[],limit:number,signal:AbortSignal) {
  check(Number.isSafeInteger(limit) && limit>0 && limit<=8,'Choose 1 to 8 jobs');
  let next=0;
  let failed=false;
  const stop=new AbortController();
  const combined=AbortSignal.any([signal,stop.signal]);
  async function lane() {
    while (!combined.aborted && next<jobs.length) {
      const job=jobs[next++];
      try {
        if (await worker(job,combined)) failed=true;
      } catch (error) {
        stop.abort(error);
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(limit,jobs.length)},lane));
  combined.throwIfAborted();
  return failed;
}
