import {resolve} from 'node:path';
import type {HarnessResult} from '../contracts.js';
import type {Result} from '../ports.js';
import type {Reference} from '../ports.js';
import {terminal} from '../session.js';
import {invalidInput} from './human-input.js';
import {projectCommand} from './command.js';

export function lookup<K extends Reference['kind']>(project:string,value:string|undefined,kind:K){
  if(!value||!new RegExp('^'+kind+'[a-f0-9]{10}(:[1-9][0-9]*)?$').test(value))return;
  const ref=terminal().operations.references?.resolve(resolve(project),value);
  if(!ref||ref.kind!==kind)invalidInput(value);
  return ref as Extract<Reference,{kind:K}>;
}

type Change=Extract<HarnessResult,{kind:'change'}>;
export function changeRef(review:Change,verification=review.verification):Reference|undefined{
  if(review.status==='applied'&&review.receiptId)return {kind:'U',id:review.receiptId};
  if(review.status!=='proposed'||review.revision!==review.activeRevision)return;
  return {kind:'C',id:review.changeId,revision:review.revision,activationVersion:review.activationVersion,
    treeSha256:review.unverifiedPaths?.length?review.treeSha256:undefined,verification};
}

export function identify(result:Result<unknown>,project:string,json:boolean,review?:Change,report?:{id:string;runId?:string}){
  const service=terminal().operations.references;
  const data=result.data as HarnessResult|undefined;
  if(!service||!data||typeof data!=='object')return result;
  const refs:Reference[]=[];
  if(data.kind==='suite')refs.push({kind:'R',id:data.suiteRunId});
  if(data.kind==='evaluation')refs.push({kind:'R',id:data.plan.evaluationId,runId:data.run?.runId});
  if(data.kind==='improvement'||data.kind==='exploration')refs.push({kind:'R',id:data.explorationId});
  const change=review??(data.kind==='change'?data:undefined);
  const candidate=change&&changeRef(change);
  if(candidate)refs.push(candidate.kind==='C'&&report?{...candidate,report:{id:report.id,runId:report.runId}}:candidate);
  if(!refs.length)return result;
  const ids=service.remember(project,refs);
  if(json)return {...result,references:ids};
  let summary=result.summary;
  for(const [index,ref] of refs.entries()){
    if(ref.kind==='R'){
      if(summary.includes(ref.id))summary=summary.replace(ref.id,ids[index]);
      else summary=ids[index]+'  '+summary;
    }else if(ref.kind==='C'||ref.kind==='U'){
      const command=projectCommand(project,ref.kind==='C'?'apply':'undo',ids[index]);
      if(review&&data.kind!=='improvement')summary=ids[index]+'  '+summary;
      else if(ref.kind==='U'&&data.kind==='change')summary=summary.split('\n')[0].replace(data.changeId,ids[index])+'\n'+command;
      else summary+='\n'+command;
    }
  }
  if(!result.next&&refs.length===1&&refs[0].kind==='R'&&result.status==='completed'&&
      (data.kind==='suite'||data.kind==='evaluation'||data.kind==='exploration')){
    summary+='\n'+projectCommand(project,'report',ids[0]);
  }
  return {...result,summary};
}
