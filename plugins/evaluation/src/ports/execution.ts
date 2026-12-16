import type {SkillCaseResult} from '@wombat/protocol/contracts';
import type {SessionTurn} from '@wombat/runtime';
export type SkillProbeCase = { prompt: string; kind: 'positive' | 'negative' | 'explicit' };
export type SkillObservation = Omit<SkillCaseResult, 'outcome'>;
export type TaskExecution=Pick<SessionTurn,'status'|'actual'|'reason'|'usage'|'threadId'|'turnId'|'commands'|'traceComplete'>;
