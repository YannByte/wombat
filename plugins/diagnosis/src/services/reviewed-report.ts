import {indexDiagnosis} from './latest.js';
import {randomUUID} from 'node:crypto';
import {object} from '@wombat/runtime';
import type {DiagnosisStorage} from '../storage.js';
import {CoreError,type DiagnosisResult,type DiagnosisDetail,type DiagnosisInspection} from '../contracts.js';
import {isDiagnosisResult} from '../generated/validate-records.js';
import {classify} from '../domain/priority.js';
import {addFlaw} from '../domain/consolidate.js';
import type {Grouping} from '../domain/attribution.js';

type Review={outputSha256:string}&({execution:string;details:DiagnosisDetail[];reviewGaps:string[];inspections?:DiagnosisInspection[];additions:DiagnosisResult['issues']}|{screened:string[];selected:string[]}|{groups:Grouping[]});
const conflict=()=>new CoreError('CHECK_CONFLICT','The frozen diagnosis or its review changed.');

// Accept only verified additions. Preserve the frozen observations and denominators.
// Keep a series per original run so simultaneous reviews cannot erase one another.
export function publishReview(storage:DiagnosisStorage,saved:{run:DiagnosisResult;project:string;sources:string[];snapshot?:import('../domain/explore.js').Snapshot},
  review:Review,submit:boolean){
  const {project,sources}=saved;
  const base=saved.run.diagnosisId;
  return storage(storage.files.open(project),db=>{
    const prior=db.read('review-report',review.outputSha256);
    if(prior){
      if(typeof prior.value!=='string')throw conflict();
      return prior.value;
    }
    if(!submit)return;
    const head=db.read('review-head',base);
    let run=saved.run;
    if(head){
      if(typeof head.value!=='string')throw conflict();
      const record=db.read('diagnosis',head.value)?.value;
      if(!object(record)||record.version!==2||record.project!==project||!isDiagnosisResult(record.run)||
        record.run.diagnosisId!==head.value||record.run.analysis.parentDiagnosisId!==base)throw conflict();
      run=record.run;
    }
    const details=run.details??[];
    const tasks=new Map(run.history.tasks.map(t=>[t.execution,t]));
    const byId=new Map(details.map(d=>[d.id,d]));
    if('screened' in review){
      run.analysis.mode='selective';
      run.analysis.screened=[...new Set([...run.analysis.screened??[],...review.screened])];
      run.analysis.selected=[...new Set([...run.analysis.selected??[],...review.selected])];
    }else if('details' in review){
      const task=tasks.get(review.execution);
      if(!task)throw conflict();
      for(const d of review.details){
        const previous=byId.get(d.id);
        if(d.execution!==review.execution||d.version!==task.version||d.source!==task.source)throw conflict();
        if(!previous){
          const issue=review.additions.find(i=>i.id===d.id);
          if(!d.hypothesis||!issue||run.issues.some(i=>i.id===d.id))throw conflict();
          run.issues.push(issue);
        }else if(previous.execution!==review.execution)throw conflict();
        const local=run.priority?.focus;
        if(local?.stageOrder&&local.detailId===d.id&&local.followup&&previous){
          const follow=previous.steps.find(s=>s.id===local.followup);
          if(follow){
            d.followup=[...new Set([follow.id,...d.followup??[]])].slice(0,512);
            if(!d.steps.some(s=>s.id===follow.id))d.steps.push(follow);
          }
        }
        byId.set(d.id,{...d,leads:previous?.leads??d.leads,matchedScript:previous?.matchedScript});
      }
      if(review.inspections?.length)task.inspections=review.inspections;
      if(review.reviewGaps.length){
        task.reviewGaps=review.reviewGaps;
        run.partial=true;
      }
      task.attributed=review.details.filter(d=>d.responsible.length).length;
      run.analysis.reviewed=[...new Set([...run.analysis.reviewed??[],review.execution])];
      run.analysis.uncovered=run.analysis.uncovered.filter(id=>id!==review.execution);
    }else for(const group of review.groups){
      const affected=new Set<string>();
      for(const id of group.ids){
        const d=byId.get(id),task=d&&tasks.get(d.execution);
        if(!d||!task?.ended||task.trial||d.counterevidence.length||
          !d.responsibilities?.some(a=>a.anchor===group.anchor&&a.layer===group.layer))throw conflict();
        affected.add(task.task??task.execution);
      }
      if(affected.size<2)throw conflict();
      for(const issue of run.issues)if(issue.diagnoses.some(id=>group.ids.includes(id)))
        addFlaw(issue.flaws,base,group,affected.size);
    }
    run.details=[...byId.values()];
    run.total=run.returned=run.issues.length;
    run.affectedTasks=new Set(run.details.filter(d=>d.ended&&!tasks.get(d.execution)?.trial)
      .map(d=>tasks.get(d.execution)?.task??d.execution)).size;
    for(const row of run.coverage)row.attributed=run.details.filter(d=>d.layers.includes(row.layer)).length;
    for(const issue of run.issues)if(issue.diagnoses.length)
      issue.gaps=[...new Set(issue.diagnoses.flatMap(id=>byId.get(id)?.gaps??[]))];
    // Recheck the frozen local experiment against the merged evidence.
    classify(run);
    const id=randomUUID();
    run.diagnosisId=id;
    run.analysis.parentDiagnosisId=base;
    if(!isDiagnosisResult(run)||Buffer.byteLength(JSON.stringify(run))>32*1024*1024)
      throw new CoreError('RESOURCE_LIMIT','Narrow the diagnosis scope.');
    db.save('diagnosis',id,{version:2,project,run,sources,snapshot:saved.snapshot},0);
    indexDiagnosis(db,run);
    db.save('review-report',review.outputSha256,id,0);
    db.save('review-head',base,id,head?.version??0);
    return id;
  });
}
