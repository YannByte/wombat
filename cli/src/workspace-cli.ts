import {createInterface} from 'node:readline';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve} from 'node:path';
import {requestHarness} from '@wombat/engine';
import {CoreError,validateAgentRequest,validateHarnessResult} from '@wombat/protocol';
import {t} from '@wombat/protocol/locale';
import {agentErrorOutput} from './agent-cli.js';
import {invalidInput,parseOptions,withCancellation} from './human-input.js';
import {renderReport} from './report-html.js';
import {OUTPUT_BYTES} from './agent-limits.js';

export async function workspaceCli(command:'agent'|'view',args:string[]) {
  const view=command==='view';
  const {get,positionals,json,help,flags}=parseOptions(args,['--project',...view?
    ['--evaluation','--run','--skill','--suite','--change','--revision','--trial']:
    ['--host','--model','--input','--session','--approve','--reject','--continue','--branch-from','--step-budget-ms']],view?['--open']:[]);
  const write=(value:unknown)=>process.stdout.write(JSON.stringify(value)+'\n');
  const interactive=!view&&!positionals.length;
  if(help || interactive&&(json||flags.has('--no-input'))) {
    const text=t(view?'cli.view.help':'cli.agent.help');
    if (json) write({outputVersion:1,command:'wombat '+command,commands:view?[]:['step','status','sessions'],help:text,examples:[],next:[]});
    else process.stdout.write(text+'\n');
    return 0;
  }
  if (positionals.length>(view?0:1)||positionals.some(p=>!['step','status','sessions'].includes(p))) invalidInput(command);
  const project=resolve(get('--project')??process.cwd());
  const progress=(s:string)=>{process.stderr.write(s+'\n');};
  return withCancellation(async signal=>{
    let sessionId=get('--session');
    async function execute(params:unknown) {
      const request={method:'harness',params:JSON.parse(JSON.stringify(params))};
      if (!validateAgentRequest(request)) invalidInput(command);
      const value=await requestHarness(request.params,{signal,render:renderReport,progress:interactive?progress:undefined});
      if (!validateHarnessResult(value)||Buffer.byteLength(JSON.stringify(value))>OUTPUT_BYTES) throw new CoreError('OUTPUT_LIMIT','OUTPUT_LIMIT');
      if (value.kind==='agent') sessionId=value.sessionId;
      if (json) write(value);
      else if (value.kind==='report') process.stdout.write((value.reportPath??value.gap)+'\n');
      else if (value.kind==='agent') {
        const lines=[value.sessionId,value.sessions?.join('\n'),value.reply,value.pendingGate&&JSON.stringify({...value.pendingGate,
          parameters:JSON.parse(value.pendingGate.parameters),preview:JSON.parse(value.pendingGate.preview)},null,2),
          value.continueToken&&'/continue '+value.continueToken,value.reportPath].filter(Boolean);
        process.stdout.write(lines.join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,'')+'\n');
      }
      return value;
    }
    try {
      if (view) {
        const trialId=get('--trial'),evaluationId=get('--evaluation'),runId=get('--run');
        if (trialId&&(!evaluationId||!runId)||runId&&!evaluationId||get('--revision')&&!get('--change')) invalidInput('view');
        const r=await execute({action:'report_render',project,changeId:get('--change'),revision:get('--revision'),
          skillEvaluationId:get('--skill'),suiteRunId:get('--suite'),...(trialId?{baseline:{evaluationId,runId,trialId}}:{evaluationId,runId})});
        if (flags.has('--open')&&r.kind==='report'&&r.reportPath) {
          try {await promisify(execFile)(process.platform==='darwin'?'/usr/bin/open':process.platform==='win32'?'explorer.exe':'xdg-open',
            [r.reportPath],{timeout:5000,maxBuffer:16384,signal});} catch {progress('OPEN_UNAVAILABLE');}
        }
      } else if (positionals[0]==='status'||positionals[0]==='sessions') {
        await execute({action:'agent_'+positionals[0],project,sessionId});
      } else {
        const step={action:'agent_step',project,host:get('--host')??'codex',model:get('--model'),
          stepBudgetMs:get('--step-budget-ms')?Number(get('--step-budget-ms')):undefined};
        if (!interactive) await execute({...step,sessionId,input:get('--input'),approveGateId:get('--approve'),rejectGateId:get('--reject'),
          continueToken:get('--continue'),branchFrom:get('--branch-from')});
        else {
          const lines=createInterface({input:process.stdin,output:process.stderr,signal,prompt:'wombat> '});
          lines.on('SIGINT',()=>lines.close());
          try {
            if (process.stdin.isTTY) lines.prompt();
            for await (const input of lines) {
              if (input.trim()==='/exit') break;
              const match=/^\/(approve|reject|continue) (\S+)$/.exec(input.trim());
              try {
                if (!match && /^\/(approve|reject|continue)(?:\s|$)/.test(input.trim())) invalidInput('agent');
                if(input.trim()) await execute({...step,sessionId,...match?
                  {[match[1]==='continue'?'continueToken':match[1]+'GateId']:match[2]}:{input}});
              } catch (error) {
                if (!(error instanceof CoreError)||error.code==='CANCELLED'||signal.aborted) throw error;
                progress(agentErrorOutput(error).error.message);
              }
              if (process.stdin.isTTY) lines.prompt();
            }
          } finally {lines.close();}
        }
      }
      return 0;
    } catch(error) {
      const response=agentErrorOutput(error,signal.aborted);
      if(json) write(response);
      else progress(response.error.message);
      return response.error.code==='CANCELLED'?130:1;
    }
  });
}
