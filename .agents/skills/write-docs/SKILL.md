---
name: write-docs
description: Use when a document of this repository has to be written or corrected - a user guide, a design record, the test guide, or a note of an agent. Use review-change to have code checked, and comment-audit for comments in code. A question of a mod author who uses the ZUL API is not its task; the answer is in the user documents this skill maintains.
---

# Write a document

After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.

**Input:** which document, and what has to be true afterwards.

1. **Which document.**
   - For users: `README.md`, `docs/QUICKSTART.md`, `docs/EXAMPLES.md`,
     `docs/SANDBOX_TESTING.md`.
   - A design record: `docs/*_DESIGN.md`, and the other records of `docs/`.
   - The test guide `TESTS/TESTING.md`, and the README of a gate.
   - A note of an agent: `.superpowers/`, never committed.
   A document of another kind is asked for first.
2. **Read before writing.** Every sentence of behavior is read against the code, and against
   the source for the engine (the lookup protocol of `AGENTS.md`, with the version of the
   game). A count or a version gets its date, or names the place that holds the current one.
   Invoke `verification-before-completion` before claiming a sentence was checked.
3. **The document and the code disagree.** The code is what is true today. Say so and STOP
   when the owner may have meant the document. Never pick in silence.
4. **Handoff.** English, short sentences, every path named exists, nothing personal or
   machine-specific. Commit, unless the document is a note of `.superpowers/`. Append the run
   line, stop. The changes stay local.
