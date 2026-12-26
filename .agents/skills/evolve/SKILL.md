---
name: evolve
description: Use when the workflow skills of this repository and their routing table have to be checked against how they really ran - rework, questions to the owner, handoff breaks, gates skipped - and improved. Use the other workflow skills to run the work itself. A question of a mod author who uses the ZUL API is not its task.
---

# Evolve the workflows

After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.

**Input:** every copy of `.agents/runs.jsonl`.

1. **When.** The owner asks; or every 5 to 10 runs counted in `.agents/runs.jsonl`; at once
   when a failure repeats twice or a hard invariant was nearly breached.
2. **Read.** Every copy of `.agents/runs.jsonl` that the owner names: a temporary worktree is
   not searched for. A flagged run leads to its ledger, `git log`, the memory of the project
   when the session has one, and the `result.json` and the console of the harness.
3. **Score four signals.**
   - Rework: more than one fix round, a withdrawn ruling, a test that fails by chance and
     was found late.
   - Questions to the owner that a ledger or the memory already answered.
   - Handoff and ownership breaks: an item dropped from a brief, a write by the controller
     while a subagent is the declared only writer.
   - A gate skipped without a reason, or Gate 3 skipped where `AGENTS.md` requires it.
4. **Propose.** A signal needs two runs or two lines of a ledger that cite it. Never a change
   for what happened once. One minimal change a proposal, with the hypothesis it rests on.
   The hard invariants of `AGENTS.md` are read-only here. A skill stays under 80 lines: a
   rule added tightens another.
5. **STOP.** The owner approves each proposal.
6. **Apply what was approved.** One commit a proposal, the evidence in the body. Name the
   signal each change is to move, and report at the next audit whether it moved over the 3
   to 5 runs after. Append the run line. The changes stay local.
