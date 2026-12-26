---
name: add-feature
description: Use when a feature, a change of behavior or a change of the public table of ZUL has to be built in this repository. Use fix-bug when the behavior is decided and only broken, refactor when the behavior stays the same, and write-docs for a document only. A question of a mod author who uses the ZUL API is not its task.
---

# Add a feature

After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.
Subagents: at most two at a time, on files that do not overlap.

**Input:** the request of the owner.

1. **Scope.** What is asked, for whom, and on which sides it has to work (AGENTS.md section 0,
   rule 4).
   - The request already decides the behavior, the interface and the place of the code: the
     request is the requirement. Go to phase 2.
   - A decision is open: invoke `brainstorming`. Its gate stands. STOP: nothing is built
     before the owner approves the design, which goes to `.superpowers/specs/`.
2. **Plan.** Invoke `writing-plans`: a plan under `.superpowers/plans/`, in tasks that each
   name their files and their gate.
3. **Build.** Invoke `subagent-driven-development` when the plan has independent tasks, else
   `executing-plans`. While a batch of Gate 3 runs, nobody edits the files the harness loads:
   a temporary worktree (`using-git-worktrees`) delivers a patch. A subagent is the only
   writer of its files until it reports. A task that starts a server: STOP before the first
   of a session (AGENTS.md, "Gates and stops").
4. **Gates:** Gate 1, Gate 2, Gate 3 by its rule, after the rebuild and `--check`. Gate 3
   starts a server: STOP before the first of a session (AGENTS.md, "Gates and stops").
5. **Final review.** Invoke `requesting-code-review` on the whole range, then `comment-audit`
   over the same range. Each finding is confirmed in the code first (`receiving-code-review`).
   One wave of fixes applies both, and one review looks at the wave. What is left goes to the
   owner.
6. **The gates once more** after the wave, by the rule of each.
7. **Handoff.** A behavior changed: the summary names `write-docs` as the next workflow, for
   the documents (it is a run of its own). The summary: what was built, each ruling with what
   it costs if it is wrong, every server start, what is open in the game. Commit, append the
   run line, stop. The changes stay local.
