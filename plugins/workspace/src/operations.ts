import {createWorkspaceService} from './service.js';
import type {TaskSource} from './ports/task-source.js';
import type {Agent} from './domain/workspace-inventory.js';
import type {StaticWorkspaceAgent} from './ports/agent.js';
import type {ChangeEvidence} from './domain/change/index.js';
import type {LessonEvidence} from './domain/lesson/index.js';
import {caseAction} from './services/cases.js';
import type { WorkspaceStorage } from './domain/workspace-target.js';
import { operation, type ScopeProvider } from '@wombat/runtime';
import { CoreError, type TaskResult, type TaskList, type CaseResult, type ChangeResult, type LessonResult, type Command } from './contracts.js';

export const workspaceOperations = {
  propose: operation('direct','change.propose', 'Prepare a revision', 'propose', 'ChangeResult', 'read','asset'),
  change_review: operation('direct','change.review', 'Review the exact diff and evidence', 'change_review', 'ChangeResult', 'read'),
  change_recheck: operation('direct','change.recheck', 'Verify written files', 'change_recheck', 'ChangeResult', 'read'),
  change_reselect: operation('confirm','change.reselect', 'Select a prior revision for review', 'change_reselect', 'ChangeResult', 'asset'),
  change_apply: operation('confirm','change.apply', 'Apply a reviewed revision', 'change_apply', 'ChangeResult', 'write'),
  change_undo: operation('confirm','change.undo', 'Undo a write by receipt', 'change_undo', 'ChangeResult', 'write'),
  task_list: operation('direct','task.list','List recorded tasks','task_list','TaskList','read'),
  suite_create: operation('direct','suite.create','Save selected active cases','suite_create','CaseResult','asset'),
  lesson_list: operation('direct','lesson.list','List lesson revisions without enabling reuse','lesson_list','LessonResult','read'),
  task_resolve: operation('scoped','task.resolve','Record selected real task materials','task_resolve','TaskResult','read','asset'),
  task_read: operation('direct','task.read','Verify and read one recorded task','task_read','TaskResult','read'),
  case_save: operation('direct','case.save', 'Save a case and its inputs', 'case_save', 'CaseResult', 'asset'),
  case_get: operation('direct','case.get', 'Read a case', 'case_get', 'CaseResult', 'read'),
  case_list: operation('direct','case.list', 'List workspace cases', 'case_list', 'CaseResult', 'read'),
  case_update: operation('confirm','case.update', 'Edit a saved case', 'case_update', 'CaseResult', 'asset'),
  case_archive: operation('confirm','case.archive', 'Archive a case', 'case_archive', 'CaseResult', 'asset'),
  case_refresh: operation('confirm','case.refresh', 'Refresh input fingerprints', 'case_refresh', 'CaseResult', 'asset'),
  case_export: operation('direct','case.export', 'Export the saved case revision', 'case_export', 'CaseResult', 'export'),
  case_draft: operation('direct','case.draft', 'Draft a case from selected material', 'case_draft', 'CaseResult', 'read', 'model'),
  lesson_propose: operation('direct','lesson.propose', 'Draft a lesson from evidence', 'lesson_propose', 'LessonResult', 'read','asset'),
  lesson_confirm: operation('confirm','lesson.confirm', 'Confirm an exact lesson revision', 'lesson_confirm', 'LessonResult', 'asset'),
  lesson_query: operation('direct','lesson.query', 'Find applicable lessons', 'lesson_query', 'LessonResult', 'read'),
  lesson_review: operation('direct','lesson.review', 'Review a lesson', 'lesson_review', 'LessonResult', 'read'),
  lesson_suspend: operation('confirm','lesson.suspend', 'Suspend a lesson', 'lesson_suspend', 'LessonResult', 'asset'),
  lesson_holdout: operation('confirm','lesson.holdout', 'Check transfer on held-out evidence', 'lesson_holdout', 'LessonResult', 'read','asset'),
};
export function workspacePolicy(input:WorkspaceRequest){
  return workspaceOperations[input.action==='change_apply'&&input.preview?'change_review':input.action];
}

export type WorkspaceRequest = Extract<Command, {action: keyof typeof workspaceOperations}>;


export interface WorkspaceAgent {
  static: StaticWorkspaceAgent;
  source?(agent:Agent):TaskSource|undefined;
  history?(agent:Agent):TaskSource['history'];
}

export function workspaceOperationsFor(storage:WorkspaceStorage,scopeFor:ScopeProvider,
  signal:AbortSignal,fingerprint:string) {
  const service=createWorkspaceService(storage);
  const {taskAction,proposeWorkspaceEdit,caseInputs,lessonAction,changeAction}=service;
  return {
    service,
    async invoke(request: Exclude<WorkspaceRequest,{action:'case_draft'}>,{
      proof,lessons,repair,source,
    }:{proof?:ChangeEvidence;lessons?:LessonEvidence;repair?:Parameters<typeof changeAction>[1];source?:TaskSource}={}): Promise<TaskList|TaskResult|CaseResult|ChangeResult|LessonResult> {
      const authorize=scopeFor(workspacePolicy(request),fingerprint);
      switch (request.action) {
        case 'task_list': case 'task_read': case 'task_resolve': return taskAction(request,authorize,signal,
          source);
        case 'propose': return proposeWorkspaceEdit(request);
        case 'suite_create': case 'case_save': case 'case_get': case 'case_list': case 'case_update': case 'case_archive': case 'case_refresh': case 'case_export':
          return caseAction(storage.files, request,caseInputs,authorize);
        case 'lesson_list': case 'lesson_propose': case 'lesson_confirm': case 'lesson_query': case 'lesson_review': case 'lesson_suspend': case 'lesson_holdout':
          if (!lessons) throw new CoreError('INVALID_ARGUMENT','Missing lesson evidence.');
          return lessonAction(request,lessons,authorize);
        case 'change_review': case 'change_reselect': case 'change_apply': case 'change_undo': case 'change_recheck':
          return changeAction(request, repair, proof, authorize);
      }
    },
  };
}
