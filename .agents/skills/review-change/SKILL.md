---
name: review-change
description: Use when a diff, a branch, the whole code or a task of a plan of this repository has to be reviewed, and nothing is to be changed. Use fix-bug or add-feature when the change itself is still to be made, and comment-audit alone when only comments are in question. A question of a mod author who uses the ZUL API is not its task.
---

# Review a change

Report only, in every phase: no edit, no build, no server.
After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.
Subagents: one reviewer with a fresh context. At most two at a time.

**Input:** a range (`BASE..HEAD`), a branch, the whole code, or a task of a plan.

1. **Scope.** The scope is written down first. What is outside it is named, not read.
   - A diff or a branch: invoke `ponytail-review`.
   - The whole code: invoke `ponytail-audit`.
   - A task of a plan: the reviewer prompt of `requesting-code-review`, over the review
     package of the task.
2. **Read-only.** No edit, no server, no build. A finding that needs a run says so.
3. **Triage.** Must fix, should fix, nice to have; numbered, so that the owner can choose.
   A review that a plan asked for goes into its fix loop. Any other goes to the owner with
   a recommendation.
4. **Nothing is applied here.** The workflow that holds the write lock applies, and it
   invokes `receiving-code-review` there: each finding is confirmed in the code before
   anything is changed. A final review gets one wave of fixes and one review of the wave.
5. **Comments.** Report only, as everything here: invoke `comment-audit`. On a diff by
   default; over the whole code only when the owner asks, in `game-update`, or in an explicit
   `refactor`. A review of the whole code that is none of those skips this phase, and so does
   the review of one task of a plan. Over the whole code, the owner sees the counts per file
   before anything is deleted.
6. **Handoff.** The report goes into `.superpowers/sdd/<plan>/` when a plan asked for the
   review, or where the owner asks. The review of one task of a plan ends here. A review that
   is a run of its own appends the run line. Nothing is committed.
