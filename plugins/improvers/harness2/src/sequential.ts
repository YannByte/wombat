import type {Strategy} from './method.js';

// A probe and its composition occupy separate rounds. Never promote a
// revision here. The next starting point can differ from the final selection.
export const sequential:Strategy={
  batch({available}) { return available; },
  next(state) {
    const {stage,directions,verified,sessions,remainingSteps,branchCost,composeCost}=state;
    if (directions.length===1) return {kind:'stop',reason:'Single proposal control finished.'};
    if (stage==='probe' && verified.length===2 && remainingSteps && sessions>=composeCost)
      return {kind:'compose',pool:verified,reason:'Combine evidence from both proposal directions.'};
    if (stage==='compose' && verified.length===1 && remainingSteps>=1 && sessions>=2*branchCost+composeCost)
      return {kind:'probe',origin:verified[0],reason:'Build on the last tested composition and the entire history.'};
    return {kind:'stop',reason:'No complete next step fits the evidence and budget.'};
  },
};
