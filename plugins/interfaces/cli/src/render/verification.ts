import {label,t} from '../copy/index.js';
import type {Result,TrialOutput} from '../ports.js';
import {terminal} from '../session.js';

function remaining(count:number){
  return t('cli.verify.remaining',{count});
}

export function trialResult(data:TrialOutput,verb:string,project:string,plan?:string){
  const selectedProject=project===process.cwd()?undefined:project;
  const result:Result<TrialOutput>&{references?:string[]}={status:'completed',summary:'',data};
  const execution=(state:string)=>state==='cancelling'?t('cli.verify.cancelling'):label(state);
  const remember=(ids:string[])=>terminal().operations.references?.remember(project,ids.map(id=>({kind:'R',id})))??ids;
  if('records' in data){
    const refs=data.records.length?remember(data.records.map(r=>r.id)):[];
    result.references=refs;
    result.summary=data.records.map((r,i)=>[refs[i],r.goal,r.target,execution(r.execution),remaining(r.remaining)].join(' · ')).join('\n');
    if(refs.length){
      result.summary+='\n'+t('cli.verify.open');
      result.next={operation:'trial.status',id:refs[0]};
    }else result.summary=t('cli.verify.empty');
  }else if('preview' in data){
    result.summary=[data.agent,data.model,data.tasks.join(' / '),remaining(data.remaining),
      t('cli.verify.scope',{files:data.materials.join(', ')}),t('cli.verify.check')].join(' · ');
    result.next={operation:'trial.start',arguments:['start','--plan',plan!,'--preview',data.preview]};
  }else{
    result.references=remember([data.id]);
    const ref=result.references[0];
    const state=data.execution;
    const lines=[t('cli.verify.record'),ref,execution(state),remaining(data.remaining)];
    if(state==='ready'&&data.ticket){
      result.status='waiting';
      lines.push(t('cli.verify.authorize'));
      result.next={operation:'trial.next',arguments:['next',ref,'--ticket',data.ticket]};
    }else if(state==='running'||state==='cancelling'){
      result.status='in_progress';
      result.next={operation:'trial.status',id:ref};
    }else{
      if(state==='failed'&&verb==='next')result.status='failed';
      lines.push(state==='cancelled'?t('cli.verify.cancelled'):state==='failed'?t('cli.verify.failed'):
        data.recommendation==='adopt'?t('cli.verify.adopt'):data.recommendation==='keep_original'?t('cli.verify.keep'):t('cli.verify.unknown'));
      result.next={operation:'report',id:ref};
    }
    result.summary=lines.join(' · ');
  }
  return {result,selectedProject};
}
