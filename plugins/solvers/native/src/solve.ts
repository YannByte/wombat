import type {Solver} from '@wombat/evaluation';

export const solve:Solver=(prompt,session)=>session.send(prompt);
