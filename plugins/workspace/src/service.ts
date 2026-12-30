import type {WorkspaceStorage} from './domain/workspace-target.js';
import { caseHealth, caseSnapshot, verifyCaseInputs, freezeCases, frozenCase, readSuiteDefinition, caseAction } from './services/cases.js';
import {discoverComponents} from './services/discovery.js';
import { componentTree, treeSnapshot } from './services/component-tree.js';
import { baselineSnapshot, sourceIdentity, correctionText } from './services/snapshot.js';
import { revisionState, archivedRevision, candidateForEvaluation, changeAction, evidenceForWrite, proposeSuggestion, proposeExploration, proposeWorkspaceEdit } from './domain/change/index.js';
import { caseInputs, taskAction } from './domain/task/index.js';
import { confirmedLessons, lessonRequirements, lessonAction, prepareLessons } from './domain/lesson/index.js';


export function createWorkspaceService(transaction: WorkspaceStorage) {
  const assets=Object.freeze({
    layout:transaction.files.layout,
    confirmedLessons: confirmedLessons.bind(null,transaction),
    caseHealth: caseHealth.bind(null, transaction.files),
    verifyCaseInputs: verifyCaseInputs.bind(null, transaction.files),
    caseSnapshot: caseSnapshot.bind(null, transaction.files),
    freezeCases: freezeCases.bind(null, transaction.files),
    frozenCase: frozenCase.bind(null, transaction.files),
    readSuiteDefinition: readSuiteDefinition.bind(null, transaction.files),
    discoverComponents:discoverComponents.bind(null,transaction.files),
    componentTree:componentTree.bind(null,transaction.files),
    treeSnapshot:treeSnapshot.bind(null,transaction.files),
    baselineSnapshot: baselineSnapshot.bind(null, transaction.files),
    sourceIdentity: sourceIdentity.bind(null, transaction.files),
    correctionText: correctionText.bind(null, transaction.files),
  });
  return {
    assets,
    saveVerifiedCase(request:Extract<Parameters<typeof caseAction>[1],{action:'case_save'}>,
      authorize:Parameters<typeof caseAction>[3], source:Parameters<typeof caseAction>[4]) {
      return caseAction(transaction.files,request,caseInputs.bind(null,transaction),authorize,source);
    },
    revisionState: revisionState.bind(null, transaction),
    archivedRevision: archivedRevision.bind(null, transaction),
    candidateForEvaluation: candidateForEvaluation.bind(null, transaction),
    changeAction: changeAction.bind(null, transaction),
    evidenceForWrite: evidenceForWrite.bind(null, transaction),
    proposeSuggestion:proposeSuggestion.bind(null,transaction),
    proposeExploration: proposeExploration.bind(null, transaction),
    proposeWorkspaceEdit: proposeWorkspaceEdit.bind(null, transaction),
    caseInputs: caseInputs.bind(null, transaction),
    taskAction: taskAction.bind(null, transaction),
    lessonRequirements: lessonRequirements.bind(null, transaction),
    lessonAction: lessonAction.bind(null, transaction),
    prepareLessons:prepareLessons.bind(null,transaction),
  };
}

export type WorkspaceService=ReturnType<typeof createWorkspaceService>;
