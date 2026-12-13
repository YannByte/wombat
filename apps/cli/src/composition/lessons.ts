import type { ImprovementService } from '@wombat/improvement';
import { type Attribution, type EvaluationPlan } from '@wombat/protocol';
import { attribute, type LessonEvidence, type WorkspaceService } from '@wombat/workspace';
import type { EvaluationEvidence } from '@wombat/evaluation';

export function lessonBridge(workspace:Pick<WorkspaceService,'archivedRevision'|'lessonRequirements'|'prepareLessons'>,
  evaluation:Pick<EvaluationEvidence,'trialEvidence'|'lessonTrials'>,
  lessonReflections?:ImprovementService['lessonReflections']) {
  const {archivedRevision,lessonRequirements}=workspace;
  const {trialEvidence,lessonTrials}=evaluation;
  function verifyLessons(...args:Parameters<typeof lessonRequirements>):LessonEvidence {
    const requirements=lessonRequirements(...args);
    const {project}=args[0];
    return {...lessonTrials(project,requirements),reflections:lessonReflections?.(project,requirements)??new Map()};
  }

  function attribution(reference: Attribution['candidate'], feedback?: string) {
    const evidence=trialEvidence(reference);
    return attribute({...evidence,edit:archivedRevision(evidence.changeId,evidence.revision)},feedback);
  }

  const prepareLessons:import('@wombat/workspace').LessonResolver=(scope,frozen,edit)=>{
    const proof=scope.lessons && scope.taskKey
      ?verifyLessons({...scope,taskKey:scope.taskKey},scope.lessons,frozen)
      :{trials:new Map(),comparisons:new Map(),reflections:new Map()};
    return workspace.prepareLessons(proof,scope,frozen,edit);
  };

  function recheckLessons(plan: EvaluationPlan) {
    if (plan.lessons) prepareLessons(plan, true);
  }
  return {verifyLessons,prepareLessons,attribution,recheckLessons};
}
