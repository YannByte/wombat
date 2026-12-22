import {terminal,validateCommand} from '../session.js';
import {checkReference} from './finding.js';
import { isAbsolute,relative,resolve } from 'node:path';
import { requestHarness } from '../session.js';
import { CoreError, type CheckResult } from '../contracts.js';
import {evidenceLabel,findingText} from '../render/diagnose.js';
import { label,t } from '../copy/index.js';
import { cliErrorOutput } from '../render/cli-error.js';
import { invalidInput, parseOptions, withCancellation } from './human-input.js';
import {projectCommand} from './command.js';
import { OUTPUT_BYTES } from '../render/output.js';

function write(value: unknown) {
  const encoded = JSON.stringify(value) + '\n';
  if (Buffer.byteLength(encoded) > OUTPUT_BYTES) throw new CoreError('OUTPUT_LIMIT','OUTPUT_LIMIT');
  terminal().stdout.write(encoded);
}

export function displayCheck(value: CheckResult, json: boolean, focused=false) {
  const totals = value.summary?.totals;
  const count = (status: string) => value.findings.filter(f => f.status === status).length;
  const summary = value.summary?.matched===0&&!value.previousCheckId?t('cli.diagnosis.summary.filtered'):t('cli.check.summary', {
    issues: totals?.issue ?? count('issue'), unknown: totals?.unconfirmed ?? count('unconfirmed'),
  });
  const hint=(...args:string[])=>projectCommand(value.project,...args);
  const next=[hint('diagnose','recheck','--check-id',value.checkId)];
  if (json) return write({ outputVersion:1,status:'completed',summary,data:value,next });
  const lines = value.findings.filter(f => focused || f.status === 'issue' || f.status === 'unconfirmed')
    .map(f => {
      const source=f.evidence[0];
      const name=source?.source??f.subject;
      const path=isAbsolute(name)?relative(value.project,name):name;
      const location=[path.startsWith('..')||isAbsolute(path)?t('cli.diagnosis.summary.external'):path,source?.line].filter(Boolean).join(':');
      const message=f.correspondence==='removed'?t('cli.diagnosis.recheck.removed'):
        f.correspondence==='unmatched'?t('cli.diagnosis.recheck.unmatched'):
        f.correspondence==='revision_changed'?t('cli.diagnosis.recheck.changed'):
        f.correspondence==='scope_changed'?t('cli.diagnosis.incomparable'):f.fact?findingText(f.fact,f.rule):f.message;
      const rule=label(f.rule,'rule');
      return [[t(`cli.diagnosis.status.${f.status}`),rule,location].join('  '),message].join('\n');
    });
  if(value.changes)lines.unshift(t('cli.diagnosis.recheck.counts',value.changes));
  if(value.incomparable?.length)lines.unshift(t('cli.diagnosis.incomparable'),...value.incomparable.map(evidenceLabel));
  if(value.previousCheckId)lines.unshift(t('cli.diagnosis.recheck.note'));
  const repair=value.findings.find(f=>f.status==='issue'&&f.repairable);
  if(repair)lines.push(t('cli.diagnosis.action.fix'),hint('improve','--from',value.checkId+':'+repair.id));
  else if(!value.previousCheckId&&value.findings.length)lines.push(t('cli.diagnosis.action.recheck'),...next);
  terminal().stdout.write([summary,...lines].join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,'')+'\n');
}

export async function workspaceCli(command:'view', args:string[]) {
  const {get,positionals,json,help} = parseOptions(args,['--project']);
  if(help){
    const text=t('cli.view.help',{command:'wombat view CHECK_ID[:FINDING_ID] [--project PATH] [--json]'});
    if(json)write({outputVersion:1,command:'wombat view',commands:[],help:text,examples:[],next:[]});
    else terminal().stdout.write(text+'\n');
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
      else terminal().stderr.write(response.error.message+'\n');
      return response.error.code==='CANCELLED'?130:1;
    }
  });
}
