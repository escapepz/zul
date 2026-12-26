---
name: fix-bug
description: Use when a bug, a regression or a failing test of this repository has to be fixed. Use add-feature when the behavior has to change or a design decision is open, review-change when only a report is wanted, and refactor when the behavior stays the same. A question of a mod author who uses the ZUL API is not its task.
---

# Fix a bug

After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.

**Input:** a symptom, a failing test, or a finding of a review that names the defect.

1. **Reproduce and scope.** Reproduce with the narrowest gate: one spec, one unit test, one
   scenario. A scenario starts a server: STOP before the first of a session
   (AGENTS.md, "Gates and stops"). Invoke `systematic-debugging`, or `investigate-first` when
   the cause is not in sight. The cause is written down before the first edit.
   - One module and a clear cause: go on.
   - Several modules, the public table of `ZUL`, or a decision on behavior: STOP and report.
     The request takes the `add-feature` workflow.
2. **Fix.** Invoke `surgical-patch` with `test-driven-development`: a test that fails before
   the fix and passes after. Before any call into the game: the lookup protocol of `AGENTS.md`.
   The change stays at the narrowest layer that owns the defect. Nothing is cleaned up on the
   way: that is the `refactor` workflow.
3. **Review.** Invoke `ponytail-review` on the diff and the code it connects to. Then invoke
   `comment-audit` over the diff and the files it touches. Each finding is confirmed in the
   code before anything is changed (`receiving-code-review`). What is confirmed is fixed in
   one round, and one scoped look reads that round. Anything wider than the diff goes to the
   owner in the summary.
4. **Gates,** in order: Gate 1, Gate 2, Gate 3 by its rule. A gate that fails sends the run
   back to phase 2, with the failure as the new symptom. A failure of the setup or of the
   machine is not a symptom: stop and report it.
5. **Handoff.** The summary: the cause, the files, each finding and what became of it, each
   gate passed or skipped with its reason, what is still open in the game. Commit, append the
   run line, stop. The changes stay local.
