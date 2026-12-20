---
name: refactor
description: Use when findings of a review-change ask for another structure with the same behavior in this repository, or for a removal of comments in files nobody touches. Use add-feature when the behavior changes, and fix-bug for one defect. A question of a mod author who uses the ZUL API is not its task.
---

# Refactor

After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.
Subagents: at most two at a time, on files that do not overlap.

**Input:** the numbered findings of a `review-change`, picked by the owner.

1. **Scope.** The findings the owner picked from a `review-change`, each with its number.
   Two kinds: structural findings, and comments of files nobody touches. Nothing else moves.
   `zul/` is never in the scope: it is the frozen copy.
2. **Before.** Gate 1 green. Its count is written down.
3. **Apply the structure** (the structural findings). Invoke `safe-refactor`: every structural
   edit is bracketed by the gates. One finding or one group a commit. Then invoke
   `comment-audit` over the diff and apply what it confirmed.
4. **Apply the comments** (the second kind; then phase 3 did not run). Apply what the owner
   picked from the report of `review-change`. With no report yet, invoke `comment-audit` over
   the whole code first, by the standard of that skill, and STOP: the owner sees the counts
   per file. The gates of this workflow cover every step.
5. **After.** The same count in Gate 1, unless a test was removed on purpose. Gate 2, Gate 3
   by its rule, the check of the frozen copy.
6. **Review and handoff.** Structural findings: invoke `ponytail-review` on the diff. A finding
   of behavior is a defect: it takes the `fix-bug` workflow, not a silent repair. The summary:
   each finding and what became of it, the counts before and after, each gate. Commit what is
   left, append the run line, stop. The changes stay local.
