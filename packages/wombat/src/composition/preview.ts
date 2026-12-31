import {mount,runRequest} from '@wombat/runtime';
import {readSuiteDefinition} from '@wombat/workspace';
import {localStorage} from '@wombat/storage';
import {previewComparison,previewSuite,type SuitePreviewInput} from '@wombat/evaluation';
import {standardPlugin} from '@wombat/evaluator-standard';
import {previewImprovement} from '@wombat/improvement';
import {harness2Binding} from '@wombat/improver-harness2';
import {providers,workspaceAgents} from './agents.js';
import {enforce} from './policy.js';

export const previews={
  previewComparison(criteria:Parameters<typeof previewComparison>[0],signal:AbortSignal) {
    enforce('plan.preview',['read']);
    return runRequest(signal,async ctx=>{
      await mount(ctx,[standardPlugin]);
      return previewComparison(criteria,ctx.evaluator);
    });
  },
  previewImprovement(request:Parameters<typeof previewImprovement>[0],item:Parameters<typeof previewImprovement>[1],signal:AbortSignal) {
    enforce('plan.preview',['read']);
    return runRequest(signal,async ctx=>{
      await mount(ctx,[harness2Binding(request).method]);
      return previewImprovement(request,item,providers[request.agent].layout.instructionTarget,ctx.improver);
    });
  },
  previewSuite(input:SuitePreviewInput,signal:AbortSignal) {
    enforce('plan.preview',['read']);
    return runRequest(signal,async ctx=>{
      const {agent}=input;
      await mount(ctx,[...workspaceAgents([agent]),standardPlugin]);
      const product=ctx[`agent.${agent}`];
      return previewSuite(input,ctx.evaluator,{agent,staticAgent:ctx.workspaceAgent.static,
        task:!!product.sessions,skill:!!product.sessions && !!product.skill});
    });
  },
  suiteCases(project:string,id:string) {
    enforce('plan.preview',['read']);
    return readSuiteDefinition(localStorage().workspace.files,project,id).caseIds;
  },
};
