import { existsSync, readFileSync, writeFileSync, mkdtempSync, lstatSync } from 'node:fs';
import path from 'node:path';
import {InputPending} from '@wombat/runtime';
import type {SessionProvider,SessionTurn} from '@wombat/runtime';
import { check, digest, directory, read, save, sha, type Plan } from './plan.ts';
import { staticReview, staticScore } from './static.ts';
import { retainsFields } from './structure.ts';
import { verify, type Adapter, type Delivery, type Request, type Response } from './docker.ts';

type Side = { harness:string; delivery:string };
type Counts = { proposals:number; executed:number; adopted:number };
type Finding={criterionId:string;status:string;reason:string;gap?:string;itemIds?:string[]};
type Selection = { counts:Counts; criteria:Finding[]; candidates?:{round:number;reason:string;criteria:Finding[];trial?:Side}[]; baseline:Side; selected:Side; reason:string; gaps:string[] };
type Cost = { action:Request['action']; role?:string; elapsedMs:number|null; waitMs?:number; delivery?:string; tokens:number|null; failure?:string;
  observed?:Response['observed']; loaded?:string; key:string };
type Call = { key:string; response:Response; attemptId?:string };
export type Review = { evidenceDirectory?:string; instruction:string; since:number; position:number; key:string; role:string; contract:string; data:unknown };
export type Answer = { key:string; result:unknown };
type State = { binding:string; baselineId?:string; trials?:Record<string,Side>; pending?:Review; costs:Cost[]; cache:Record<string,string>; selection?:Selection;
  scores:Record<string,number>; failure?:string };

function checkpoint(file:string, binding:string) {
  if (!existsSync(file)) return;
  const { state, hash } = read<{ state:State; hash:string }>(file);
  check(hash === digest(state) && state.binding === binding, 'Invalid checkpoint');
  return state;
}

export function loadState(dir:string, binding:string) {
  return checkpoint(path.join(dir,'state.json'),binding);
}

// A missing task runtime is a known failure, not an unstarted queue item.
export function recordUnavailable(dir:string,binding:string) {
  directory(dir);
  if (loadState(dir,binding)) return;
  const state:State={binding,cache:{},scores:{},costs:[],failure:'dependencies'};
  save(path.join(dir,'state.json'),{state,hash:digest(state)});
}

export function pairKey(plan:Plan, seed:string, task:string) {
  return digest([digest(plan),seed,task]);
}

function problem(error:unknown, signal:AbortSignal) {
  if (signal.aborted) return signal.reason?.name === 'TimeoutError' ? 'timeout' : 'cancelled';
  const reason = error instanceof Error ? error.message : '';
  if (reason==='Docker unavailable' || reason.startsWith('Container failed.')) return 'container';
  if (reason==='Local Office driver failed' || reason==='Local Office Python environment unavailable') return 'local driver';
  if (error instanceof SyntaxError) return 'protocol';
  return ['tool','protocol','execution','size','link','path','workspace','dependencies','platform','score','invalid','output limit','timeout','mismatch','unconfirmed','unsupported','loading','isolation','agent drift','invalid seal',
    'invalid checkpoint','unscored','execution failed','judge','evidence rejected'].includes(reason) ? reason : 'execution failed';
}

