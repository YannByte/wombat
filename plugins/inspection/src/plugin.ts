import type {Repair} from '@wombat/workspace';
import {defineComponent} from 'cordis';
import type {InspectionStorage} from './storage.js';
import type {InspectionRequest} from './operations.js';
import type {Agent} from '@wombat/workspace';
import {checkWorkspace,verifyInspection} from './services/check.js';
import {linkRepairs,checkFindings,findingForProposal,readCheck,supportsRepair} from './services/records.js';
import {ruleIndex,type Inspector} from './ports/inspector.js';

function reader(storage:InspectionStorage) {
  return {
    scope:(project:string,id:string)=>readCheck(storage,project,id).query,
    findings:checkFindings.bind(null,storage),
    findingForProposal:findingForProposal.bind(null,storage),
    supportsRepair:supportsRepair.bind(null,storage),
  };
}

declare module 'cordis' {
  interface Context {
    inspectionStorage:InspectionStorage;
    inspectionReader:ReturnType<typeof reader>;
    inspection:{
      verify(project:string,reference:{checkId:string;rules:string[]},candidate?:{changeId:string;revision:string}):ReturnType<typeof verifyInspection>;
      inspect(request:Exclude<InspectionRequest,{action:'check_findings'}>):{result:ReturnType<typeof checkWorkspace>;suggestions:Repair[]};
      linkRepairs(project:string,id:string,links:Parameters<typeof linkRepairs>[3],focused:boolean):ReturnType<typeof linkRepairs>;
    };
    [name:`inspector.${string}`]:Inspector;
  }
}

export const inspectionReaderPlugin=defineComponent({
  name:'inspection.read',revision:2,inject:['inspectionStorage'],
  apply(ctx){ctx.provide('inspectionReader',reader(ctx.inspectionStorage));},
});

export type FindingReader=ReturnType<typeof reader>['findingForProposal'];

export function inspectionPlugin(groups:readonly `inspector.${string}`[],assembly:(agents:Agent[])=>string) {
  return defineComponent({
    name:'core.inspection',revision:6,
    inject:['workspaceFacts','inspectionStorage','requestSignal',...groups],
    apply(ctx) {
      const inspectors=groups.map(name=>ctx[name]);
      const rules=ruleIndex(inspectors);
      const {inspectionStorage,requestSignal,workspaceFacts:facts}=ctx;
      const ports={facts,rules,assembly};
      ctx.provide('inspection',{
        inspect(request) {
          const repairs=new Map<string,Repair>();
          const result=checkWorkspace(inspectionStorage,request,{...ports,repairs},requestSignal);
          if (!repairs.size) return {result,suggestions:[]};
          const saved=readCheck(inspectionStorage,result.project,result.checkId).result;
          const selected=saved.findings.flatMap(item=>
            item.status==='issue' && repairs.has(item.id)?[repairs.get(item.id)!]:[]);
          return {result,suggestions:selected};
        },
        linkRepairs:linkRepairs.bind(null,inspectionStorage),
        verify:(project,reference,candidate)=>verifyInspection(inspectionStorage,project,reference,ports,requestSignal,candidate),
      } satisfies typeof ctx.inspection);
    },
  });
}
