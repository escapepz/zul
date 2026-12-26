---
name: comment-audit
description: Use when the comments of a diff or of the whole code of this repository have to be audited and reported - which go, which are rewritten, which state a fact of the game that has to be confirmed. Report only; nothing is applied. Use review-change for code, and refactor to apply a sweep. A question of a mod author who uses the ZUL API is not its task.
---

# Audit the comments

Report only, in every phase: nothing is applied here.
After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.
Subagents: one, for a sweep of the whole code.

**Input:** a diff with the files it touches (the default), or the whole code.

1. **Scope.** A diff with its files by default. The whole code only when the owner asks, in
   `game-update`, or in an explicit `refactor`: every file of code, `TESTS/` included. Never
   `zul/` (the frozen copy), never `examples/` (its comments are the point), never a document.
2. **The sweep.** The whole code: invoke `no-comments-unify` in its subagent mode, one
   subagent, one line a comment unit. Its brief says "Report only", and the steps of that
   skill that fix and encode do not run. A diff: the scan and the classification of
   `no-comments-unify`, run here as a reading, on paper only.
3. **The standard: a local proof.** No source of the game is needed. The verdict is `DELETE`
   when the comment contradicts the code next to it, narrates, cites a ruling of a private
   ledger, names a symbol that is gone, or cites bare line numbers.
4. **The standard: a fact of the game.**
   - The comment stays only with `Class.method`, the version of the game and the constraint
     that forces the code. Else the verdict is `REWRITE`.
   - It hid a surprise of our own code: `REWRITE`, with the symbol (rename, extract, type).
     That is the `FLAG` of `no-comments-unify`.
   - It states a fact of the game and the reader has no source: `VERIFY-PLATFORM`. Only the
     controller, who has the source, confirms or deletes it. A subagent without the source
     marks it. "When unsure, delete" does not reach a subagent for these.
5. **What must not be lost.** A fact whose only record is a comment is `MOVE`, with the
   place: the README of the harness, `TESTS/TESTING.md`, a design document, the name of a
   symbol. A check, a test or a log line named only by its comment goes only together with
   the line that names it. A suppression goes only together with the flag it needs. A symbol
   that tests or the configuration share is removed: the headers that name it are checked too.
6. **The second reading.** The controller checks every finding against the standard, and the
   claims on the game in the source, before anything is applied. A `KEEP` of that skill
   stands only with its keep clause and its proof. A rejection goes back once.
7. **Handoff.** The report: the counts per file, the findings, and what is a matter of taste
   or of policy for the owner. The scope is the whole code: STOP, the owner sees the counts
   per file before anything is deleted. The scope is a diff: the counts go into the summary of
   the workflow, and it applies what was confirmed. The applying is never here: the workflow
   that holds the write lock applies. A run of its own appends the run line.
