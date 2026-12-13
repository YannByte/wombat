import type {Strategy} from '@wombat/improvement';

export const sequential:Strategy={
  batch({available}) { return available.slice(0,1); },
  next(state) {
    if (state.remainingRounds>0 && state.sessions>=state.repairCost && !state.eligible && state.repairable)
      return {kind:'repair',reason:'Retry the failed criterion using the rejected revision as evidence.'};
    return {kind:'stop',reason:'No further repair fits this batch.'};
  },
};
