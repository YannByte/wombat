import {subcommands} from './routes.js';
import {checkReference} from './finding.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { requestHarness, type Result } from './composition/index.js';
import { CoreError, validateCommand, type CheckResult } from '@wombat/protocol';
import { t } from '@wombat/protocol/locale';
import { cliErrorOutput } from './cli-error.js';
import { invalidInput, parseOptions, withCancellation } from './human-input.js';
import { commandText, OUTPUT_BYTES } from './output.js';

function write(value: unknown) {
  const encoded = JSON.stringify(value) + '\n';
  if (Buffer.byteLength(encoded) > OUTPUT_BYTES) throw new CoreError('OUTPUT_LIMIT','OUTPUT_LIMIT');
  process.stdout.write(encoded);
}

export function displayCheck(value: CheckResult, json: boolean, focused=false) {
  const totals = value.summary?.totals;
  const count = (status: string) => value.findings.filter(f => f.status === status).length;
  const summary = t('cli.check.summary', {
    issues: totals?.issue ?? count('issue'), unknown: totals?.unconfirmed ?? count('unconfirmed'),
  });
  if (json) return write({ outputVersion:1,status:'completed', summary, data:value } satisfies Result<CheckResult>&{outputVersion:1});
  const hint=(...args:string[])=>commandText([...args,...value.project!==process.cwd()?['--project',value.project]:[]]);
  const lines = value.findings.filter(f => focused || f.status === 'issue' || f.status === 'unconfirmed')
    .map(f => {
      const ref=value.checkId+':'+f.id;
      const source=f.evidence[0];
      const location=source?[source.source,source.line].filter(Boolean).join(':'):f.subject;
      return [[f.status,location,f.message].join('  '),'  '+hint('view',ref),
        ...f.repairable?['  '+hint('improve','--from',ref)]:[]].join('\n');
    });
  lines.push(hint('check','--recheck',value.checkId));
  if (value.summary) lines.push(value.summary.reportPath);
  process.stdout.write([summary,...lines].join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,'')+'\n');
}

export async function workspaceCli(command:'check'|'view', args:string[]) {
  const view = command === 'view';
  const {get,positionals,json,help,flags,values} = parseOptions(args, ['--project', ...view ?
    ['--evaluation','--run','--skill','--suite','--change','--revision','--trial','--assessment'] : ['--agent','--recheck']], view ? ['--open'] : []);
  if (help) {
    const text = [t(view ? 'cli.view.help' : 'cli.check.help'),...subcommands(command).map(k=>'wombat '+k+' --help')].join('\n');
    if (json) write({outputVersion:1,command:'wombat '+command,commands:subcommands(command),help:text,examples:[],next:[]});
    else process.stdout.write(text+'\n');
    return 0;
  }
  if (positionals.length>1 || positionals.length && (!view || flags.has('--open') ||
      [...values.keys()].some(k=>k!=='--project')) || get('--recheck') && get('--agent')) invalidInput(command);
  const project = resolve(get('--project') ?? process.cwd());
  const assessmentId=get('--assessment'),trialId = get('--trial'), evaluationId = get('--evaluation'), runId = get('--run');
  if (!!trialId!==!!assessmentId || trialId && (!evaluationId || !runId) || runId && !evaluationId || get('--revision') && !get('--change')) invalidInput(command);
  const params = positionals.length ? {action:'check_findings',project,...checkReference(positionals[0])}
    : get('--recheck') ? {action:'recheck',project,...checkReference(get('--recheck')!)}
    : view ? {
    action:'report_render',project,changeId:get('--change'),revision:get('--revision'),
    skillEvaluationId:get('--skill'),suiteRunId:get('--suite'),
    ...(trialId ? {baseline:{evaluationId,runId,trialId,assessmentId}} : {evaluationId,runId}),
  } : {action:'check',project,...get('--agent') ? {configurationAgents:[get('--agent')]} : {}};
  const request: unknown = Object.fromEntries(Object.entries(params).filter(([,value])=>value!==undefined));
  if (!validateCommand(request)) invalidInput(command);
  return withCancellation(async signal => {
    try {
      const result = await requestHarness(request,{signal});
      if (result.kind === 'check') displayCheck(result,json,positionals.length>0);
      else if (result.kind === 'report') {
        if (json) write(result);
        else process.stdout.write((result.reportPath ?? result.gap)+'\n');
        if (flags.has('--open') && result.reportPath) {
          try {
            await promisify(execFile)(process.platform === 'darwin' ? '/usr/bin/open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open',
              [result.reportPath],{timeout:5000,maxBuffer:16384,signal});
          } catch { process.stderr.write('OPEN_UNAVAILABLE\n'); }
        }
      } else throw new CoreError('PROTOCOL_ERROR', command);
      return 0;
    } catch (error) {
      const response = cliErrorOutput(error,signal.aborted);
      if (json) write(response);
      else process.stderr.write(response.error.message+'\n');
      return response.error.code==='CANCELLED'?130:1;
    }
  });
}
