import assert from 'node:assert/strict';
import type {DiagnosisResult} from '../src/contracts.js';

type Report=Pick<DiagnosisResult,'history'|'analysis'|'priority'>;
type Focus=NonNullable<NonNullable<Report['priority']>['focus']>;
type Option=Pick<Focus,'kind'|'source'|'line'|'version'|'step'|'verifyFirst'>;
export type WindowLabel={
  id:string;
  // The evaluator supplies a common family for all variants of each source.
  families:string[];
  worth:string[];
  missing:string[];
  misattributed:string[];
  expected:'unchanged'|'insufficient'|Option[];
};

// Test-only arithmetic for pre-labelled windows, independent of ranking. Do
// not infer labels from the diagnosis or let a manual review fill an empty slot.
export function audit(windows:{label:WindowLabel;report:Report}[],tuningFamilies:Set<string>,cap:number){
  assert.ok(Number.isSafeInteger(cap)&&cap>0);
  const sources=new Set(tuningFamilies),ids=new Set<string>();
  const worth=new Set<string>(),selected=new Set<string>(),missedForEvidence=new Set<string>();
  const stages=[],wrongAttributions=[],unfinished=[];
  const top={hits:0,windows:0},unchanged={falseRecommendations:0,windows:0},insufficient={...unchanged};
  for(const {label,report} of windows){
    assert.ok(!ids.has(label.id),'repeated window');
    ids.add(label.id);
    assert.ok(label.families.length);
    for(const family of new Set([...label.families,...report.history.tasks.map(t=>t.source)])){
      assert.ok(!sources.has(family),'source overlap');
      sources.add(family);
    }
    const {analysis,history,priority}=report;
    assert.ok(analysis.shortlist);
    assert.equal(analysis.mode,'selective');
    assert.equal(analysis.budget?.sessions,cap);
    const task=new Map(history.tasks.map(t=>[t.execution,t.task??t.execution]));
    const {considered,candidates,picks}=analysis.shortlist;
    const assigned=picks.slice(0,cap).map(p=>p.execution);
    assert.deepEqual(analysis.selected,assigned,'manual selection or different cap');
    assert.ok(assigned.every(id=>task.has(id)));
    const chosen=new Set(assigned.map(id=>task.get(id)!));
    assert.equal(chosen.size,assigned.length);
    const reviewed=new Set(analysis.reviewed);
    for(const id of reviewed)assert.ok(assigned.includes(id),'unexpected review');
    for(const id of assigned)if(!reviewed.has(id))unfinished.push({window:label.id,execution:id});
    stages.push({window:label.id,considered,candidates,selected:chosen.size,reviewed:reviewed.size});
    for(const id of label.worth)worth.add(id);
    for(const id of chosen)selected.add(id);
    for(const id of label.missing)if(label.worth.includes(id)&&!chosen.has(id))missedForEvidence.add(id);
    for(const id of label.misattributed)wrongAttributions.push({window:label.id,task:id});
    const focus=priority?.focus;
    if(Array.isArray(label.expected)){
      assert.ok(label.expected.length);
      top.windows++;
      if(focus&&label.expected.some(o=>o.kind===focus.kind&&o.source===focus.source&&o.line===focus.line&&
        o.version===focus.version&&o.step===focus.step&&o.verifyFirst===focus.verifyFirst))top.hits++;
    }else{
      const group=label.expected==='unchanged'?unchanged:insufficient;
      group.windows++;
      // A request to verify current evidence is not an instruction to change the project.
      if(focus&&!focus.verifyFirst)group.falseRecommendations++;
    }
  }
  const missed=[...worth].filter(id=>!selected.has(id));
  const ratio=(hits:number,total:number)=>total?{rate:hits/total}:{};
  const hits=worth.size-missed.length;
  return {stages,recall:{hits,tasks:worth.size,...ratio(hits,worth.size)},
    top:{...top,...ratio(top.hits,top.windows)},unchanged,insufficient,
    missed,missing:missed.filter(id=>missedForEvidence.has(id)),wrongAttributions,unfinished};
}
