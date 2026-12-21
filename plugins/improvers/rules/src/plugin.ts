import {defineComponent} from 'cordis';
import {type Improver} from '@wombat/improvement';
import {CoreError} from '@wombat/protocol/contracts';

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
