import {defineComponent} from 'cordis';
import type {Agent} from '@wombat/workspace';
import {type Improver} from '@wombat/improvement';
import {CoreError} from '@wombat/protocol/contracts';
import type {RulesStorage} from './storage.js';
import type {RulesRequest} from './operations.js';
import {checkWorkspace,verifyCheck,type CheckPorts} from './services/check.js';
import {checkFindings,findingForProposal,readCheck} from './services/records.js';
import {inspectRepair,recheckRepair,recheckFinding,supportsRepair} from './services/repair.js';
import {ruleIndex} from './domain/rule.js';
import {ruleGroups} from './groups/index.js';

function reader(storage:RulesStorage) {
  return {
    scope:(project:string,id:string)=>readCheck(storage,project,id).query,
    read:checkFindings.bind(null,storage),
    findingForProposal:findingForProposal.bind(null,storage),
  };
}

function checks(storage:RulesStorage,ports:CheckPorts,signal:AbortSignal) {
  return {
    inspect:inspectRepair.bind(null,storage,ports,signal),
    recheckFinding:recheckFinding.bind(null,storage,ports,signal),
    recheckCandidate:recheckRepair.bind(null,storage,ports,signal),
    supportsRepair:(proof:Parameters<typeof supportsRepair>[1])=>supportsRepair(storage,proof,ports,signal),
    binding:(scope:Extract<RulesRequest,{action:'check'}>)=>ports.assembly(scope.configurationAgents??[]),
    check:(request:Extract<RulesRequest,{action:'check'}>)=>checkWorkspace(storage,request,ports,signal),
    recheck:(request:Extract<RulesRequest,{action:'recheck'}>)=>checkWorkspace(storage,request,ports,signal),
    verify:(project:string,reference:{checkId:string;rules:string[]},candidate?:{changeId:string;revision:string})=>
      verifyCheck(storage,project,reference,ports,signal,candidate),
  };
}

declare module 'cordis' {
  interface Context {
    rulesStorage:RulesStorage;
    rulesReader:ReturnType<typeof reader>;
    rules:ReturnType<typeof checks>;
  }
}

export const rulesReaderPlugin=defineComponent({
  name:'rules.read',revision:1,inject:['rulesStorage'],
  apply(ctx){ctx.provide('rulesReader',reader(ctx.rulesStorage));},
});

export function rulesPlugin(assembly:(agents:Agent[])=>string) {
  const rules=ruleIndex(Object.values(ruleGroups));
  return defineComponent({
    name:'rules',revision:4,
    inject:['workspaceFacts','rulesStorage','requestSignal'],
    apply(ctx) {
      const {rulesStorage,requestSignal,workspaceFacts:facts}=ctx;
      const ports={facts,rules,assembly};
      ctx.provide('rules',checks(rulesStorage,ports,requestSignal));
    },
  });
}

export const rulesMethodPlugin=defineComponent({
  name:'rules.method',revision:1,
  apply(ctx){
    ctx.provide('improver',{
      id:'rules',revision:'1',
      plan(){
        return {verification:'static',capabilities:['evidence.read','revision.register','check.recheck'],
          estimate:{sessions:0},roles:[],deliveryRoles:[],blind:false,probeOnly:false};
      },
      async improve({checks,evidence,revisions}) {
        const finding=evidence.list().find(f=>f.kind==='finding');
        if (!finding || !checks) throw new CoreError('CAPABILITY_UNAVAILABLE','A rule finding is required.');
        if (!checks.inspect(finding.ref))
          return {decision:{kind:'no_change'},reason:'NO_UNIQUE_REPAIR',gaps:['NO_UNIQUE_REPAIR'],candidates:[]};
        await revisions.register({finding:finding.ref});
        const [{attemptId}]=evidence.history();
        if (!checks.recheck(attemptId))
          return {decision:{kind:'no_change'},reason:'RECHECK_FAILED',gaps:['RECHECK_FAILED'],candidates:[]};
        return {decision:{kind:'review',attempt:attemptId},reason:'RECHECK_PASSED',gaps:[],candidates:[attemptId]};
      },
    } satisfies Improver);
  },
});
