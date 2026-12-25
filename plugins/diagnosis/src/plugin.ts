import {DiagnosisService} from './services/diagnosis.js';
import {defineComponent} from 'cordis';
import type {Agent} from '@wombat/workspace';
import type {DiagnosisStorage} from './storage.js';
import type {DiagnosisRequest} from './operations.js';
import {checkWorkspace,verifyCheck,type CheckPorts} from './services/check.js';
import {checkFindings,findingForProposal,readCheck} from './services/records.js';
import {inspectRepair,recheckRepair,recheckFinding,supportsRepair} from './services/repair.js';
import {ruleIndex} from './domain/rule.js';
import {ruleGroups} from './groups/index.js';

function reader(storage:DiagnosisStorage,signal:AbortSignal) {
  return {
    service:new DiagnosisService(storage,signal),
    scope:(project:string,id:string)=>readCheck(storage,project,id).query,
    read:checkFindings.bind(null,storage),
    findingForProposal:findingForProposal.bind(null,storage),
  };
}

function checks(storage:DiagnosisStorage,ports:CheckPorts,signal:AbortSignal) {
  return {
    inspect:inspectRepair.bind(null,storage,ports,signal),
    recheckFinding:recheckFinding.bind(null,storage,ports,signal),
    recheckCandidate:recheckRepair.bind(null,storage,ports,signal),
    supportsRepair:(proof:Parameters<typeof supportsRepair>[1])=>supportsRepair(storage,proof,ports,signal),
    binding:(scope:Extract<DiagnosisRequest,{action:'check'}>)=>ports.assembly(scope.configurationAgents??[]),
    check:(request:Extract<DiagnosisRequest,{action:'check'}>,capture?:CheckPorts['capture'])=>checkWorkspace(storage,request,{...ports,capture},signal),
    recheck:(request:Extract<DiagnosisRequest,{action:'recheck'}>)=>checkWorkspace(storage,request,ports,signal),
    verify:(project:string,reference:{checkId:string;rules:string[]},candidate?:{changeId:string;revision:string})=>
      verifyCheck(storage,project,reference,ports,signal,candidate),
  };
}

declare module 'cordis' {
  interface Context {
    diagnosisStorage:DiagnosisStorage;
    diagnosisReader:ReturnType<typeof reader>;
    diagnosis:ReturnType<typeof checks>;
  }
}

export const diagnosisReaderPlugin=defineComponent({
  name:'diagnosis.read',revision:2,inject:['diagnosisStorage','requestSignal'],
  apply(ctx){ctx.provide('diagnosisReader',reader(ctx.diagnosisStorage,ctx.requestSignal));},
});

export function diagnosisPlugin(assembly:(agents:Agent[])=>string) {
  const rules=ruleIndex(Object.values(ruleGroups));
  return defineComponent({
    name:'diagnosis',revision:1,
    inject:['workspaceFacts','diagnosisStorage','requestSignal'],
    apply(ctx) {
      const {diagnosisStorage,requestSignal,workspaceFacts:facts}=ctx;
      const ports={facts,rules,assembly};
      ctx.provide('diagnosis',checks(diagnosisStorage,ports,requestSignal));
    },
  });
}
