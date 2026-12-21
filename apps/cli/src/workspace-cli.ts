import {checkReference} from './finding.js';
import { resolve } from 'node:path';
import { requestHarness } from './composition/index.js';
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
  const hint=(...args:string[])=>commandText([...args,...value.project!==process.cwd()?['--project',value.project]:[]]);
  const next=[hint('diagnose','recheck','--check-id',value.checkId)];
  if (json) return write({ outputVersion:1,status:'completed',summary,data:value,next });
  const lines = value.findings.filter(f => focused || f.status === 'issue' || f.status === 'unconfirmed')
    .map(f => {
      const ref=value.checkId+':'+f.id;
      const source=f.evidence[0];
      const location=source?[source.source,source.line].filter(Boolean).join(':'):f.subject;
      return [[f.status,location,f.message].join('  '),'  '+hint('view',ref),
        ...f.repairable?['  '+hint('improve','--from',ref)]:[]].join('\n');
    });
  if(value.incomparable?.length)lines.push(t('cli.diagnosis.incomparable')+' '+value.incomparable.join(', '));
  if(value.changes)lines.push(Object.entries(value.changes).map(([key,n])=>key+' '+n).join(' · '));
  lines.push(...next);
  if (value.summary) lines.push(value.summary.reportPath);
  process.stdout.write([summary,...lines].join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,'')+'\n');
}

export async function workspaceCli(command:'view', args:string[]) {
  const {get,positionals,json,help} = parseOptions(args,['--project']);
  if(help){
    const text=t('cli.view.help');
    if(json)write({outputVersion:1,command:'wombat view',commands:[],help:text,examples:[],next:[]});
    else process.stdout.write(text+'\n');
    return 0;
  }
  if(positionals.length!==1)invalidInput(command);
  const params={action:'check_findings',project:resolve(get('--project')??process.cwd()),...checkReference(positionals[0])};
  const request: unknown = Object.fromEntries(Object.entries(params).filter(([,value])=>value!==undefined));
  if (!validateCommand(request)) invalidInput(command);
  return withCancellation(async signal => {
    try {
      const result = await requestHarness(request,{signal});
      if (result.kind === 'check') displayCheck(result,json,positionals.length>0);
      else throw new CoreError('PROTOCOL_ERROR', command);
      return 0;
    } catch (error) {
      const response = cliErrorOutput(error,signal.aborted);
      if (json) write(response);
      else process.stderr.write(response.error.message+'\n');
      return response.error.code==='CANCELLED'?130:1;
    }
  });
}
