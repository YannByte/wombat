import {
  activationVersion, adviceSource, agent, continueToken, count, digest, enumOf, generation, list,
  note, optional, role, shape, text, usage,
} from '../../scripts/schema-fields.ts';

const roleAttempt = shape({ elapsedMs:optional(count),ownerAttemptId:optional(note),evidenceReads:optional(list(note,128)),agent:optional(agent),model:optional(note),...generation,source:optional(adviceSource),outputSha256:optional(digest),attemptId: text, usage:optional(usage),role,
  host:optional(shape({actor:enumOf('current','subagent'),inheritance:enumOf('fresh','inherited','unknown'),
    delegation:optional(enumOf('authorized')),contractSha256:digest,evidence:list(digest,64),gaps:list(text,32)})),
  inputSha256: digest, status: enumOf('accepted','rejected'), reason: optional(text) });

export const actions = [];

export const definitions = {
  RunState:shape({
    id:note,parent:optional(shape({kind:enumOf('suite','exploration'),id:note})),
    status:enumOf('running','paused','completed','failed'),reason:optional(note),
    version:activationVersion,createdAt:text,updatedAt:text,continueToken,
    budget:shape({timeoutMs:count,maxSessions:count,steps:optional(count)}),
    usage:shape({elapsedMs:count,sessions:count,reserved:count,steps:optional(count)}),
  }),
  AgentId:agent, RoleAttempt:roleAttempt,
};
export const results = [] as const;
