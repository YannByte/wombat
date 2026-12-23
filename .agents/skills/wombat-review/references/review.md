## Review a change

Identify the requested commit, PR, branch comparison or working tree. Use the requested base, or inspect tracking and the merge base. State which staged, unstaged and untracked changes are covered. For a repository review, name the modules examined.

Read the patch, callers and tests. Use [architecture](../../../../docs/development/architecture.en.md) and scoped instructions to find the responsible module and relevant decisions. Trace behavior through each affected entry and back to the observable result. Check the contract at each handoff.

- Compare authorization, versions, errors and recovery across callers. Test missing capabilities and cancellation where applicable.
- For trials and improvement, check isolation, selection, evidence and costs. Verify retries preserve identity and avoid duplicate charges. Distinguish unknown results from zero.
- For persistence, check interrupted writes, stale evidence, concurrent changes and cleanup. Trace apply and undo to their separate grants and revisions.
- For scripts, inspect actual callers in package commands and CI. Verify valid and invalid inputs, failure exits and platform assumptions.
- For instructions and Skills, apply [routing checks](../../../../docs/AGENTS.md#instructions-and-skills).

For each finding, establish the trigger, consequence and evidence. Look for counterexamples and distinguish existing defects from new regressions. When repairs are requested, review the resulting diff and recheck the affected behavior.
