import type {Strategy} from '@wombat/improvement';
import {sequential} from './sequential.js';

export const parallelCompose:Strategy={
  batch({available}) { return available; },
  next(state) {
    if (state.remainingRounds>0 && state.sessions>=state.composeCost &&
        state.completed===2 && state.verified.length===2) {
      return {kind:'compose',parents:[state.verified[0],state.verified[1]],
        reason:'Compare a combination of independently verified proposals.'};
    }
    return sequential.next(state);
  },
};