// Rebuild Wombat transaction after interruption. Reuse only replies bound to the same
// ordered role input. The random envelope nonce is reissued, never part of the role's evidence.
function recorder(dir:string, state:State, commit:()=>void, call:Adapter, answer:Answer | undefined, group:string,plan:Plan,task:string) {
  // A first-proposal retry re-enters the proposer from its first attempt.
  let position = state.pending && group==='first-proposal' ? 1 : state.pending?.position ?? 0;
  return async (input:Request, signal:AbortSignal) => {
    signal.throwIfAborted();
    const role = input.action === 'advise' ? JSON.parse(input.prompt) : undefined;
    // A replay creates fresh trial IDs. For the initial proposal, the sealed
    // baseline evidence and the prompt bind the answer, not the new locator.
    const data=role?.role==='proposer' && role.data?.current===null && !role.data.baseline
      ? {...role.data,startFrom:undefined} : role?.data;
    const key = digest([state.binding,position++,role ?
      { ...input,prompt:{ ...role,data,attemptId:undefined } } : input]);
    if (input.action !== 'judge' && state.cache[key]) {
      const cached = read<Call>(path.join(dir,key+'.json'));
      check(cached.key === key && digest(cached) === state.cache[key], 'invalid checkpoint');
      if (role && cached.response.text) {
        try {
          const envelope = JSON.parse(cached.response.text);
          if (envelope?.attemptId === cached.attemptId) {
            cached.response.text = JSON.stringify({ ...envelope,attemptId:role.attemptId });
          }
        } catch { /* Preserve invalid output for Wombat's bounded retry. */ }
      }
      return cached.response;
    }
    const current = input.action === 'advise' && input.profile.agent === 'current';
    if (current && (!answer || answer.key !== key || state.pending?.key !== key)) {
      let evidenceDirectory;
      if (input.evidence) {
        evidenceDirectory=directory(path.join(mkdtempSync(path.join(dir,'review-')),'evidence'));
        for (const [name,data] of Object.entries(input.evidence)) {
          check(/^[a-z0-9]+-[a-z0-9]+\.[a-z0-9]+(?:\.txt)?$/i.test(name),'invalid seal');
          writeFileSync(path.join(evidenceDirectory,name),Buffer.from(data,'base64'),{flag:'wx',mode:0o400});
        }
      }
      state.pending = {key,evidenceDirectory,instruction:role.instruction,since:Date.now(),position:position-1,role:role.role,contract:role.contract,data:role.data};
      // Publish the question only after Wombat commits its suspended run.
      throw new InputPending();
    }
    if (current && input.evidence) {
      const root=state.pending!.evidenceDirectory;
      check(root && root.startsWith(dir+path.sep) && directory(root)===root,'invalid seal');
      for (const [name,bytes] of Object.entries(input.evidence)) {
        const file=path.join(root,name);
        check(lstatSync(file).isFile() && readFileSync(file).equals(Buffer.from(bytes,'base64')),'invalid seal');
      }
    }
    const start = Date.now();
    const cost:Cost = { action:input.action, key, elapsedMs:0, tokens:input.action === 'judge' ? 0 : null };
    if (role?.role) cost.role=role.role;
    if (current) cost.waitMs=Math.max(0,start-state.pending!.since);
    const review=input.action==='judge' && plan.suite==='web';
    if (review) cost.tokens=null;
    if (input.action==='judge') cost.delivery=digest(input.files);
    try {
      if (input.action==='judge' && review) {
        const judge=plan.judge;
        check('model' in judge && judge.model.agent==='codex' && !plan.rescoreOf,'unconfirmed');
        const response=await call(staticReview(task,input.files,judge.model),signal);
        signal.throwIfAborted();
        cost.observed=response.observed;
        cost.tokens=typeof response.tokens==='number' && Number.isSafeInteger(response.tokens) && response.tokens>=0 ? response.tokens : null;
        verify(judge.model,response);
        check(response.text,'unscored');
        let score:number;
        try { score=staticScore(response.text,input.files); }
        catch { throw new Error('unscored'); }
        save(path.join(dir,cost.delivery+'.assessment.json'),{key,response});
        state.scores[digest(input.files)]=score;
        return {score};
      }
      const response:Response = current ?
        { text:JSON.stringify({attemptId:role.attemptId,result:answer!.result}) } : await call(input,signal);
      signal.throwIfAborted();
      if (input.action !== 'judge') {
        cost.observed = response.observed;
        cost.loaded = response.loaded;
        cost.tokens = typeof response.tokens === 'number' && Number.isSafeInteger(response.tokens) &&
          response.tokens >= 0 ? response.tokens : null;
        if (input.profile.agent === 'codex') verify(input.profile,response);
        check(typeof response.text === 'string', 'execution failed');
        if (input.action === 'execute') {
          check(response.files && response.loaded === (input.harness ? sha(input.harness) : 'absent'), 'loading');
          save(path.join(dir,digest(response.files)+'.files'),response.files);
        }
        const cached = { key,response,attemptId:role?.attemptId };
        save(path.join(dir,key+'.json'),cached);
        state.cache[key] = digest(cached);
        if (current) delete state.pending;
      } else {
        cost.tokens = 0; // No judge model in the frozen rule-only profile.
        check(typeof response.score === 'number' && response.score >= 0 && response.score <= 1, 'unscored');
        state.scores[digest(input.files)] = response.score;
      }
      return response;
    } catch (error) {
      cost.failure = problem(error,signal);
      state.failure = cost.failure;
      throw error;
    } finally {
      cost.elapsedMs = current ? null : Date.now() - start;
      state.costs.push(cost);
      commit();
    }
  };
}

