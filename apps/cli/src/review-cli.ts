import {createInterface} from 'node:readline/promises';
import {CoreError} from '@wombat/protocol';
import {t} from '@wombat/protocol/locale';
import {reviewInput,saveHumanReview,type HumanReview} from './composition/index.js';
import {invalidInput,parseOptions} from './human-input.js';

export async function reviewCli(args:string[]) {
  if (!process.stdin.isTTY||!process.stdout.isTTY||args.includes('--json')||args.includes('--no-input'))
    throw new CoreError('INVALID_ARGUMENT',t('cli.approval.tty'));
  const {get,positionals,help}=parseOptions(args,['--run','--side','--assessment']);
  const side=get('--side');
  if (help||positionals.length!==1||side!==undefined&&side!=='baseline'&&side!=='candidate') invalidInput('review');
  const input=await reviewInput(process.cwd(),positionals[0],side,get('--run'),get('--assessment'));
  const display=(value:object)=>process.stdout.write(JSON.stringify(value,null,2).replace(
    /[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+'\n');
  display(input);
  const rl=createInterface({input:process.stdin,output:process.stdout});
  const ask=(prompt:string)=>rl.question(prompt+' ');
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
      const result=await saveHumanReview(input.project,input.reference,{reviewer,comment,scores});
      display(result.reference);
    }
    return 0;
  } finally {rl.close();}
}
