import {parseOptions} from './human-input.js';
import {writeHelp} from './help.js';
import {CoreError,type DoctorResult} from '@wombat/protocol';
import {t} from '../copy/index.js';
import type {DoctorFacts} from '@wombat/maintenance';
import {terminal} from '../session.js';

type DoctorCheck = DoctorResult['checks'][number];
type DoctorStatus = DoctorResult['status'];


function resultStatus(checks: DoctorCheck[]): DoctorStatus {
  return checks.some(check => check.status === 'fail') ? 'fail' : checks.some(check => check.status === 'warning') ? 'warning' : 'pass';
}

export function parseDoctorArgs(argv: string[]) {
  const p=parseOptions(argv,[]);
  if(p.positionals.length)throw new CoreError('INVALID_ARGUMENT',t('cli.doctor.invalid',{value:p.positionals[0]}));
  return {json:p.json,help:p.help};
}


export function doctorResult(facts:DoctorFacts):DoctorResult {
  const {installation,path,runtime,version}=facts;
  const checks:DoctorCheck[]=[
    {id:'installation',status:installation==='managed'?'pass':installation==='invalidRelease'?'fail':'warning',
      message:t(`cli.doctor.${installation}`),...installation==='managed'?{}:{repair:t('cli.doctor.reinstall')}},
    {id:'path',status:path==='pathReady'?'pass':path==='pathMissing'?'warning':'fail',
      message:t(`cli.doctor.${path}`),...path==='pathReady'?{}:{repair:t('cli.doctor.pathRepair')}},
    {id:'runtime',status:'pass',message:t('cli.doctor.runtime',{version:runtime})}
  ];
  return {outputVersion:3,action:'doctor',status:resultStatus(checks),version,checks,scannedSources:false,networkUsed:false};
}
export async function runDoctorCli(argv: string[]): Promise<number> {
  const {json, help} = parseDoctorArgs(argv);
  if (help) { writeHelp('system', ['doctor', ...argv]); return 0; }
  const reply=await terminal().operations.maintenance({action:'doctor'},terminal().signal);
  if(reply.action!=='doctor')throw new CoreError('PROTOCOL_ERROR','doctor');
  const result=doctorResult(reply.facts);
  if (json) terminal().stdout.write(JSON.stringify(result) + '\n');
  else {
    for (const check of result.checks) {
      terminal().stdout.write([t(`cli.doctor.${check.status}`), check.id, check.message].join('\t') + '\n');
      if (check.repair) terminal().stdout.write('  ' + check.repair + '\n');
    }
    terminal().stdout.write(t('cli.doctor.boundary') + '\n');
  }
  return result.status === 'fail' ? 1 : result.status === 'warning' ? 2 : 0;
}
