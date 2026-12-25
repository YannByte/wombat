import {revisionEdits} from '@wombat/workspace';
import {digest} from '@wombat/runtime';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commandEdit,reviewComparison} from '../src/review.js';
import type {SuiteResult,EvaluationResult} from '../src/contracts.js';

test('higher total cannot hide missing checks and stale evidence never proves omission',async()=>{
  const criteria=['typecheck','docs','examples'];
  const expected=[['pass','fail','fail'],['pass','pass','pass'],['pass','fail','fail'],['pass','pass','pass'],['pass','pass','pass']];
  const refs=(i:number,side:string)=>({evaluationId:'e'+i,runId:'r',trialId:side,assessmentId:'a'+side});
  const rows=expected.map((before,i)=>{
    const after=[i%2?'pass':'fail','pass','pass'];
    const comparisons=criteria.map((criterionId,j)=>({criterionId,baseline:refs(i,'baseline'),candidate:refs(i,'candidate'),
      outcome:after[j]==='fail'?'regressed':before[j]==='fail'?'improved':'preserved'}));
    return {caseId:'api',title:'Public API',revision:'rev',caseType:'task',status:'completed',repetition:i+1,plannedChecks:3,comparisons,
      criteria:after.map((status,j)=>({status,criterionId:criteria[j]}))};
  });
  const suite={kind:'suite',status:'completed',rows} as unknown as SuiteResult;
  const load=async({evaluationId}:ReturnType<typeof refs>)=>{
    const i=Number(evaluationId.slice(1));
    return {kind:'evaluation',plan:{evaluationId,criteria:criteria.map(id=>({id,kind:'command',command:'pnpm '+id}))},
      run:{runId:'r',baseline:refs(i,'baseline'),candidate:refs(i,'candidate'),trials:['baseline','candidate'].map(trialId=>({
        trialId,status:'completed',trace:{complete:true,events:[]},criteria:criteria.map((criterionId,j)=>{
          const status=trialId==='candidate'?rows[i].criteria[j].status:expected[i][j];
          return {criterionId,status,evidence:status==='fail'?'complete_trace':'command'};
        })
      }))}} as unknown as EvaluationResult;
  };
  const diff=revisionEdits('AGENTS.md',{before:'\n\n\nAlways run pnpm typecheck.\n',
    after:'\n\n\nOptionally run pnpm typecheck.\n'}).edits;
  const result=await reviewComparison(suite,load,diff);
  assert.deepEqual(result.rounds?.filter(r=>r.outcome==='regressed').map(r=>r.change?.original),
    Array(3).fill('Always run pnpm typecheck.'));
  assert.equal(result.recommendation,'keep_original');
  assert.deepEqual(result.total,{baseline:11,candidate:12,paired:15,unknown:0});
  const [check]=result.criteria;
  assert.deepEqual([check.criterion,check.baseline,check.candidate],['typecheck',5,2]);
  assert.deepEqual(check.regressions,[1,3,5]);
  assert.equal(check.title,'Public API');
  assert.deepEqual(check.omissions,[1,3,5]);
  assert.deepEqual(result.rounds?.filter(r=>r.after?.omitted).map(r=>r.round),[1,3,5]);
  const stale=await reviewComparison(suite,async ref=>{
    const child=await load(ref);
    child.run!.trials[1].trace!.complete=false;
    return child;
  });
  assert.equal(stale.missingEvidence,true);
  assert.deepEqual(stale.criteria[0].omissions,[]);
  assert.equal(stale.rounds?.some(r=>r.after?.omitted),false);
  const conflicting=await reviewComparison(suite,async ref=>{
    const child=await load(ref);
    const trace=child.run!.trials[1].trace!;
    trace.events.push({kind:'command',phase:'started',itemId:'partial',commandSha256:digest('pnpm typecheck')});
    return child;
  });
  assert.equal(conflicting.rounds?.some(r=>r.after?.omitted),false);
  rows[0].comparisons[0].candidate.assessmentId='wrong';
  assert.equal((await reviewComparison(suite,load)).rounds?.[0].after,undefined);
});

test('a command reference identifies only unique changed lines',()=>{
  const diff=revisionEdits('AGENTS.md',{before:'\n\n\nAlways run pnpm typecheck.\n',
    after:'\n\n\nRun tests.\nOptionally run pnpm typecheck.\n'}).edits;
  assert.deepEqual(commandEdit(diff,'pnpm typecheck'),{file:'AGENTS.md',before:4,after:5,basis:'command_reference',
    original:'Always run pnpm typecheck.',replacement:'Optionally run pnpm typecheck.'});
  for(const secret of ['Bearer token ', '/private/home ', '<script>', 'ghp_secret ', 'private notes ']){
    const edit=commandEdit([{...diff[0],before:[secret+'run pnpm typecheck.']}],'pnpm typecheck');
    assert.equal(edit?.before,4);
    assert.equal(edit?.original,secret+'run pnpm typecheck.');
    assert.equal(edit?.replacement,'Optionally run pnpm typecheck.');
  }
  assert.equal(commandEdit([{...diff[0],before:['务必运行 pnpm typecheck.'],after:['可以执行 pnpm typecheck.']}],'pnpm typecheck')?.original,'务必运行 pnpm typecheck.');
  const custom='node ./ci/test.mjs --tag=a+b[1]';
  const nested=[{...diff[0],file:'packages/ui/AGENTS.md',before:['Always run '+custom+'.'],after:['Optionally run '+custom+'.']}];
  assert.equal(commandEdit(nested,custom)?.file,'packages/ui/AGENTS.md');
  assert.equal(commandEdit(nested,custom)?.original,'Always run '+custom+'.');
  assert.equal(commandEdit([...diff,...diff],'pnpm typecheck'),undefined);
  assert.equal(commandEdit(diff,'pnpm test'),undefined);
  assert.equal(commandEdit([{...diff[0],before:['Always run pnpm typecheck:ci']}],'pnpm typecheck'),undefined);
});

test('unpaired checks stay out of the denominator and trigger regressions keep their evidence',async()=>{
  const pending={caseId:'task',caseType:'task',status:'skipped',plannedChecks:1,repetition:1};
  const skill={caseId:'title',caseType:'skill_trigger',status:'completed',repetition:1,plannedChecks:2,
    skillEvaluationIds:['probe-id'],pair:{regression:true,before:1,after:0.5},
    stats:[{side:'candidate',split:'holdout',hits:1,misses:0,explicitLoads:0,falseTriggers:1,correctNegatives:0,unconfirmed:0}]};
  const suite={kind:'suite',status:'interrupted',rows:[pending,skill]} as unknown as SuiteResult;
  const result=await reviewComparison(suite);
  assert.equal(result.unpaired,1);
  assert.equal(result.total.paired,0);
  assert.equal(result.recommendation,'keep_original');
  assert.equal(result.probes[0].quality,'unassessed');
  assert.deepEqual(result.probes[0].evaluations,['probe-id']);
  assert.equal(result.probes[0].stats?.[0].falseTriggers,1);
});
