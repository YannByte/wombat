import {defineComponent} from 'cordis';
import type {Agent} from '@wombat/workspace';
import {type Improver} from '@wombat/improvement';
import {CoreError} from '@wombat/protocol/contracts';
import type {RulesStorage} from './storage.js';
import type {RulesRequest} from './operations.js';
import {checkWorkspace,verifyCheck,type CheckPorts} from './services/check.js';
import {checkFindings,findingForProposal,readCheck} from './services/records.js';
import {improve,supportsRepair} from './services/repair.js';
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

export function rulesPlugin(assembly:(agents:Agent[])=>string,asMethod=false) {
  const rules=ruleIndex(Object.values(ruleGroups));
  return defineComponent({
    name:'rules',revision:4,
    inject:['workspaceFacts','rulesStorage','requestSignal'],
    apply(ctx) {
      const {rulesStorage,requestSignal,workspaceFacts:facts}=ctx;
      const ports={facts,rules,assembly};
      ctx.provide('rules',checks(rulesStorage,ports,requestSignal));
      if (asMethod) ctx.provide('improver',{
        id:'rules',
        improve(context) {
          if (!context.finding) throw new CoreError('CAPABILITY_UNAVAILABLE','A rule finding is required.');
          return improve(rulesStorage,ports,requestSignal,context.finding);
        },
      } satisfies Improver);
    },
  });
}