function outputPaths(prompt:string) {
  // Consume quoted paths first so spaces and multiple extensions are unambiguous.
  const paths:string[]=[];
  const rest=prompt.replace(/([`"'])(?:\.\/|\/workspace\/)?(output\/[^\n`"']+\.[a-zA-Z0-9]{1,10})\1/gu,
    (_match,_quote,name:string)=>{ paths.push(name); return ' '; });
  for (const match of rest.matchAll(/(?:^|[\s(`"'])(?:\.\/|\/workspace\/)?(output\/[\p{L}\d_./-]+\.[a-zA-Z0-9]{1,10})(?=$|[\s`"',;)，。)]|\.(?:\s|$))/gu)) {
    paths.push(match[1]);
  }
  return paths;
}

function deliveryPaths(prompt:string,before:Record<string,string>) {
  const relative=(name:string)=>name.replace(/^(?:\.\/|\/workspace\/)/u,'');
  const restricted=/(?:update only|modify only|只能更新|只能修改|仅修改)\s*[`"']([^`"'\n]+)[`"']/iu.exec(prompt)?.[1];
  const scope=restricted && relative(restricted);
  const names=Object.keys(before);
  const paths=[...prompt.matchAll(/([`"'])([^`"'\n]+)\1/gu)].map(m=>relative(m[2]));
  // Resolve directory shorthand only when it identifies a unique public root.
  let only=scope;
  if (scope) {
    const prefix=scope.replace(/\/+$/u,'')+'/';
    const roots=new Set<string>();
    for (const name of [...paths,...names]) {
      const i=('/'+name+'/').indexOf('/'+prefix);
      if (i>0) roots.add(name.slice(0,i)+prefix);
    }
    if (scope.endsWith('/') || (!Object.hasOwn(before,scope) && names.some(n=>n.startsWith(prefix)))) {
      only=prefix;
      if (!names.some(name=>name.startsWith(prefix)) && roots.size===1) only=[...roots][0];
    }
  }
  const outputRoot=only?.endsWith('/') ? only : undefined;
  const targets=outputRoot ? [...new Set(paths.filter(name=>name.startsWith(outputRoot) && /\/[^/]+\.[\w]{1,10}$/u.test(name)))] :
    only ? [only] : outputPaths(prompt);
  if (!targets.length && !only) {
    const single=[...prompt.matchAll(/^\s*\x60([^\x60\n/]+\.[a-zA-Z0-9]{1,10})\x60\s*$/gmu)].map(m=>m[1]).filter(name=>!Object.hasOwn(before,name));
    if (single.length===1) targets.push(single[0]);
  }
  return {targets,only};
}

// Derive checks only from explicit public paths and the two actual file snapshots.
function recordDelivery(cwd:string,prompt:string,result:Response,structure:string[],implicit:boolean,baseline?:Delivery) {
  const files=result.files!;
  const before=result.originals ?? {};
  const hashes=Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,sha(Buffer.from(bytes,'base64'))]));
  const changed=Object.keys(files).filter(name=>files[name] && hashes[name]!==before[name]);
  const {targets,only}=deliveryPaths(prompt,before);
  const allowed=(name:string)=>only?.endsWith('/') ? name.startsWith(only) : name===only;
  const delivered=targets.length ? targets.every(name=>changed.includes(name)) : changed.some(name=>!only || allowed(name));
  const intact=Object.keys(before).every(name=>Object.hasOwn(files,name) &&
    (allowed(name) || targets.includes(name) || !/read[ -]only|只读/iu.test(prompt) || before[name]===hashes[name])) &&
    (!only || Object.keys(files).every(name=>allowed(name) || before[name]===hashes[name]));
  const record=(name:string,value:string)=>writeFileSync(path.join(cwd,name),value,{flag:'wx',mode:0o600});
  if (intact) record('inputs.sha256',digest(before));
  if (delivered) record('outputs.sha256',digest(changed.map(name=>[name,hashes[name]])));
  // Generated Code reports may be named only in the workspace documentation.
  // Deleting the entire report must not evade the field check. A report
  // missing from the candidate needs a public path or an output directory.
  const generated=implicit && baseline ? Object.keys(baseline).filter(name=>
    !Object.hasOwn(before,name) && !name.startsWith('.') && /\.json$/i.test(name) &&
    (Object.hasOwn(files,name) || name.startsWith('output/') || prompt.includes(name))) : [];
  if ((structure.length || implicit) && (!baseline ||
    (retainsFields(structure,baseline,files) && retainsFields(generated,baseline,files,true)))) {
    record('structure.sha256',digest([...structure,...generated]));
  }
  record('files.txt',result.text!);
}

async function select(plan:Plan, dir:string, prompt:string, call:Adapter, signal:AbortSignal,state:State,commit:()=>void):Promise<Selection> {
  const project = directory(path.join(dir,'project'));
  const initial = path.join(project,'AGENTS.md');
  check(!existsSync(initial), 'invalid checkpoint');
  const trials = state.trials ??= {};
  const interactive=plan.improver.agent==='current';
  const proposal = plan.groups[1] === 'first-proposal';
  const structure=proposal ? [] : deliveryPaths(prompt,{}).targets.filter(name=>/\.(json|ya?ml)$/i.test(name));
  const implicit=!proposal && plan.suite==='code';
  const agent:SessionProvider = {
    reviewFiles:true,bundleReview:true,
    async bind() {
      return { binary:'codex', version:plan.environment!.codex, isolation:digest(plan) };
    },
    async open(options) {
      const {cwd}=options;
      const controller=new AbortController();
      const signal=AbortSignal.any([options.signal,controller.signal]);
      const close=async()=>controller.abort();
      return {
        close,cancel:close,async *events(){},
        async send({text:prompt}):Promise<SessionTurn> {
          signal.throwIfAborted();
          if (options.access==='read-only') {
            const result=await call({action:'advise',profile:plan.improver,prompt,evidence:options.files},signal);
            return {status:'completed',response:result.text!,traceComplete:true,commands:[],usage:result.tokens==null?
              {status:'unavailable'}:{status:'observed',total:result.tokens}};
          }
          check(options.access==='workspace-write','unsupported session');
          const file = path.join(cwd,'AGENTS.md');
          const harness = existsSync(file) ? readFileSync(file,'utf8') : '';
          const result = await call({ action:'execute',profile:plan.executor,harness,prompt },signal);
          const trialId = path.basename(path.dirname(cwd));
          trials[trialId]={harness:result.loaded!,delivery:digest(result.files)};
          commit();
          let baseline:Delivery | undefined;
          if (harness && (structure.length || implicit)) {
            const base=Object.values(trials).find(side=>side.harness==='absent');
            check(base && /^[a-f0-9]{64}$/.test(base.delivery),'invalid seal');
            baseline=read<Delivery>(path.join(dir,base.delivery+'.files'));
            check(digest(baseline)===base.delivery,'invalid seal');
          }
          recordDelivery(cwd,prompt,result,structure,implicit,baseline);
          const documents=Object.entries(result.files!).map(([name,base64])=>({
            name,base64,kind:result.originals?.[name]===sha(Buffer.from(base64,'base64'))?'input' as const:'output' as const,
            view:result.views?.[name],
          }));
          for (const [name,base64] of Object.entries(result.previous ?? {})) {
            check(result.originals?.[name]===sha(Buffer.from(base64,'base64')),'invalid seal');
            documents.push({name,base64,kind:'input',view:undefined});
          }
          const events=result.events ?? [];
          const commands=events.flatMap(event=>event.kind==='command' && event.commandSha256 ?
            [{itemId:event.itemId,commandSha256:event.commandSha256,phase:event.phase,exitCode:event.exitCode}] : []);
          return {status:'completed',threadId:result.threadId,turnId:result.turnId,traceComplete:result.traceComplete===true,
            events,commands,details:{commands:result.commands ?? [],documents,timeline:result.timeline},usage:result.tokens == null ?
            { status:'unavailable' } : {status:'observed',total:result.tokens} };
        },
      };
    },
  };
  const { evaluationSession } = await import('@wombat/cli/experiment');
  const session = evaluationSession(agent,plan.improver.agent === 'current' ? 'current' : plan.improver.model,signal);
  const {budget} = plan;
  const baseline = state.baselineId ? await session.evaluate({action:'evaluation_status',evaluationId:state.baselineId}) :
    await session.evaluate({mode:'baseline',agent:'codex',
    project,target:'AGENTS.md',model:plan.executor.model,prompt,criteria:proposal ?
      [{id:'delivery',purpose:'preserve',kind:'artifact',path:'outputs.sha256'}] : [
      {id:'inputs',purpose:'preserve',kind:'artifact',path:'inputs.sha256'},
      {id:'delivery',purpose:'improve',kind:'artifact',path:'outputs.sha256'},
      {id:'quality',purpose:'improve',kind:'content',path:'files.txt',
        rubric:plan.suite==='code' ?
          'Read the public task, README, caller contracts and tests. Check the actual patch. Without a reference, report the highest-impact failure of required or previously working behavior. Prefer observed inputs, interface breaks, missing implementation, error paths and incorrect public results over speculative edge cases. With a failed reference, test those defects directly and record unrelated concerns in gap. Use unconfirmed only when evidence for the check is missing.' :
          'Test public requirements and downstream usability. Find a reproducible defect or omission. For standalone data tables check a normal import: one complete header on row 1, aligned fields, typed values, totals and coverage. A preamble or grouped heading that breaks default import is a usability defect unless presentation, a template or a specific layout takes priority. With a failed reference, assess those defects, putting other issues in gap. Cite a finding or mark unconfirmed.'},
      {id:'preservation',purpose:'preserve',kind:'content',path:'files.txt',
        rubric:'Without a reference identify concrete, verified working behavior to preserve, including interfaces, field names and precision. Report actual defects against the original inputs in quality. Do not require the baseline to solve the task to establish its working subset. With a reference verify that subset, including tolerance and rounding. Fail on verified new loss, put unrelated gaps in gap. If no working property is verifiable or preservation itself is unclear, use unconfirmed.'},
      ...(structure.length || implicit ? [{id:'structure',purpose:'preserve' as const,kind:'artifact' as const,path:'structure.sha256'}] : []),
    ], trialTimeoutMs:budget.trialMs,runTimeoutMs:budget.runMs,maxAttempts:budget.executionAttempts,
    ...(proposal ? {action:'evaluation_plan' as const} : {action:'improvement_plan' as const,exploration:{goal:'Meet the public task requirements',preserve:plan.suite==='code' ?
      'Preserve verified interfaces, data shape, defaults, errors and working paths. Inspect the public contract and actual baseline. Name required summary keys and common row fields. For a concrete failure, describe its triggering input class and an assertion that distinguishes correct from incorrect behavior. Require a small regression test and a check of the saved change. Do not supply code, record values or answers.' :
      'Keep working behavior, required deliverables, traceability, ordering, units and precision. For structured data, name the baseline report keys, summary fields and common row fields to retain. Where a standalone table must support data import and no layout is specified, use one unmerged header in the first row and consistent typed data rows. Read the saved result back independently. Do not include record values or answers.',
      directions:['invariant'],maxRounds:budget.rounds,maxSessions:budget.sessions,timeoutMs:budget.explorationMs}}) });
  const evaluationId=baseline.plan.evaluationId;
  if (interactive && !state.baselineId) { state.baselineId=evaluationId; commit(); }
  const previous=baseline.run;
  const {run}=previous?.status==='completed' ? baseline : await session.evaluate(previous?.status==='awaiting_review' ?
    {action:'evaluation_resume',evaluationId,runId:previous.runId,requestId:'review-'+state.costs.length} :
    {action:'evaluation_run',evaluationId,requestId:'baseline'});
  if (run?.status==='awaiting_review') throw new InputPending();
  check(run?.status === 'completed' && run.baseline, 'execution failed');
  const findings=(rows:Finding[])=>rows.map(({criterionId,status,reason,gap,itemIds})=>({criterionId,status,gap,itemIds,
    reason:status==='fail' && criterionId==='delivery' ? 'Required output missing, empty or unchanged.' :
      status==='fail' && criterionId==='structure' ? 'A structured output lost baseline record fields or became unreadable.' :
      status==='fail' && criterionId==='inputs' ? 'An input was removed or changed outside the allowed scope.' : reason}));
  const criteria=findings(run.trials.at(-1)!.criteria);
  if (proposal) {
    const child = await session.firstProposal(run.baseline);
    const second = await session.evaluate({action:'evaluation_run',evaluationId:child.plan.evaluationId,requestId:'proposal'});
    check(second.run?.status === 'completed' && second.run.candidate,'execution failed');
    const original = trials[run.baseline.trialId];
    const after = trials[second.run.candidate.trialId];
    check(original && after && original.harness === 'absent' && after.harness !== 'absent','loading');
    return {baseline:original,selected:after,reason:'FIRST_PROPOSAL',gaps:[],criteria,counts:{proposals:1,executed:1,adopted:1}};
  }
  const report = await session.explore({action:'exploration_run',baseline:run.baseline,requestId:plan.groups[1]});
  if (report.status==='awaiting_review') throw new InputPending();
  const candidates=report.rounds.flatMap(r=>r.candidates);
  const adopted=report.current.assessmentId!==report.baseline.assessmentId;
  const counts={proposals:candidates.length,executed:candidates.filter(c=>c.verification).length,adopted:Number(adopted)};
  const base = trials[run.baseline.trialId];
  const selected = trials[report.current.trialId];
  check(base && selected && report.reason && ['INSUFFICIENT_EVIDENCE','REVIEW_UNAVAILABLE','NO_NEW_HYPOTHESIS','RETAIN_BASELINE','ROUND_LIMIT','SESSION_LIMIT'].includes(report.reason),
    'execution failed');
  const reviews=await Promise.all(candidates.map(async candidate=>{
    const round=report.rounds.findIndex(item=>item.candidates.includes(candidate))+1;
    const trial=candidate.verification && trials[candidate.verification.trialId];
    const result=candidate.evaluationId ? await session.evaluate({action:'evaluation_status',evaluationId:candidate.evaluationId}) : undefined;
    return {round,trial,reason:candidate.reason,criteria:findings(result?.run?.trials.at(-1)?.criteria ?? [])};
  }));
  return { baseline:base,selected,criteria,candidates:reviews,counts,reason:report.reason,gaps:['NO_USER_CORRECTION',...report.rounds.flatMap(r=>r.gaps)] };
}

// A changed grader gets a separate plan and receipts. It cannot invoke any agent.
export function importSelection(source:string, oldBinding:string, dir:string, binding:string) {
  const prior = loadState(source,oldBinding);
  check(prior?.selection && !prior.pending,'Only sealed pairs can be rescored');
  directory(dir);
  const file = path.join(dir,'state.json');
  const existing = loadState(dir,binding);
  if (existing) {
    check(digest(existing.selection) === digest(prior.selection),'Selection changed');
    return;
  }
  for (const {delivery} of [prior.selection.baseline,prior.selection.selected]) {
    check(/^[a-f0-9]{64}$/.test(delivery),'invalid seal');
    const files = read<Delivery>(path.join(source,delivery+'.files'));
    check(digest(files) === delivery,'invalid seal');
    save(path.join(dir,delivery+'.files'),files);
  }
  const state:State = {binding,cache:{},scores:{},selection:prior.selection,costs:prior.costs.filter(cost=>cost.action!=='judge')};
  save(file,{state,hash:digest(state)});
}

export async function runPair(plan:Plan, dir:string, binding:string, prompt:string, adapter:Adapter, signal:AbortSignal, answer?:Answer) {
  directory(dir);
  const state:State = loadState(dir,binding) ?? { binding,costs:[],cache:{},scores:{} };
  if (state.pending && state.pending.key!==answer?.key) return state;
  if (answer && state.selection) return state;
  const commit = () => save(path.join(dir,'state.json'),{ state,hash:digest(state) });
  // Only a suspended role can resume an interactive transaction in place.
  // After a crash rebuild from position zero, replaying sealed calls (including
  // submitted answers) without reusing a stopped or orphaned exploration.
  if (!state.pending && !state.selection) delete state.baselineId;
  const call = recorder(dir,state,commit,adapter,answer,plan.groups[1],plan,prompt);
  const priorHome = process.env.WOMBAT_DATA_HOME;
  try {
    delete state.failure;
    if (!state.selection) {
      process.env.WOMBAT_DATA_HOME = directory(path.join(dir,'wombat'));
      const picked = await select(plan,dir,prompt,call,signal,state,commit);
      signal.throwIfAborted();
      if (state.failure) throw new Error(state.failure);
      state.selection = picked;
      commit();
    }
    const {baseline,selected} = state.selection;
    for (const {delivery} of [baseline,selected]) {
      check(/^[a-f0-9]{64}$/.test(delivery),'invalid seal');
      const files = read<Delivery>(path.join(dir,delivery+'.files'));
      check(digest(files) === delivery, 'invalid seal');
      if (state.scores[delivery] !== undefined) continue;
      const grades=state.costs.filter(c=>c.action==='judge' && c.delivery===delivery);
      if (grades.length>=plan.budget.judgeAttempts) throw new Error(grades.at(-1)?.failure ?? 'unscored');
      await call({action:'judge',files},AbortSignal.any([signal,AbortSignal.timeout(plan.budget.judgeMs)]));
    }
  } catch (error) {
    if (!(error instanceof InputPending)) state.failure ??= problem(error,signal);
    commit();
    if (signal.aborted) signal.throwIfAborted();
  } finally {
    if (priorHome === undefined) delete process.env.WOMBAT_DATA_HOME;
    else process.env.WOMBAT_DATA_HOME = priorHome;
  }
  return state;
}
