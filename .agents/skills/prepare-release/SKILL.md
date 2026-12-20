---
name: prepare-release
description: Use when the Workshop item of this repository has to be prepared for a release - the version, the gates, the pack for the owner. The upload and the pull request stay with the owner. Use write-docs for a document only, and fix-bug for a failure found on the way. A question of a mod author who uses the ZUL API is not its task.
---

# Prepare a release

After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.

**Input:** the version number, given by the owner.

1. **Before anything.** Branch `v2-dev`, the tree clean, `git diff --stat v1 -- zul` prints
   nothing. One of the three fails: STOP and report.
2. **Version.** The number is never chosen here: not given, STOP. It goes into `project.json`
   (`mods.<id>.modversion`), `workshop/changelog.txt` and `workshop/description.txt`. When
   the mods of the item do not move together, the owner says which ones.
3. **Gates.** Gate 1 in the four modes, Gate 2, the rebuild (a build can write a `mod.info`,
   so the check of the frozen copy follows it), `--check`, Gate 3 with every scenario. STOP
   before the first server start of a session (AGENTS.md, "Gates and stops"). The version of
   the game is taken from `result.json`. Every server start goes to the ledger of the plan, or
   to a local note under `.superpowers/` when no plan asked for the release.
4. **In the game: STOP.** The owner runs `docs/SANDBOX_TESTING.md` in single-player, as the
   host of a co-op game, and as a client. The agent turns the report into a list. A failure
   takes the `fix-bug` workflow.
5. **Handoff.** One pack for the owner: what changed since the last release, the results of
   the gates, the version of the game, what is open. Commit, append the run line, stop. The
   upload and the pull request are the owner's.
