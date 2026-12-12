import type { Host } from '../infra/workspace-inventory.js';
import type { SkillEvaluationHost, StaticWorkspaceHost, TaskEvaluationHost } from './ports.js';
import { claudeTaskEvaluation } from './claude-code/task-trial.js';
import { codexTaskEvaluation } from './codex/task-trial.js';
import { codexSkillEvaluation } from './codex/skill-probe.js';
import { declaresDsh, dshBundle } from './dsh/static.js';
import { nativeImports } from './claude-code/static.js';
import { staticProfiles } from './static-profiles.js';
import { configuration, instructionSubjects, observedTask, skills } from './static-workspace.js';

export const staticWorkspaceHost: StaticWorkspaceHost = {
  directories: host => staticProfiles[host].skillDirectories,
  declaresDsh,
  checkDshBundle: dshBundle,
  supportsRules({ host, hostVersion }) {
    const range = staticProfiles[host].supportedVersion;
    return !range || !hostVersion || range.test(hostVersion);
  },
  configuration,
  instructions: instructionSubjects,
  imports: (files, scope, roots) => scope.host === 'claude-code'
    ? nativeImports(files, scope, roots)
    : { subjects: [], sources: [...roots] },
  skills,
  observe: observedTask,
};

export const skillEvaluationHosts: Partial<Record<Host, SkillEvaluationHost>> = { codex: codexSkillEvaluation };

export const taskEvaluationHosts: Partial<Record<Host, TaskEvaluationHost>> = { codex: codexTaskEvaluation, 'claude-code': claudeTaskEvaluation };
