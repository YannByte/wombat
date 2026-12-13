import type {RoleAttempt} from '@wombat/protocol/contracts';
import {type BlindInput,type BlindJudgment} from '@wombat/evaluation';
import {InputPending,type StructuredCall,exact,note,type CallContext} from '@wombat/runtime';

export async function blindReview(advise:StructuredCall,context:CallContext,input:BlindInput,
  previous:readonly RoleAttempt[]) {
  const attempts=structuredClone([...previous]);
  const {dimensions,A,B}=input;
  const compare=()=>advise({...context,materials:undefined,retryScope:'role'}, attempts, 'comparator', input,
    'Return an array in dimensions order. Each item must contain only dimension, preference (A, B or tie), reason, quoteA and quoteB (exact single-line excerpts of A and B respectively). Strings up to 512 characters.',
    value => {
      if (!Array.isArray(value) || value.length !== dimensions.length) return;
      const rows: BlindJudgment[] = [];
      for (const [index, dimension] of dimensions.entries()) {
        const item: unknown = value[index];
        if (!exact(item, ['dimension','preference','reason','quoteA','quoteB']) || item.dimension !== dimension ||
            !note(item.reason) || !note(item.quoteA) || !A.includes(item.quoteA) || !note(item.quoteB) || !B.includes(item.quoteB) ||
            (item.preference !== 'A' && item.preference !== 'B' && item.preference !== 'tie')) return;
        rows.push({ dimension, preference: item.preference, reason: item.reason, quoteA: item.quoteA, quoteB: item.quoteB });
      }
      return rows;
    });
  try {
    const judgments=await compare();
    return {judgments,attempts:attempts.slice(previous.length)};
  } catch (error) {
    if (!(error instanceof InputPending)) throw error;
    return {pending:true as const,attempts:attempts.slice(previous.length)};
  }
}
