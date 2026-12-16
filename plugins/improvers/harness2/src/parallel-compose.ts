import type {Strategy} from './method.js';

export const parallelCompose:Strategy={
  batch({available,width}) {
    return Array.from({length:width},()=>available).flat();
  },
  next({stage,verified,width,remainingSteps,sessions,composeCost}) {
    if (stage==='probe' && remainingSteps && verified.length===width*2 && sessions>=width*composeCost)
      return {kind:'compose',pool:verified,reason:'Give every composer the same completed probe pool.'};
    return {kind:'stop',reason:'Parallel exploration finished or the pool is incomplete.'};
  },
};
