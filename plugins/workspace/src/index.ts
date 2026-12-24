export {normalizeTree,treeEdit} from './services/component-tree.js';
export type {Repair} from './services/repairs.js';
export {workspacePlugin,workspaceFactsPlugin,workspaceAgentsPlugin} from './plugin.js';
export {workspaceOperations,type WorkspaceRequest,type WorkspaceAgent} from './operations.js';
export { resolveHarness, affectedAssets, checkDependencies, treeFingerprint, type Tree } from './harness.js';
export {diff as changeDiff, type ChangeEvidence} from './domain/change/index.js';
export { type FactState, type Files, type Agent, type Scope, type Source, type NativeFact, ancestors, collectFiles, nativeFact, evidence, lineAt, object, scopedPath, documentPath } from './domain/workspace-inventory.js';
export { type CandidateSnapshot, type SnapshotInput, collectInputs, inputIdentities, safeCandidate, outsideProject, safeFile, validateCriterion } from './services/snapshot.js';
export { type CaseSource, readSuiteDefinition, matchingCases, validateDraft } from './services/cases.js';

export { delta as revisionDelta } from './domain/lesson/attribution.js';
export { type LessonEvidence, attribute } from './domain/lesson/index.js';
export {snapshotPath} from './domain/material-path.js';
export type {Component,ComponentFile} from './domain/components.js';
export { skillTarget, type Layout } from './domain/workspace-target.js';
export type { ImportFact, ImportResolver, TaskObservation, InstructionDiscovery, SkillDiscoveryResult, AgentTask, Hook, AgentConfiguration, SkillRoot, StaticAgentAdapter, WorkspaceAgentProvider, StaticWorkspaceAgent } from './ports/agent.js';
export { scanDocument, type Reference } from './domain/markdown.js';
export type {HarnessSource} from './services/implementation-sources.js';
export type {WorkspaceFacts} from './services/observations.js';
export {commandFact,equivalentName,type CommandFact} from './domain/command.js';
export { staticHarness } from './services/static-harness.js';

export type { WorkspaceService, WorkspaceFactReader } from './service.js';
export type {TaskSource,Observation,ExecutionRecord,HistorySource} from './ports/task-source.js';
export type {LessonResolver} from './domain/lesson/index.js';

export {definition,readMaterial} from './services/definition.js';
export {lookup,remember} from './services/receipt.js';
export type {AgentCapabilities} from './ports/agent-capabilities.js';
