import {createInterface} from 'node:readline/promises';
import {CoreError} from '@wombat/runtime/contracts';
import {t} from '../copy/index.js';
import type {HumanReview} from '@wombat/evaluation';
import {terminal} from '../session.js';
import {invalidInput,parseOptions} from './human-input.js';

export async function reviewCli(args:string[]) {
  if (!terminal().stdin.isTTY||!terminal().stdout.isTTY||args.includes('--json')||args.includes('--no-input'))
    throw new CoreError('INVALID_ARGUMENT',t('cli.review.tty'));
  const {get,positionals,help}=parseOptions(args,['--run','--side','--assessment']);
  const side=get('--side');
  if (help||positionals.length!==1||side!==undefined&&side!=='baseline'&&side!=='candidate') invalidInput('review');
  const input=await terminal().operations.reviewInput(process.cwd(),positionals[0],side,get('--run'),get('--assessment'));
  const display=(value:object)=>terminal().stdout.write(JSON.stringify(value,null,2).replace(
    /[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+'\n');
  display(input);
  const rl=createInterface({input:terminal().stdin,output:terminal().stdout});
  const ask=(prompt:string)=>rl.question(prompt+' ',{signal:terminal().signal});
  try {
    const reviewer=await ask(t('cli.review.reviewer'));
    const comment=await ask(t('cli.review.comment'));
    const scores:HumanReview['scores']=[];
    for (const check of input.checks) {
      display(check);
      const status=(await ask(t('cli.review.status'))).trim();
      if (!status) continue;
      if (status!=='pass'&&status!=='fail') invalidInput('status');
      const quote=await ask(t('cli.review.quote'));
      const reason=await ask(t('cli.review.reason'));
      scores.push({id:check.id,status,quote,reason});
    }
    display({reviewer,comment,scores});
    if (await ask(t('cli.review.save'))==='yes') {
      const result=await terminal().operations.saveHumanReview(input.project,input.reference,{reviewer,comment,scores});
      terminal().stdout.write(t('cli.review.saved')+'\n');
      display(result.reference);
    } else terminal().stdout.write(t('cli.review.discard')+'\n');
    return 0;
  } finally {rl.close();}
}
