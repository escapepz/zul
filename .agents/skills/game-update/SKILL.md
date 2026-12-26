---
name: game-update
description: Use when Project Zomboid moved to a new version and this repository has to follow - the stubs, the citations of AGENTS.md, the comments that state a fact of the game, the gates on the new game. Use comment-audit alone for a sweep that is not about a version. A question of a mod author who uses the ZUL API is not its task.
---

# Follow a game update

After an invoked skill finishes, return to the next phase here.
Gates, stops and the run line: the section "Development workflows" of `AGENTS.md`.

**Input:** the new version and the path of its decompiled source, both given by the owner.

1. **The version.** The owner gives the version and the path of the decompiled source of that
   version. Neither is searched for (the lookup protocol of `AGENTS.md`).
2. **Umbrella.** The procedure of AGENTS.md section 9.1, then the places of `AGENTS.md` that
   name the version (that section lists them).
3. **The citations.** Run `npx -y @pzstudio/cli doctor`. Then every line of the source that
   `AGENTS.md` cites, and that the code relies on, is read again in the new source. The ones
   that moved are corrected, with the new version and date; so is the version of the vanilla
   source in the header of `AGENTS.md`.
4. **The comments that state a fact of the game.** This is when they go stale, so the one
   sweep of the whole code lives here. Invoke `comment-audit` over the whole code. The
   controller settles each `VERIFY-PLATFORM` in the new source: confirmed with the new
   version, or deleted. STOP: the owner sees the counts per file. Then this workflow applies
   what was confirmed, before the gates.
5. **`versionMin`.** In `project.json`: the owner decides. STOP. A mod whose `versionMin` is
   above the version of the game is not available.
6. **Gates.** Gate 1, Gate 2, Gate 3 on the new game, after the rebuild. STOP before the first
   server start of a session (AGENTS.md, "Gates and stops").
7. **Handoff.** A dated note of the version in the ledger of the plan, or in a local note
   under `.superpowers/`. Commit, append the run line, stop. The changes stay local.
