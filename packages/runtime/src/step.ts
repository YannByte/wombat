// One monotonic window per request, shared by all parallel branches.
// Leave room to archive the result and release ownership before yielding.
const cleanupMs=250;
export type StepWindow=ReturnType<typeof stepWindow>;
export function stepWindow(budgetMs:number,now=()=>performance.now()) {
  const end=now()+budgetMs;
  let dispatched=false;
  let reason:'STEP_BUDGET'|'STEP_BUDGET_TOO_SMALL'|undefined;
  return {
    admit(timeoutMs:number) {
      if (reason) return reason;
      const required=timeoutMs+cleanupMs;
      if (end-now()<required) {
        reason=dispatched && required<=budgetMs?'STEP_BUDGET':'STEP_BUDGET_TOO_SMALL';
        return reason;
      }
      dispatched=true;
    },
    reason:()=>reason,
  };
}
