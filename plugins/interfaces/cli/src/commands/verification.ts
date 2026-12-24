import {resolve} from 'node:path';
import {CoreError} from '../contracts.js';
import {terminal} from '../session.js';
import {printResult} from '../render/output.js';
import {t} from '../copy/index.js';
import {parseOptions,invalidInput} from './human-input.js';
import {readValue} from './detail-cli.js';
import {trialResult} from '../render/verification.js';
import {lookup} from './references.js';
import type {Operations} from '../ports.js';

const trials={
  preview:['--plan'],start:['--plan','--preview'],next:['--ticket'],status:[],cancel:[],find:['--goal','--target'],
};
const usage=[
  'wombat trial preview --plan FILE',
  'wombat trial start --plan FILE --preview HASH',
  'wombat trial next ID --ticket HASH',
  'wombat trial status ID',
  'wombat trial cancel ID --confirm',
  'wombat trial find (--goal TEXT | --target PATH)',
];

const sample=()=>({
  changeId:'<changeId>',revision:'<revision>',goal:'<goal>',model:'<model>',scope:'once',
  files:['scripts/install.sh'],requires:[],tasks:[{title:t('cli.verify.sampleTitle'),prompt:t('cli.verify.samplePrompt'),output:'scripts/install.sh',
    requiredText:'--help',protectedText:[],commands:['bash -n scripts/install.sh']}],
});

export async function verificationCli(argv:string[]){
  const [root,verb]=argv;
  const {operations,signal,stdout}=terminal();
  const trial=root==='trial';
  if(!verb||argv.includes('--help')||argv.includes('-h')){
    const examples=trial?[{task:t('cli.verify.template'),command:'wombat trial preview --plan plan.json --json',plan:sample()}]:[];
    const lines=trial?[t('cli.verify.trial'),...usage,t('cli.verify.plan'),t('cli.verify.fields'),
      examples[0].task,JSON.stringify(examples[0].plan),examples[0].command]:[
      root==='eval'?t('cli.verify.eval'):t('cli.verify.review'),root==='eval'?'wombat eval review ID [--run RUN] [--reply FILE]':
        'wombat diagnose review ID --agent AGENT --execution HASH --delegate [--role diagnoser|trace|triage|consolidator] [--other HASH]... [--layer LAYER] [--reply FILE]'];
    const help=[...lines,'[--project PATH] [--json]'].join('\n');
    stdout.write((argv.includes('--json')?JSON.stringify({outputVersion:1,command:'wombat '+root,help,commands:trial?Object.keys(trials):['review'],examples,next:[]}):help)+'\n');
    return 0;
  }
  const version=(s:string)=>/^[0-9a-f]{64}$/.test(s)?s:invalidInput('HASH');
  const action=verb as keyof typeof trials;
  if(trial&&!Object.hasOwn(trials,action))invalidInput(verb);
  const keys=trial?trials[action]:root==='eval'?['--run','--reply']:['--agent','--execution','--role','--other','--layer','--reply'];
  const options=parseOptions(argv.slice(2),['--project',...keys],trial&&verb==='cancel'?['--confirm']:root==='diagnose'?['--delegate']:[],['--other']);
  const {get,positionals,flags,json}=options;
  if(root==='diagnose'&&!flags.has('--delegate'))throw new CoreError('AUTHORIZATION_REQUIRED','--delegate',{field:'--delegate'});
  if(trial&&verb==='cancel'&&!flags.has('--confirm'))throw new CoreError('AUTHORIZATION_REQUIRED','--confirm',{field:'--confirm'});
  const project=operations.projectRoot(resolve(get('--project')??process.cwd()));
  const required=(key:string)=>get(key)??invalidInput(key);
  const byId=!trial||!['start','preview','find'].includes(verb);
  if(positionals.length!==Number(byId))invalidInput(root);
  const ref=byId&&root!=='diagnose'?lookup(project,positionals[0],'R'):undefined;
  const id=ref?.id??positionals[0];
  if(trial){
    const input=verb==='start'||verb==='preview'?{plan:readValue(required('--plan'),'--plan',false),
      ...verb==='start'?{preview:version(required('--preview'))}:{}}:
      verb==='find'?{goal:get('--goal'),target:get('--target')}:
      verb==='next'?{id,ticket:version(required('--ticket'))}:{id};
    const data=await operations.trial(action,{project,...input},signal);
    const {result,selectedProject}=trialResult(data,verb,project,get('--plan'));
    printResult(result,json,undefined,false,false,selectedProject);
    return result.status==='failed'?1:0;
  }
  const reply=get('--reply')?readValue(required('--reply'),'--reply',false):undefined;
  let input:Parameters<Operations['review']>[0];
  if(root==='eval'){
    if(ref?.runId&&get('--run')&&get('--run')!==ref.runId)invalidInput('--run');
    input={kind:'eval',project,id,runId:ref?.runId??required('--run'),reply};
  }else{
    const agent=required('--agent');
    if(!operations.isAgent(agent))invalidInput('--agent');
    const role=get('--role')??'diagnoser',others=options.all('--other').map(version),layer=get('--layer');
    if(layer&&role!=='consolidator'||others.length&&role!=='triage'&&role!=='consolidator')invalidInput('--role');
    const stage=role==='triage'?{role,others} as const:role==='consolidator'?{role,others,layer:required('--layer')} as const:
      role==='trace'||role==='diagnoser'?{role} as const:invalidInput('--role');
    input={kind:'diagnose',project,id:lookup(project,id,'D')?.id??id,agent,execution:version(required('--execution')),stage,reply};
  }
  const data=await operations.review(input,signal);
  printResult({status:data.handoff?'waiting':'completed',summary:t(data.handoff?'cli.verify.pending':'cli.verify.done'),data},json);
  return 0;
}
