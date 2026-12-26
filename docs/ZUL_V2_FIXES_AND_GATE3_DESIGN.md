# ZUL v2: close the gaps of the manual test, then Gate 3 (headless dedicated server) — design

> **STATUS: APPROVED by the owner on 2026-12-13. A local note under `.superpowers/specs/` until 2026-12-26, when the owner decided to keep the record in the repository: the copy under `docs/` is the one to read.**
> Before the approval: the builder check (three questions, seven corrections, all worked in
> below); the answers of the owner to the three questions (start of section 12) and to the two
> questions after the spike; the spike itself, run with the permission of the owner (section 13).
> Size: a project in two stages. Written 2026-12-13 on `v2-dev` at `0fd7c53`.
> Evidence: vanilla source at `e309540` on `main` (the game reports 42.22.2). `AGENTS.md` line
> numbers are for 42.21.0; the Umbrella stubs are 42.22.0. Tags as in `AGENTS.md` ([src], [obs],
> [inf]).
> Line numbers that the record gives for a file of the repository or of the game are those of
> the day its passage was written; they are not moved when a file changes. A passage is found by
> its words.
>
> **Corrected on 2026-12-13, in the review of Task 2 of the first plan (the text below keeps the
> approved wording).** This document says twice that an MP client has the sandbox of the session
> before `OnGameBoot` (section 3, section 5.1). That is wrong [src]. On a connecting client
> `OnGameBoot` fires from `Core.ResetLua` (`ConnectToServerState.java:126`, then `Core.java:3576`),
> and the sandbox arrives with the next packet (`ConnectToServerState.java:435`, then `:131-135`).
> Only a server has it before `OnGameBoot` (`GameServer.java:1531` and `:1535`, then `:1539`).
> Consequence: wherever this document writes `isServer() or isClient()`, or "on a server and on a
> client", for the read at `OnGameBoot` (sections 3, 5.1, 6.1, 8 and the decision of 5.1), read
> "on a server only". On a client and in single-player the first read is `OnInitGlobalModData`. The
> forced refresh at `OnGameStart` and `OnServerStarted` does not change. The risk table (section
> 10) had this case: the forced refresh stays.
>
> **Corrected on 2026-12-14, in the final review of the first plan (the text below keeps the
> approved wording).** Two sentences of section 6.3 are wrong.
> - A file in a subfolder of `lua/shared/` **is** run by the engine at load, `zul_test/check.lua`
>   included. A later `require("zul_test/check")` returns the table of that run: the engine records
>   a run by its normalized absolute path and answers a `require` for the same path from that
>   record [src] (`LuaManager.java:1201-1210`, `:1346-1350`, `:1396-1400`, `:4966-4983`;
>   `ZomboidFileSystem.java:327-345`, `:376-379`). Read in the source, not seen at run time.
> - Section 6.3 assumes one finish event per side. A co-op host is a server and a client, so both
>   fire there: `OnServerStarted` first (`GameServer.java:1576`), `OnGameStart` later
>   (`IngameState.java:769`). The suite ends at `OnGameStart` on a host: the handler of
>   `OnServerStarted` runs its bucket and finishes only when `isClient()` is false. A dedicated
>   server, an MP client and single-player each keep one finish event. What a host's Lua holds
>   after the `Core.ResetLua` of its client half is not verified: an in-game check.
> - For the judge of stage 2 (7.8): exactly one `SUMMARY` line and one `VERDICT` line on a
>   dedicated server; more is a FAIL. The id of a thrown scenario is two tokens
>   (`FAIL scenario OnGameStart#1 ...`). `hook=off` means "not loaded" and "Disabled": read it with
>   `loaded=`. The init and refresh lines are in `<session>_ZUL.txt`, not on the console.

>
> **Corrected on 2026-12-14, after the final review of the first plan and in the review of Task 2
> of the second plan (the text below keeps the earlier wording).**
> - The second bullet of the block above gives a wrong reason. A co-op host is **two processes**:
>   `CoopMaster.launchServer` starts the server as a child process (`CoopMaster.java:74-123`, a
>   `ProcessBuilder` on `zombie.network.GameServer`), and the game of the host connects to it as a
>   client (`ConnectionManager.java:245-248`). `GameServer.server` becomes true only in
>   `GameServer.main` (`:422`) or by the property `server=true` (`GameWindow.java:574-576`). No Lua
>   state is both a server and a client. Each process ends its own suite once: the server process
>   at `OnServerStarted` (`isClient()` is false there), the game process of the host at
>   `OnGameStart` (no `OnServerStarted` fires in it). The code has done this since `f0bb7a5`; only
>   the sentences were wrong (R20 of the first plan). What the game process of a host prints as its
>   verdict is not verified: an in-game check.
> - Section 7.11 describes a runner shape the code does not have. The plan of stage 2 (Task 2,
>   decision 3 of its brief) and the code use `createServerRunner(cfg).start(scenario)`, which
>   returns a `Run`: `pid`, `text()`, `setupError()`, `verdict()`, `send(line)`, `exit`,
>   `kill(reason)`. `prepare` is `provision()` of `lib/provision.mjs`, called by the flow; `collect`
>   is the flow's own step, which reads the two paths under the cache dir; `stop` is `send("quit")`,
>   then `exit`, then `kill`. A later client runner must return the same members of `Run` and write
>   the same two paths under its own cache dir, or the collect step of the flow changes.
> - Section 7.5, "a server that does not start": the last lines of the console are printed for all
>   four signals, with the scenario and the artifact folder (P2-R19 of the second plan). A server
>   that ends by itself after its verdict and before `quit` is a failed scenario (P2-R20).

>
> **Noted on 2026-12-20, in the review of Task 3 of the second plan (the text below keeps the
> approved wording).**
> - Section 7.8 speaks of eight `AdvancedAnimator` ERROR lines in the console of a clean start. The
>   two real consoles hold twelve (four per active mod); the eight are those of the spike, which
>   had two mods. The README of the harness says twelve.
> - Section 7.9 has `disabled` prove that `ZUL.log` reaches the console. No row of the plan expects
>   it, and the review found no such call on the console: the row pins what the console holds (the
>   probes of the test mod) and that the prints file does not exist.
> - The row `error-framework` of the plan is corrected by the code of the framework (P2-R25 of the
>   second plan): with `IncludeMods=OtherMod` the loggers of the test mods sit at the default level,
>   so their files exist and hold their INFO lines.
>
> **Changed on 2026-12-26, by the decision of the owner (the text below keeps the approved
> wording).** The four test mods, `zul_test`, `zul_test_dep`, `zul_test_guardrails` and
> `zul_test_performance`, say `require=zul2_dev` in `mod.info`, no longer `require=zul2`. All
> four are built into the development output of the build only, where the framework has the id
> `zul2_dev`, and the engine reads every id of `require` as a hard need
> [src] (`ZomboidFileSystem.loadModAndRequired`, 42.23.0): with the old line, that output alone
> could not load them. Gate 3 loads the framework from the main item, under `zul2`, and rewrites
> that line in its copy of `zul_test` and `zul_test_dep` (`TESTS/gate3/README.md`). Where this
> record says `require=zul2` for the two test mods, read the new line.

## 1. Intent and why

The owner ran the 55-item manual test list on `v2-dev` and wrote a report. Two things follow, in
this order:

1. **Fix what the report found in zul v2 before anything else is tested.** The main defect: in Print
   Hook Mode "Disabled" the file `ZUL_Prints.txt` is still created and receives four lines of world
   initialization; at Global Log Level WARN the same four lines pass the level gate. There are also
   a misleading TRACE line, a test mod that prints scenarios but asserts nothing, an accidental
   rewrite of the frozen `zul/` copy, and stale documentation.
2. **Then test the server side automatically.** A headless dedicated server, running alone, in
   Steam mode (`Dev_Steam`), with the mod from the Workshop item that pzstudio builds. One command,
   an automatic verdict. The pass criterion is fixed by the owner: **`zul_test` passes on the
   server = pass.** A client that joins is secondary. The harness is a Node.js program, structured
   so that a client runner can be added later.

Why a headless run is enough for the server side (the owner's reasoning): single-player runs
client and server in one process, so SP, Gate 2 and the manual SP test cover the client side. The
dedicated server is the side nobody has seen yet.

## 2. Rules the owner set (all still in force)

- Work only on `v2-dev`. Never commit to `main` or `v1`. Never push, merge or fast-forward any
  branch. `main` receives `v2-dev` only through a pull request that the owner creates on origin.
- `zul/` on `v2-dev` is a frozen copy of `v1:zul` (modversion 1.2.2). Never edit, format or rename a
  file under it.
- No junctions. The owner tests through the pzstudio CLI, which builds straight into the Workshop
  item. The server runs as `Dev_Steam`: `-Dzomboid.steam=1`, never `-nosteam`.
- **The Steam client running is a precondition** of every server run (owner, 2026-12-13). There is
  no non-Steam variant of the harness.
- An agent may run the spike and the harness in the round of 2026-12-13. **Every later harness run
  needs the approval of the owner** (owner, 2026-12-13).
- Agents do not run build, lint or watch commands unless the owner asks. For an agent the pzstudio
  CLI is `list`, `doctor` and `help` only.
- Repository content is English only. Nothing personal or machine-specific is committed: no local
  absolute paths, no account names other than `escapepz`. Agent notes stay in `.superpowers/`.
- Read scope: the project root and the paths the owner granted. An agent never searches for other
  folders.
- No history rewriting. Fixes are follow-up commits.
- Never remove a junction with `rm -rf`. Never run the `setup:nonsteam*` scripts.

## 3. Current state (verified 2026-12-13)

### 3.1 What the manual test proved

44 of 55 items are ticked. I confirmed 27 of them against the owner's game logs. No session has an
error from `zul2` or `zul_test`; every ERROR line is vanilla noise. Not proven: F2 (another printing
mod), F6 (PerMod without `-debug`), G1 (Disabled), H2 to H4 in isolation, C5, the dependent-mod half
of C7/D7, the client items I1 and I2, and the optional J items.

One ticked item is wrong on my side: G4. Section 12, Q1.

### 3.2 Problems

**P1. The hook captures prints during world initialization in SP, in every mode.** In session G the
save has Print Hook Mode 1, and `ZUL_Prints.txt` still received four lines: "Initializing
Randomized World Tabletop Clutter Tables", "scriptmanager = …", "name = …", "Found radio channel
…". In the same session, at Global WARN, the same four lines passed the level gate into the file.

Cause [src]. In SP the engine fires `OnInitWorld` at `IsoWorld.java:1918` and loads the sandbox of
the save **after** it (`:1920–1923`, `if (!GameClient.client) SandboxOptions.instance.load()`,
which ends in `toLua()`). ZUL reads `SandboxVars` at `OnGameBoot` and at `OnInitWorld`
(`zul_init.lua:35–44`), so both reads happen before `:1920`. They cache whatever the main menu left
in the global table and set `loaded = true`. The hook is active from then on with those values. The
four lines are printed between `:1923` and `GlobalModData.instance.init()` at `:2035` ("Found radio
channel" comes from `ZomboidRadio.Init()` at `:2033`). ZUL reads the right values only at
`OnInitGlobalModData`, about ten seconds later.

The same early reads are **right** on the other two sides, because there the engine has the sandbox
of the session before `OnGameBoot`: on a dedicated server at `GameServer.java:1535` (before
`OnGameBoot` at `:1539`), on an MP client in the connection state
(`ConnectToServerState.java:131–135`, called at `:435`). Any fix has to keep them there.

**P2. A misleading TRACE line, three times per SP load.** `ZUL.txt` shows
`[TRACE] ZUL sandbox settings refreshed (Server Sync)` at every forced refresh (`zul_init.lua:29`),
at any Global Log Level, and in SP where no server exists. The line is visible because the
framework logger is pinned to TRACE (`zul_init.lua:10–11`). Refreshes run at `OnInitGlobalModData`,
`OnInitWorld` and `OnGameStart`.

**P3. `zul_test` asserts nothing.** It has four scenario files that print lines for a human to
compare. There is no assertion, no summary and no verdict, so it cannot be the pass criterion of a
headless run. The owner's remark: it lacks the `require("zul")` tests that the v1 test mod had.

**P4. An accidental rewrite by `pzstudio modinfo`.** The worktree holds uncommitted changes, made
by the owner on 2026-12-13. The owner keeps working in the worktree, so this is the state at the
last check, after the builder check:

- `zul/42/mod.info` and `zul/common/mod.info` are rewritten: `incompatible=zul2` was added, the keys
  are reordered, there is no final newline. `git diff --stat v1 -- zul` lists both files, so `zul/`
  no longer equals `v1:zul`.
- `project.json` differs from the committed version: the `$schema` URL points at the `42.22.0-dev`
  branch of pzstudio; `excludes` is `[]`; the three test mods carry `"build": {"devOnly": true}`
  and `"require": ["zul2"]`; `mods.zul2` has a name, a description, `"incompatible": ["zul"]` and
  `versionMin` 42.22.0 (was 42.13.1). In the morning `mods.zul` also had `"incompatible":
  ["zul2"]`; the owner has removed that key since.
- `zul2/42/mod.info` and `zul2/common/mod.info` are regenerated: `incompatible=zul` without the
  backslash, `versionMin=42.22.0`, and `loadModAfter=\zul` is gone. `zul_test/42/mod.info` has
  `require=zul2`.
- `zul2/common/poster.png` and `zul2/common/icon.png` are new and untracked.

Facts that decide what to do with them [src]:

- The parser strips `\` from the values of `require=`, `incompatible=`, `loadModAfter=` and
  `loadModBefore=` (`ChooseGameInfo.java:231–238`). The generated form is equivalent.
- `incompatible=` is checked by the Lua mod selector only. `addIncompatibles` registers both
  directions (`ModSelectorModel.lua:90–100`), and a mod is blocked when any of them is active
  (`:125–131`, `:404`). So `zul2` declaring `incompatible=zul` blocks both toggle directions. The
  v1 copy needs no change. The Java loaders ignore the key, which is why a server ini can list both.
- `pzstudio modinfo generate` skips files that exist; `--force` overwrites them; `generate <modId>`
  touches one mod (`pzstudio help modinfo`, v0.42210.2). `pzstudio build` does not write into the
  source tree (`pzstudio help build`).
- `pzstudio list` shows the three test mods as "dev builds only", so `excludes: []` does not put
  them into the Workshop build.
- **Not verified:** where the generator takes `incompatible=zul2` for `zul` from, now that
  `project.json` no longer names it. The likely source is `mods.zul2.incompatible` (a symmetric
  key). The generator's source was not read.

**P5. Documentation is stale.**

- `README.md:143` says "Since v1.3.0", a version that was never shipped.
- `README.md:145` says prints before settings load "still go to the unified file". The code, the
  checklist item E2 and `workshop/changelog.txt` say the opposite: they go to the console.
- `README.md:336–356` ("Multiplayer Synchronization") describes `OnGameBoot` as the first read on
  every side and names the refresh line "(Server Sync)".
- `docs/SANDBOX_TESTING.md:142–143` expects the "(Server Sync)" line.
- `docs/ZUL_V2_DESIGN.md:22` says `versionMin=42.13.1`; `:184` says the test mods are
  "re-exclude[d] from the Workshop build".
- `docs/PRINT_HOOK_DESIGN.md:165` says the probe refreshes on the same five events as
  `initializeZUL`.
- `workshop/changelog.txt` has a block for `v1.3.0` with a link to a release that does not exist.

**P6. Items nobody could test** are listed in section 8.3.

## 4. Goals, non-goals, anti-goals

**Goals**

- G1 In Disabled mode no print-sink file is created during a session, from boot to quit, on every
  side.
- G2 Mode and level gate of the print hook follow the sandbox of the session from the first moment
  the engine has it, on every side. In SP that moment is after `OnInitWorld`; on a server and on a
  client it is before `OnGameBoot`.
- G3 `zul_test` ends with a verdict line that a machine can read. The verdict is PASS only when
  every check passed and enough checks ran.
- G4 One command starts a headless dedicated server per scenario, collects the evidence, prints a
  table and exits with 0, 1 or 2.
- G5 The harness tests what ships: zul2 from the built Workshop item, staged the way Steam mode
  reads it.
- G6 A client runner can be added later without touching scenarios, assertions or the report.
- G7 Nothing personal is committed, and the harness never writes outside its own folders.

**Non-goals**

- N1 A client that joins by itself.
- N2 `zul_test_guardrails` and `zul_test_performance`. Their port is planned for after the publish.
- N3 Any change to v1 or to a file under `zul/`.
- N4 World simulation, save compatibility, zombie migration.
- N5 The co-op host. Gate 3 does not test it; by source reading it takes the server path in its
  server process and the client path in its window.

**Anti-goals** (a failure even if every step succeeds)

- A1 The harness says PASS when the suite did not run: no verdict line, a stale build, a server that
  never started.
- A2 The harness writes into the player's real Zomboid folder or into the real Workshop item.
- A3 A junction anywhere in the chain.
- A4 A change to v1 behavior or to a file under `zul/`.
- A5 A new npm dependency.

## 5. Approaches

### 5.1 P1, the boot window — chosen: A, refined

| Side | Does the engine have the sandbox of the session at `OnGameBoot`? [src] |
|---|---|
| Dedicated server | Yes. `toLua()` at `GameServer.java:1535` runs before `OnGameBoot` at `:1539`. |
| MP client | Yes. The server sends it in the connection state: `ConnectToServerState.java:131–135`, called at `:435`, before the world loads. Read in the source, not seen at run time. |
| SP | No. The save's sandbox is loaded at `IsoWorld.java:1920–1923`, after `OnInitWorld`. `OnGameBoot` sees what the main menu left in the table. |

- **A, refined (the writer's pick). Keep the early read where it is right, drop it where it is
  wrong.** The handler at `OnGameBoot` loads the settings only when `isServer() or isClient()`. The
  registration at `OnInitWorld` goes. `OnInitGlobalModData`, `OnGameStart` and `OnServerStarted`
  stay as they are. The hook file does not change: `getMode()` returns `"off"` while
  `ZUL.sandboxOptions.printHookMode` is `nil` (`zul_print_hook.lua:144–148`), so prints pass
  through until the first successful read. One notion of "loaded" for the log API and for the hook.
  No side loses anything against today.
- **A, plain. Never read before `OnInitGlobalModData`.** One line shorter, and it fixes SP. Rejected
  after the builder check: on a server and on a client the prints of world initialization would go
  to the console, and DEBUG and TRACE lines of dependent mods would be dropped at INFO in that
  window. Today those sides read the right values at `OnGameBoot`.
- **B. Keep the five events for the log API, hold the hook back.** Add a second flag that the hook
  reads. Rejected: two notions of "loaded", and the log API would still gate levels with values
  from the main menu during world initialization in SP.
- **C. Detect the load of the engine by the identity of the `SandboxVars` table.** Not possible:
  `updateFromLua()` mutates the table in place (`SandboxOptions.java:289–294`).

### 5.2 The pass criterion of a headless run — chosen: two halves

- **A. The verdict comes from Lua, the files are checked by the harness** (the writer's pick). The
  test mod asserts what only Lua can see (identity, API, level rules, parsed state) and prints a
  verdict. The harness asserts what only files can show (which line landed in which file) and
  combines both.
- **B. Only the Lua verdict.** Short, but it cannot see where a print went, because Lua cannot read
  the log files.
- **C. Only file assertions by the harness.** It cannot see `ZUL.sandboxOptions` or the level rules
  without adding test-only counters to the product.

### 5.3 Shape of the harness — chosen: A (the owner chose it on 2026-12-13)

- **A. One Node.js program without dependencies**, under `TESTS/gate3/`, started by one `pnpm`
  script. Plain modules, the exit code as the verdict.
- **B. A test framework from npm (Jest or similar).** Rejected: a dependency to install, and a
  structure built around many small tests, not around "start a server, wait, judge".
- **C. A `.cmd` file only.** Rejected by the owner: too thin for a client runner later.

### 5.4 Where the harness takes zul2 from — chosen: both, built is the default

- **Built item (default).** The harness copies `zul` and `zul2` out of the item that pzstudio
  built. That is what ships.
- **`--from-source`.** The harness copies them from the source tree. Faster loop while developing,
  and an agent can run it inside the project root.

In both cases the harness stages the two folders itself as a Workshop item under
`<cacheDir>/Workshop/`: every subfolder of that folder counts as a staged item in Steam mode
(`SteamWorkshop.java:96–118`, `ZomboidFileSystem.java:451–462`), and the folder name does not have
to be a number.

## 6. Stage 1 — changes to zul v2 and to its test mod

### 6.1 P1: read the sandbox when the engine has it

**File:** `zul2/42/media/lua/shared/zul2/zul_init.lua`. It is the only file of the product that
changes for P1.

**Change.**

- `OnGameBoot`: the handler loads the settings only when `isServer() or isClient()`.
- `OnInitWorld`: the registration is removed.
- `OnInitGlobalModData`, `OnGameStart`, `OnServerStarted`: unchanged, with the force flag.
- The probe chain of `zul_print_hook.lua` keeps its five events. It only measures the environment
  and is cheap.

**New contract, for the docs.** ZUL captures prints from its first read of the sandbox of the
session. On a server and on a client that is `OnGameBoot`. In single-player it is
`OnInitGlobalModData`, because the engine loads the sandbox of the save after `OnInitWorld`. Prints
before that moment (file load, main menu, and in single-player the world initialization) go to the
console in every mode.

**What changes for users, and where.** Only single-player. There the first-load lines (`ZUL
Framework initialized with sandbox settings`, `Global Level: …`, `Filtering enabled for …`) are
written at `OnInitGlobalModData` instead of `OnGameBoot`, and prints between `OnGameBoot` and
`OnInitGlobalModData` go to the console. Checklist item D4 does not depend on the moment.

**What a dependent mod sees in SP before `OnInitGlobalModData`.** `ZUL.sandboxOptions.loaded` is
`false`. The log API evaluates with the default level INFO (`zul.lua:169–173`). Before the change
it evaluated with the values of the main menu, which are the defaults unless the player had changed
them there.

**Tests, written first and red before the change (TDD):**

- Gate 1, `TESTS/specs/zul_init_spec.lua:48–101`. Five tests change:
  - "registers the boot chain on the five entry events" becomes "registers the settings chain":
    one handler on each of `OnGameBoot`, `OnInitGlobalModData`, `OnGameStart` and
    `OnServerStarted`; none on `OnInitWorld`.
  - New: "`OnGameBoot` loads on a server and on a client, not in SP". In the `client` and the
    `server` context of the matrix, `OnGameBoot` loads the settings. In the `sp` context it leaves
    them unloaded, even when `SandboxVars.ZUL` holds values.
  - "initializes on OnGameBoot when sandbox vars exist" fires `OnInitGlobalModData` instead.
  - "stays unloaded and silent-initialized without sandbox vars" fires `OnInitGlobalModData`.
  - "initializes only once across repeated boots" fires `OnInitGlobalModData` twice, then
    `OnGameStart`.
  - "refreshes with force on server-sync style events" is replaced by the tests of 6.2.
- Gate 1, the regression test for P1, in the print-hook spec, `sp` context: `SandboxVars.ZUL`
  already holds `PrintHookMode = 2`. After `OnGameBoot` and `OnInitWorld` a `print` lands on the
  console and not in the hook buffer, and `ZUL.sandboxOptions.printHookMode` is `nil`. After
  `OnInitGlobalModData` a `print` is buffered.
- Gate 2, `TESTS/specs_gate2/zul_gate2_boot_spec.lua:86–100`. The two tests become
  "OnInitGlobalModData dispatches initializeZUL on the real VM" and "OnGameBoot and OnInitWorld
  leave the settings unloaded", with real `triggerEvent` dispatch. In Gate 2 both `isServer()` and
  `isClient()` are false at boot, so `OnGameBoot` takes the SP path there. The server path is
  proved by the scenario `unified-default` of Gate 3 (7.9).

**Docs:** `README.md` (the Print Hook section and "Multiplayer Synchronization", `:336–356`),
`docs/ZUL_V2_DESIGN.md` §5.1, the sentence at `docs/PRINT_HOOK_DESIGN.md:165`.

### 6.2 P2: log a refresh only when a value changed

**File:** `zul2/42/media/lua/shared/zul2/zul_init.lua`.

**Change.** After every successful load, compare four values with the previous load: the global
level, the print-hook mode, the include list and the exclude list (both as sorted lower-case lists).
Log one TRACE line only when at least one differs:
`ZUL sandbox settings refreshed: GlobalLogLevel=4 PrintHookMode=1 IncludeMods=alpha,beta ExcludeMods=`.
The suffix "(Server Sync)" is gone: the line means "the values changed", whatever the side.
`Global Level: 30` becomes `Global Level: 30 (INFO)`. The framework logger stays pinned to TRACE:
v1 does the same, and checklist items C4 and D4 expect the `DEBUG` line.

**Effect.** A SP load with unchanged values writes no refresh line. A client whose server sends
other values writes one line that names them.

**Tests (TDD).** In `TESTS/specs/zul_init_spec.lua`, replace "refreshes with force on server-sync
style events" (`:93–101`) by: a forced refresh with the same values logs nothing; a forced refresh
with one changed value logs exactly one line that contains the new value; a change in the exclude
list alone triggers the line. The assertion `findLog("Global Level: 20")` (`:67`) stays valid.

**Docs:** `README.md:352`, `docs/SANDBOX_TESTING.md:142–143`.

### 6.3 P3: a `zul_test` that ends with a verdict

**Principles.**

- The suite is not told the configuration. It reads the raw `SandboxVars.ZUL` values, echoes them,
  and checks that ZUL behaves as the documented rules predict for those values. The harness then
  checks that the raw values are the ones it wrote.
- Every verdict line goes through `ZUL._vanillaPrint` when it exists, otherwise through `print`. So
  the lines reach the console in every mode and at every level.
- The existing scenario lines keep their text. The manual checklist and `docs/SANDBOX_TESTING.md`
  stay valid.
- Nothing new is global. The checker is a module.

**Files of `zul_test`:**

```
zul_test/42/mod.info                                  (as generated, require=zul2)
zul_test/42/media/lua/shared/zul_test/check.lua       new: registry, checks, verdict
zul_test/42/media/lua/shared/zul_test_shared.lua      scenario kept, registered through the module
zul_test/42/media/lua/shared/zul_test_print_hook.lua  scenario kept, registered through the module
zul_test/42/media/lua/server/zul_test_server.lua      scenario kept, registered through the module
zul_test/42/media/lua/client/zul_test_client.lua      scenario kept, registered through the module
```

**`zul_test/check.lua`** (`local check = require("zul_test/check")`; a file in a subfolder of
`shared/` is not run by the engine, it is loaded by the `require`, which finds `shared/` at load
time — `AGENTS.md` §1.6).

- `check.addScenario(event, fn)` puts a scenario function in the bucket of `OnGameBoot`,
  `OnInitGlobalModData`, `OnGameStart` or `OnServerStarted`.
- The module alone registers the four event handlers. The handlers of `OnGameBoot` and of
  `OnInitGlobalModData` run their bucket and nothing else. The handlers of `OnGameStart` and of
  `OnServerStarted` run their bucket (each function inside `pcall`; an error is recorded as a failed
  check, never thrown), then the core checks, then `finish`. Registering in one place fixes the
  order: every scenario has run before the verdict. `finish` is guarded, so it writes the summary
  once. *(Corrected on 2026-12-13, while the plan was written: the first version also ran the core
  checks and `finish` at `OnInitGlobalModData`. That would have printed a verdict of FAIL with 17
  checks, before the scenario of the server or of the client had run.)*
- `check.that(id, condition, detail)` records PASS or FAIL and prints the line at once.
- The client scenario now runs on a client and in SP. Today it returns early in SP.
- If `require("zul")` returns no table, the module prints `[ZUL_TEST] VERDICT SKIP` and does no
  check.

**Console lines** (stable, one line each):

```
[ZUL_TEST] RAW side=<server|client|sp> GlobalLogLevel=<raw> PrintHookMode=<raw> IncludeMods="<raw>" ExcludeMods="<raw>" loaded=<true|false> hook=<off|unified|permod>
[ZUL_TEST] PASS <id> <detail>
[ZUL_TEST] FAIL <id> <detail>
[ZUL_TEST] SUMMARY side=<side> passed=<n> failed=<n>
[ZUL_TEST] VERDICT PASS | FAIL | SKIP
```

`VERDICT PASS` requires `failed == 0` and `passed >= 18`: the fifteen core checks and the three
scenario checks of the side. The floor catches a run in which the suite silently did nothing.

**Core checks** (side-independent; `G` is the raw `GlobalLogLevel`, `I` and `E` the two raw lists):

| id | Check |
|---|---|
| C01 | `require("zul")` is a table, and `require("zul2/zul")` is the same table |
| C02 | `ZUL._VERSION == "2.0.0"` |
| C03 | `ZUL.Level` is `TRACE=10, DEBUG=20, INFO=30, WARN=40, ERROR=50, FATAL=60, NONE=100`; the public functions exist (`new, log, trace, debug, info, warn, error, fatal, setLevel, getEffectiveLevel, isLoggingEnabled, shouldApplySandboxSettings, resolveLevel, serialize, loadSandboxOptions`) |
| C04 | A child logger has its ten methods (`zul.lua:295–333`): trace, debug, info, warn, error, fatal, log, setLevel, getEffectiveLevel, isLoggingEnabled |
| C05 | `resolveLevel`: `"debug"` → 20, `"WARN"` → 40, 25 → 25, `"nope"` → 30, `nil` → 30 |
| C06 | `serialize`: a scalar becomes its `tostring`; a table becomes `{k=v, …}`; a nested table becomes `{...}` |
| C07 | `ZUL.setLevel` wins over the sandbox: a probe name set to WARN keeps 40 at Global TRACE; the override is removed afterwards |
| C08 | Framework exemption: `shouldApplySandboxSettings("zul")` and `shouldApplySandboxSettings(nil)` are `false` |
| C09 | Model of the lists: the module splits `I` and `E` itself (commas, trimmed, lower-case). For every listed name and for two names that are on no list: the name applies iff it is not excluded and (`I` is empty or it is included). Upper-case and lower-case spellings of one name give the same answer. `getEffectiveLevel(name)` is the global level when the name applies, else 30 |
| C10 | Parsed state equals the raw values: level map 1…6, mode map 1…3, an unknown or missing mode is `unified`, `loaded` is `true` |
| C11 | `isLoggingEnabled`: true at the effective level, false one step below |
| C12 | Forced refresh: set `SandboxVars.ZUL.GlobalLogLevel` to another valid value, call `ZUL.loadSandboxOptions(true)`, the parsed level follows; put the original back and reload, the state is restored |
| C13 | Line format: `ZUL.logImpl` is wrapped for one call; the line of `ZUL.new("ZUL_Test"):info("fmt probe")` is `[<SIDE>] [INFO] fmt probe`; the original is restored |
| C14 | `ZUL.log` follows the level gate, as the code does today: with `ZUL._vanillaPrint` wrapped for the call, a managed name at Global WARN writes nothing, an excluded name writes the line; restored afterwards. The owner confirmed the behavior on 2026-12-13. |
| C15 | Hook state: `ZUL._printHookInstalled` is `true`, `type(ZUL._vanillaPrint)` is `"function"`, `print` is not `ZUL._vanillaPrint` |

`<SIDE>` is `[SERVER]`, `[CLIENT]` or `[SINGLE_PLAYER]`, chosen by `isServer()` and `isClient()`.

**Scenario additions.** Each of the three level scenarios keeps its lines and adds one check:
`Mod Status` carries `globalLevel` in all three files (today only the client has it), and the
logged effective level must equal the model of C09. The print-hook scenario adds one check: the mode
it sees equals the mode of the `RAW` line.

**Probe lines** (through the global `print`, so the hook decides where they go):

- In an `OnGameBoot` scenario: `[zul_test] probe-at-boot`. It runs after the handler of ZUL on the
  same event, because `zul2` loads first (`require=zul2`).
- At the finish event: `[zul_test] probe-after-start`, and `[zul_test] probe-tab-a`, `probe-tab-b`
  (two arguments, so the hook joins them with a tab).
- The existing lines of the print-hook scenario stay.

**A second test mod, `zul_test_dep`** (dev-only, `require=zul2`, about 40 lines). It is the
dependent mod that the checklist lacked (C7, D7) and the second printing mod (F2).

- `zul_test_dep/42/mod.info`: `id=zul_test_dep`, `name=ZUL Test Dependency`, `require=zul2`.
- `zul_test_dep/42/media/lua/shared/zul_test_dep_main.lua`: `local ZUL = require("zul")`, a logger
  named `ZUL_Dep`, one print at load time, and at `OnInitGlobalModData` one print
  (`[zul_test_dep] print-after-start`) and TRACE, DEBUG, INFO and WARN lines.
- One entry in `project.json`, in the shape of the other three test mods (`require: ["zul2"]`,
  `build: {devOnly: true}`).

### 6.4 P4: the rewrite of `mod.info`

1. **Give `zul/` back its two files.** `zul/42/mod.info` and `zul/common/mod.info` return to the
   committed state, which is `v1:zul`. Check: `git diff --stat v1 -- zul` prints nothing.
2. **`project.json` stays as the owner has it now.** `mods.zul` names no `incompatible`, which is
   right: the selector blocks both directions because `zul2` declares `incompatible=zul`
   (`ModSelectorModel.lua:90–100`). If the key is back at the time of the work, it is removed.
3. **Keep the owner's generated files** for `zul2` (both) and for `zul_test`, and commit them. The
   forms are equivalent (section 3.2). `loadModAfter=\zul` is not coming back: the generator does
   not emit it, and it only orders mods that are active together, which the selector prevents.
4. **Keep the owner's other edits to `project.json`**: `$schema`, `excludes: []`, `devOnly`, the
   names, the description, `versionMin` 42.22.0 for `zul2`.
5. **Keep the new poster and icon** and commit them with the `mod.info` files.
6. **Rules for the future.** Never `pzstudio modinfo generate --force` in this project; for one mod,
   `pzstudio modinfo generate <modId>`. After any pzstudio command that writes `mod.info`, `git
   diff --stat v1 -- zul` must print nothing. The second rule stands because the source of the
   `incompatible=zul2` line in the files of `zul` is not known (section 3.2, last fact).

Step 1 undoes one of the owner's uncommitted edits on purpose: the rewrite of the two files under
`zul/`. It is listed in section 12.

### 6.5 P5: documentation

| File | Change |
|---|---|
| `README.md:143` | "Since v1.3.0" → since v2, mod id `zul2` |
| `README.md:145` | the contract of 6.1: prints before the first read go to the console in every mode |
| `README.md:336–356` | Stage 1: `OnGameBoot` on a server and on a client, `OnInitGlobalModData` in SP, and why. Stage 2: the forced refresh at `OnGameStart` and `OnServerStarted`. The refresh line is the new text and appears only when a value changed |
| `docs/SANDBOX_TESTING.md:142–143` | the new refresh line |
| `docs/ZUL_V2_DESIGN.md:22` | `versionMin=42.22.0` |
| `docs/ZUL_V2_DESIGN.md:184` | the test mods are dev-only (`build.devOnly`), not in the Workshop build |
| `docs/ZUL_V2_DESIGN.md` §5.1 | the contract of 6.1 |
| `docs/PRINT_HOOK_DESIGN.md:165` | the probe keeps five events; `initializeZUL` reads on four |
| `workshop/changelog.txt` | remove the `v1.3.0` block and its dead link; its four bullets are already in the `v2.0.0` block |
| `TESTS/TESTING.md` | one pointer to the Gate 3 section (stage 2) |

`README.md:153–154` and `docs/PRINT_HOOK_DESIGN.md:96`, `:194` do not change: Q1 of section 12
kept the behavior of `ZUL.log()`. What changes is the manual checklist: its item G4 was wrong. At
Global WARN a managed mod's `ZUL.log()` is silent; only an excluded mod reaches the console.

The owner's local `AGENTS.md` is not touched by this design. Two sentences could go into §9.3: rule
6 of 6.4. That is the owner's file, so it is proposed, not done.

## 7. Stage 2 — Gate 3, the headless dedicated server

### 7.1 What the engine gives us [src]

- Entry class `zombie.network.GameServer` (`GameServer.java:418`). **Two syntaxes** [src, and seen
  in the spike]: `-cachedir=<dir>` takes an equals sign (`:430`). Every other option takes its
  value in the next token: `-servername <name>`, `-port <n>`, `-udpport <n>`, `-adminusername
  <name>`, `-adminpassword <pw>` (`:515–562`). The server rejects `-name=value` with the console
  line `unknown option` and continues without it; the default server name is `servertest` (`:268`).
- **The administrator password.** On a cache dir that has no admin user yet, the server stops and
  asks for a new password on stdin, unless `-adminpassword` is given (`ServerWorldDatabase.java`,
  the block before the line `Enter new administrator password`). So the harness passes a random
  password with every start.
- Never `-nosteam` (it sets `zomboid.steam=0`, `:542–543`) and never `-gui` (a window only exists
  with it).
- **Two ports, and they differ.** The server binds the Steam port (`-port`, ini `DefaultPort`) and
  the game port (`-udpport`, ini `UDPPort`) side by side (`UdpEngine.java:65`,
  `SetServerPort(port, udpPort)`; the defaults are 16261 and 16262, `ServerOptions.java:64–65`).
  With one number for both, the start fails with `Connection Startup Failed. Code: 5` at
  `GameServer.startServer` (`GameServer.java:1593`), **and the process then stays alive.** Seen in
  the spike. The meaning of the code is in the native RakNet layer and was not verified.
- When `main` throws, the console gets `GameServer.main> Exception thrown` and the process does
  not exit. The harness has to end it.
- **Vanilla noise.** For every active mod without `media/AnimSets` and `media/actiongroups` in
  `42/` and in `common/`, the start of the server logs eight lines `ERROR … AdvancedAnimator$1
  .visitFileFailed` with a `NoSuchFileException` that names the mod
  (`AdvancedAnimator.java:805–889`, called at `GameServer.java:1548`). `zul2` has no such folders,
  so its name is in eight ERROR lines of every server start. A clean start also logs ERROR lines
  about `RoomDef.metaID`, `ThumpSound` and container names. **An ERROR line is never a failure
  signal for the harness.**
- Lua `print` reaches `server-console.txt` in the format of the debug log:
  `LOG  : Lua  f:0 st:…> <text>`.
- A plain session of the server (start, `quit`) does not write `map_sand.bin`. The sandbox file is
  the source of the sandbox at every start. The harness still deletes `map_sand.bin` when it
  exists, as a guard for a save that got one.
- Steam mode is the system property `zomboid.steam=1` (`SteamUtils.java:40`). **It needs the Steam
  client.** When `SteamGameServer.Init` fails, `main` returns at once (`GameServer.java:671–676`).
- The `Mods=` line of the ini is split on `;`, and backslashes are stripped
  (`GameServer.java:660–669`).
- Without `-gui` and without `-coop`, standard output and error go to
  `<cacheDir>/server-console.txt` (`GameServer.java:455–462`), through a size-limited stream.
- Log files are named `<startup timestamp>_<name>.txt` (`LoggerManager.java:17`, `:80–90`). The
  debug log of a dedicated server is `<startup timestamp>_DebugLog-server.txt` (seen in the
  spike).
- Lua loads shared, then server (`GameServer.java:1512–1515`). Then the sandbox file: when
  `<cacheDir>/Server/<servername>_SandboxVars.lua` is missing, the engine writes it with defaults;
  when it exists, the engine loads it, then writes it back in full (`:1522–1535`).
- Events on the server: `OnGameBoot` (`:1539`), then the world (`OnInitWorld`, sandbox load,
  `OnInitGlobalModData`), then `OnServerStarted` (`:1576`).
- The loop calls the state update at `GameServer.java:1063`, ten frames per second. It is paused
  only when no player is connected **and** `PauseEmpty` is true (`IngameState.java:1516–1517`).
  `OnTickEvenPaused` fires on every update (`IngameState.java:1346`). The print hook flushes on
  that event every 2000 ms (`zul_print_hook.lua:339–346`).
- `OnSave` is fired by `GameWindow.save(...)` only (`GameWindow.java:1010`, `:1037`). The saves of
  a dedicated server do not fire it. So the harness waits for the timed flush, never relies on
  `OnSave`.
- Commands on stdin (`GameServer.java:1310`): `save` and `quit`. `quit` sets a flag
  (`ServerMap.java`, `QueueQuit`). The main loop then exits with code 0 (`ServerMap.java:534–536`).
  The JVM shutdown hook (`GameServer.java:303–320`, registered at `:420`) runs `QueuedQuit()`,
  which saves (`ServerMap.java:327–329`).
- `SandboxOptions.load()` (`SandboxOptions.java:964–992`): when the save has `map_sand.bin`, its
  values win over the sandbox file; when the file is missing, the engine resets to defaults and
  reads the Lua table. **So the harness deletes `map_sand.bin` before every run.**
- Mod folders are searched in the order workshop, steam, mods (`ZomboidFileSystem.java:527–560`).
  Workshop and steam need Steam mode; `<cacheDir>/mods` is always read. An installed item keeps
  its mods in `<item>/mods` (`:437–441`); a staged one in `<folder>/Contents/mods` (`:451–462`).
- The four globals that PerMod uses have no debug check (`LuaManager.java:6512`, `:6537`, `:6288`,
  `:3711`). F6 is therefore likely to pass. It is not proven until S4 runs without `-debug`.

### 7.2 Layout

```
TESTS/gate3/
  run.mjs                 command line: parse flags, load config, run the scenarios, exit
  lib/config.mjs          flags > environment > local.config.json > defaults; validates
  lib/provision.mjs       builds the cache dir for one scenario
  lib/runner.mjs          the Runner shape and the dedicated-server runner
  lib/scenarios.mjs       the scenario table
  lib/assert.mjs          expectations against console text and log files
  lib/reader.mjs          tail reader of the console file (survives a recreation of the file)
  lib/report.mjs          table, details, result.json, exit code
  test/*.test.mjs         unit tests of the pure modules, run by `node --test`
  local.config.example.json   placeholders only; committed
  README.md               how to run, what a line of the report means
```

- Node only, ES modules, no dependency (anti-goal A5). Node on the owner's machine is v26.
- `package.json` gets `"test:gate3": "node TESTS/gate3/run.mjs"`.
- `.gitignore` gets `TESTS/gate3/local.config.json` (it holds local absolute paths).
- Artifacts go to `.tmp/gate3/<run-id>/<scenario>/`, which is already ignored.
- `ls-lint` checks `.lua` and `.txt` names only; no new file of that kind is needed. The ini and
  the sandbox file are written from template strings in `lib/provision.mjs`.
- Commit messages, comments and the README are English, with no local path.

### 7.3 Configuration

| Key | Environment | Meaning | Default |
|---|---|---|---|
| `pzHome` | `PZ_HOME` | the game install: `jre64/`, `projectzomboid.jar` | none, required |
| `workshopOut` | `PZ_GATE3_OUTDIR` | the pzstudio output dir. It holds item folders, each with `Contents/mods/<modId>` | none; required unless `--from-source` |
| `cacheDir` | `PZ_GATE3_CACHEDIR` | the cache dir of the test server | `<repo>/.tmp/gate3/cache` |
| `port` | `PZ_GATE3_PORT` | Steam port of the test server; the game port is one higher | 16300 |
| `javaArgs` | — | JVM arguments, as a list | `-Xms512m`, `-Xmx3072m` (the server peaked at 2.5 GB in the spike) |

`PZ_HOME` is the name that `TESTS/run_gate2.cmd` already uses.

**The layout of `workshopOut`, seen on 2026-12-13.** pzstudio builds a whole staged item into the
`Workshop` folder of the real Zomboid user dir. That folder holds `ModTemplate` (the template of
the game) and one folder per item, named after the item; the folder of an item holds `Contents/`,
`preview.png` and `workshop.txt`, and `Contents/mods/<modId>`. The harness finds the item folder by
its content, not by its name: the subfolder of `workshopOut`, other than `ModTemplate`, that has
`Contents/mods/zul2/42/mod.info`. When there is none, it stops with exit code 2 and a message.
The machine-specific path goes into `local.config.json`, never into a tracked file.

### 7.4 The cache dir of the test server

```
<cacheDir>/
  .gate3-home                marker. The harness refuses to clean a folder without it.
  Server/zul_gate3.ini
  Server/zul_gate3_SandboxVars.lua
  Saves/Multiplayer/zul_gate3/…
  Logs/…
  db/  backups/  messaging/                     made by the engine
  Workshop/gate3/Contents/mods/{zul,zul2}/…     the staged item
  mods/{zul_test,zul_test_dep}/…                the dev-only test mods, from the source tree
  server-console.txt
```

- One server name for all scenarios, so one world is generated once and reused.
- The cache dir lives in the worktree, ignored by git. It is inside the project root, so an agent
  can run the harness without a path outside it, and deleting `.tmp/gate3` resets everything.

### 7.5 One scenario, step by step

1. **Prerequisites.** `java.exe` and the jar exist. Under `--built`: the item folder is found in
   `workshopOut` (7.3) and its `Contents/mods/zul2/42/mod.info` names `id=zul2`.
2. **Stale-build guard** (`--built` only). The SHA-256 of every file under `zul2/42/media` and
   `zul2/common/media` in the source tree equals the one of the built copy — every extension, so
   that a changed `sandbox-options.txt` or translation is caught too *(widened from "every
   `*.lua`" while the plan was written, 2026-12-13)*. A difference ends the run before any server
   starts, with exit code 2 and the message "stale build". If the spike shows that the build
   changes files on the way, the guard compares the mod version only.
3. **Staged item.** Mirror `zul` and `zul2` into `Workshop/gate3/Contents/mods/`. Under
   `--from-source` the source is the tree; otherwise `<item folder>/Contents/mods/`.
4. **Test mods.** Mirror `zul_test` and `zul_test_dep` from the source tree into `mods/`.
5. **Files of the server.** Write the ini and the sandbox file for the scenario (7.6).
6. **World.** Delete `Saves/Multiplayer/zul_gate3/map_sand.bin`. With `--fresh`, delete the whole
   save. A plain session does not write that file (7.1); the step is a guard.
7. **Clean logs.** Delete everything in `Logs/` and the old `server-console.txt`.
8. **Start** the server (7.7).
9. **Wait** for `[ZUL_TEST] VERDICT` in the console text, or for the exit of the process, or for
   the timeout (300 s to the verdict). In the spike the server was up 99 s after the start on a
   new world and 101 s on the world that existed. Loading the scripts and the map takes the time,
   not generating the world.
10. **Stop.** Wait until the probe line of the test mod has reached the place the scenario
    expects (a file, or the console), for 15 s at the least and 45 s at the most. In the spike
    the first flush of the print hook came 9 to 11 s after `OnServerStarted`, because the server
    is still busy before its first tick. Then send `quit` and wait up to 60 s for the exit (10 to
    11 s in the spike). Then `taskkill /PID <pid> /T /F`, and record "forced".
11. **Collect.** `server-console.txt` and every file in `Logs/` go to the artifact folder.
12. **Judge** (7.8), then print one line in the table.

**A server that does not start** is a setup error, not a failed scenario: the harness ends the
process, stops with exit code 2 and prints the last lines of the console. Four signals: the
console line `unknown option`; the prompt `Enter new administrator password`; the console line
`GameServer.main> Exception thrown` (the process stays alive after it); and a process that ends
before any line of ZUL or of the test mod is in the console text. The usual cause of the last one
is Steam mode without the Steam client.

### 7.6 Files the harness writes

`Server/zul_gate3.ini`, minimal; the engine keeps its defaults for every key that is missing:

```
PauseEmpty=false
Mods=<the mod ids of the scenario, separated by ;>
Map=Muldraugh, KY
Public=false
Open=false
DefaultPort=<port>
UDPPort=<port + 1>
```

`Server/zul_gate3_SandboxVars.lua`, minimal:

```
SandboxVars = {
    ZUL = {
        GlobalLogLevel = <1-6>,
        IncludeMods = "<names, separated by commas>",
        ExcludeMods = "<names, separated by commas>",
        PrintHookMode = <1-3>,
    },
}
```

The engine loads the file with `readLuaFile` (`SandboxOptions.java:810–861`): the file has to
assign the global `SandboxVars`; every option is then read from the table. Options that are not in
the table keep the default of the fresh process. The engine writes the file back in full
afterwards, so the harness writes it again before every run. The spike wrote both files as they
stand above. The engine accepted them, rewrote the ini with its comments and the sandbox file in
full with `VERSION = 6`, and kept the block of ZUL.

### 7.7 Start

```
<pzHome>/jre64/bin/java.exe -Dzomboid.steam=1 <javaArgs>
  -Djava.library.path=./ <classpath>
  zombie.network.GameServer -cachedir=<cacheDir> -servername zul_gate3 -port <port>
  -udpport <port + 1> -adminusername admin -adminpassword <a random password, new for every start>
```

- The working directory is `pzHome`.
- The process is started with stdin, stdout and stderr piped and no window. The harness tees
  stdout into the artifact folder.
- No `-debug` (that is item F6), no `-gui`, no `-nosteam`, no `-Djava.awt.headless=true`.
- The classpath and the library path are those of the launcher the owner uses for the game. The
  spike started the server with them.
- The harness cannot see the desktop. **The owner saw no window during the spike** (answer of
  2026-12-13), which matches the source: a window only exists with `-gui`.

### 7.8 Judge

A scenario passes when all of these hold:

- The console text has `[ZUL_TEST] VERDICT PASS` (scenarios with `verdict: false` skip this).
- The `RAW` line shows the values the harness wrote.
- Every expectation on the console text holds.
- Every expectation on the log files holds.
- The server was not killed (it is a failure only under `--strict-exit`; by default it is shown).

Console text = `server-console.txt` plus the newest file in `Logs/` whose name contains
`_DebugLog`. The console file is size-limited and starts over when it is full, so the reader
resets its position when the file gets shorter.

Log files are read by the ending of their name: the file that ends in `_ZUL.txt`, the one that ends
in `_ZUL_Prints.txt`, and so on.

**No expectation counts ERROR lines.** A clean start of the server has eight ERROR lines that name
`zul2` (7.1, vanilla noise). The expectations name the lines that must be there, and the few `[ZUL]`
warning lines that must not.

**Exit codes:** 0 every scenario passed; 1 at least one failed or was killed; 2 setup error (config
missing, Java not found, stale build, the server did not start).

### 7.9 Scenarios

Every scenario enables `zul2`, `zul_test` and `zul_test_dep`, unless the last column says
otherwise. `probe-at-boot` proves the early read of 6.1 on the server.

| id | GlobalLogLevel | PrintHookMode | IncludeMods | ExcludeMods | Proves |
|---|---|---|---|---|---|
| `trace-all` | 1 | 2 | — | — | H1: TRACE and DEBUG lines in `ZUL_Shared.txt` and `ZUL_Dep.txt` |
| `unified-default` | 3 | 2 | — | — | D3, D4, E1, E3, I3, dependent mod (C7, D7). `ZUL_Prints.txt` has `probe-at-boot` |
| `disabled` | 3 | 1 | — | — | G1: no `_ZUL_Prints.txt` exists at all. G2: `ZUL.log` on the console. `probe-at-boot` on the console |
| `warn-gate` | 4 | 2 | — | — | G3: the probes are in no file and not on the console. G4: INFO of a managed mod is silent at Global WARN, WARN is written |
| `permod` | 3 | 3 | — | — | F1, F2, F4, F6: `zul_test_prints.txt` and `zul_test_dep_prints.txt` exist. `probe-at-boot` is in `zul_test_prints.txt` |
| `permod-exclude` | 3 | 3 | — | zul_test | F5: prints of `zul_test` on the console, no line of `zul_test` in `zul_test_prints.txt` |
| `exclude-upper` | 1 | 2 | — | ZUL_Shared | H2 |
| `exclude-lower` | 1 | 2 | — | zul_shared | H4, isolated: same outcome as `exclude-upper` |
| `include-other` | 1 | 2 | OtherMod | — | H3: `Filtering enabled for 1 mods` in `ZUL.txt`, `ZUL_Shared.txt` has no DEBUG line |
| `error-framework` | 5 | 2 | OtherMod | — | H5: `ZUL.txt` has the init line at Global ERROR |
| `v1-only` | — | — | — | — | the C series on a server, with `zul` only: no `_ZUL_Prints.txt`, no verdict expected (`verdict: false`) |

Expectations shared by every scenario with zul2: `ZUL.txt` has
`[SERVER] [INFO] ZUL Framework initialized with sandbox settings`; the console has no
`[ZUL] identity mismatch`, no `[ZUL] print() was wrapped` and no
`[ZUL] Print hook: per-mod attribution unavailable`.

Probe lines the expectations use: `[zul_test] probe-at-boot`,
`[zul_test] runtime print inside OnInitGlobalModData handler`,
`[zul_test] probe-after-start`, and the tab-joined `probe-tab-a`.

Eleven scenarios at about 125 s each: a full run takes about 25 minutes on the machine of the
spike. The filter argument runs one scenario or a few.

The scenario for J2 (both mod ids in the ini) is not in the first build. Its outcome depends on the
load order and has to be looked at by hand first.

### 7.10 Report

- A table on standard output: scenario, Lua verdict, files, exit, seconds, result.
- For every failed expectation: what was expected, and the lines that came closest.
- `result.json` per run in `.tmp/gate3/<run-id>/`.
- A last line `GATE3 VERDICT: PASS` or `GATE3 VERDICT: FAIL (passed n of m)`.

### 7.11 Runner shape (for the client runner later)

A runner is an object with four async methods: `prepare(scenario)`, `start()` (returns the process
and a way to send a line to stdin), `stop()`, `collect()` (returns the console text and a map of log
base names to text). `run.mjs`, the scenarios, `assert.mjs` and `report.mjs` know the shape, not the
server. A later client runner (`zombie.gameStates.MainScreenState`, its own cache dir, `+connect`)
implements the four methods.

### 7.12 Safety

- The harness writes only inside `cacheDir` and `.tmp/gate3/`.
- **`workshopOut` is read-only.** On the owner's machine it is the `Workshop` folder of the real
  Zomboid user dir, where the real game, the saves and the logs live. The harness reads the two
  mod folders of the item there and never writes, renames or deletes anything in it. The test
  server runs on its own cache dir, so the real game does not see it.
- It cleans a folder only when `.gate3-home` is there. It creates the marker when it creates the
  folder. If the folder exists, is not empty and has no marker, it stops with exit code 2.
- It deletes only paths it created. Before a recursive delete it checks that the path is not a
  symbolic link or a junction, and refuses if it is.
- The port is configurable and not the default port, so the server of the owner can keep running.

### 7.13 The spike (phase 0, throwaway) — done on 2026-12-13

**The spike ran on 2026-12-13 with the permission of the owner. The answers are in section 13.**
The questions are kept as they were asked. One script in `.tmp/gate3-spike/` (ignored, never
committed) started the server twice, with Print Hook Mode 2 and with 3, and quit it. It was to
answer:

1. Does `zombie.network.GameServer` start without a window in Steam mode on this machine? Which
   classpath works? What is in the console when the Steam client is not running?
2. Is the staged item under `<cacheDir>/Workshop/<name>/Contents/mods` found and left alone?
3. Seconds from start to `OnServerStarted`: with a new world, and with the world that exists. Does
   the world exist after `quit` (does the second start load it instead of generating it)?
4. Does `zul_test` run with no player connected? Does `quit` on stdin end the process, with which
   exit code, after how long?
5. Where do Lua prints land: `server-console.txt`, the file that ends in `_DebugLog.txt`, or both?
6. Does PerMod attribution work on the server (`callframeOk`, `mapLegOk`, `zul_test_prints.txt`)?
7. Are the minimal ini and the minimal sandbox file accepted? What does the engine write back?
8. Does the server take the new sandbox values after `map_sand.bin` was deleted?
9. Is all of that still true without `-debug`?
10. Peak memory, to set `javaArgs`.
11. In mode 2, is a line of the world initialization (for example one that starts with
    `Found radio channel`) in `ZUL_Prints.txt` and not on the console? That is the early read of
    6.1 on the server, seen with the lines of vanilla.

The answers go into this document as section 13. The spike is built only after the owner says yes.
It stays throwaway.

## 8. Verification

### 8.1 Automated, after every commit of stage 1

- Gate 1: `TESTS/vendor/lua5.1/lua5.1.exe TESTS/run.lua` in the four modes (default, `client`,
  `server`, `--strict`).
- Gate 2: `TESTS/run_gate2.cmd` in the modes of `TESTS/TESTING.md`.

### 8.2 Automated, stage 2

`pnpm test:gate3`: all scenarios pass on a clean cache dir (`--fresh`) and on the one that exists.
Then one deliberate break (for example the P1 fix reverted in the SP path, or
`probe-at-boot` looked for on the console in `unified-default`) makes a scenario fail. That proves
the harness can fail.

### 8.3 By the owner, in game

- After 6.4: build once more. The output has `mods/zul` equal to the live 1.2.2 and no `zul_test*`
  folder (A3, A4, C8).
- After 6.4: D1 again in both directions, with only `zul2` declaring `incompatible=zul`.
- After 6.1, in SP: G1 (`ZUL_Prints.txt` is not created in Disabled mode), G2, G3.
- After 6.2, in SP: `ZUL.txt` has no refresh line when the values did not change.
- After 6.3, in SP: the console ends with `[ZUL_TEST] VERDICT PASS`.
- Not covered by Gate 3 and still open: I1 and I2 (a real client that joins), C5, J1 and J3.

## 9. Order of work and commits

All on `v2-dev`, one topic per commit, no rewriting of history.

0. The spike — done on 2026-12-13 (section 13).
1. `fix(zul2): read the sandbox when the engine has it` — 6.1 with its specs and the three docs of
   the contract.
2. `fix(zul2): log a settings refresh only when a value changed` — 6.2 with its specs and two docs.
3. `test(zul_test): a suite that ends with a verdict` — 6.3, with `zul_test_dep` and its entry in
   `project.json`.
4. `chore: keep zul/ the frozen v1 copy; generated mod.info for zul2 and zul_test` — 6.4.
5. `docs: print hook, changelog, v2 design table` — the rest of 6.5.
6. `test(gate3): headless dedicated server harness` — stage 2, with the scenarios, the `pnpm`
   script, `.gitignore`, `local.config.example.json`, `TESTS/gate3/README.md`.

Commit 4 changes files that are uncommitted work of the owner today. Nothing of that work is pushed
by an agent at any point.

## 10. Risks and what is not verified

| Risk | Where it is settled |
|---|---|
| The Steam client is not running, so there is no Steam mode | accepted as a precondition (Q2, section 12); 7.5 turns it into exit code 2 with a message |
| The server does not start for another reason: a rejected option, the password prompt, an exception in `main` | the four signals of 7.5; the spike hit three of them, and each is now detected |
| A scenario takes long: 100 s to the verdict and 125 s to the exit in the spike | 7.5 and 7.9; the filter argument runs a subset |
| On an MP client the sandbox arrives later than the source says | the forced refresh at `OnGameStart` stays; I2 by hand |
| The pzstudio output dir holds no item with `Contents/mods/zul2` (nothing built yet) | the lookup of 7.3 stops with exit code 2 and a message; the owner builds first |
| The generator writes `incompatible=zul2` into `zul/` again | rule 6 of 6.4 |
| `server-console.txt` is recreated when it is full | the reader resets when the file gets shorter |

The owner's uncommitted changes in the worktree are part of the input, and they move while this
design is discussed. The plan starts by reading the state of the worktree again.

## 11. Calls made by the writer (check these while reading)

- 5.1, A refined: the early read stays on a server and on a client. The plain form would have been
  a step back on both.
- 5.2 two halves: the verdict from Lua, the files from the harness.
- Gate 3 as the name, after Gate 1 and Gate 2 of the project.
- The cache dir in `.tmp/gate3/cache` of the worktree.
- One server name and one world for all scenarios, `map_sand.bin` deleted before every run.
- A second test mod, `zul_test_dep`, instead of a second file in `zul_test`: the per-mod sink is
  named by the mod id, so a second mod id is the only way to prove F2 and the dependent-mod case.
- The suite is not told the configuration; it models the raw values.
- `passed >= 18` as the floor of the verdict.
- The client scenario of `zul_test` runs in SP too.
- The framework logger stays pinned to TRACE.
- `Global Level: 30 (INFO)`.
- `versionMin` 42.22.0 for `zul2` is kept because the owner set it. `docs/ZUL_V2_DESIGN.md:22`
  follows.
- The stale-build guard compares Lua files.
- The harness does not build. `--built` reads what pzstudio produced; the owner builds.
- A server that does not start is a setup error (exit 2), not a failed scenario (exit 1).
- After the spike: the Steam port is the configured port and the game port one higher; the admin
  password is random for every start; the stop waits for the probe line instead of a fixed time;
  the default heap is 3072 MB; no expectation counts ERROR lines.
- The `v1.3.0` block leaves `workshop/changelog.txt`.
- `zul_test_guardrails` and `zul_test_performance` are not touched.

## 12. Open for the owner

**Answered on 2026-12-13.** The three questions below are kept as they were asked.

- **Q1: keep the behavior.** `ZUL.log()` follows the level gate. The checklist item G4 was wrong.
  No change in `zul.lua`. C14 and the scenario `warn-gate` stay as designed.
- **Q2: Steam is a precondition.** No `--no-steam` variant. Without the Steam client the harness
  stops with exit code 2 and a message.
- **Q3: the owner lets an agent run the spike and the harness in this round.** Every later harness
  run needs the approval of the owner.
- **Two things only the owner knows, asked after the spike (2026-12-13), answered the same day.**
  (a) No window appeared while the spike ran. (b) The pzstudio output dir is the `Workshop` folder
  of the real Zomboid user dir (layout in 7.3). Its path goes into `local.config.json`.

**Q1. `ZUL.log()` at Global Log Level WARN.** The checklist item G4 that I wrote says that
`ZUL.log()` still reaches the console at WARN. The owner ticked it as "not working": the call went
to the file of the mod. The code of v1 and of v2 gates `ZUL.log()` like any INFO line of a managed
mod (`zul.lua:219–222`, `:285–287`), so at Global WARN a managed mod's `ZUL.log()` is silent and
only an excluded mod reaches the console. `README.md:153` and
`docs/PRINT_HOOK_DESIGN.md:96`, `:194` promise that `ZUL.log()` bypasses the *hook*, not the
*level gate*. So the checklist item was wrong, not the code. **Keep the behavior as it is** (the
recommendation: it is the documented behavior, the behavior of v1, and the lag lever of
`README.md:154`), or **change the product** so that `ZUL.log()` always reaches the console? The
second choice adds a change in `zul2/42/media/lua/shared/zul2/zul.lua`, new specs and new
documentation. It changes check C14 and the scenario `warn-gate`.

**Q2. Steam as a precondition.** Steam mode needs the Steam client (`GameServer.java:671–676`).
Proposal: **"the Steam client is running" is a precondition of `pnpm test:gate3`**; without it the
harness stops with exit code 2 and a message. **No non-Steam variant** is built, because rule 2
wants `Dev_Steam` and because `<cacheDir>/mods` is not the path the shipped item takes. Or should
the harness get an opt-in `--no-steam` that stages into `<cacheDir>/mods`?

**Q3. Who runs the spike and the harness.** The cache dir is inside the worktree, so the only two
things outside the project root are the game install (run `jre64/bin/java.exe`) and the pzstudio
output dir (read). **The owner runs the command and shares the result folder**, or **an agent may
run it**, which needs those two paths and the permission to start the game's Java? With
`--from-source` an agent needs the game install only.

**Also for the owner to know.** Step 1 of 6.4 discards the rewrite of `zul/42/mod.info` and
`zul/common/mod.info` that `pzstudio modinfo` made. That is what brings `zul/` back to the frozen
copy. And the three things of section 10 that depend on the setup of the owner: the layout of the
pzstudio output dir (`mods/zul`, `mods/zul2`) is taken from checklist A3.

## 13. Findings of the spike (2026-12-13)

The owner allowed the run. The script is `.tmp/gate3-spike/spike.mjs` in the worktree (ignored by
git). It copied `zul`, `zul2` and `zul_test` from the source tree, staged the first two as a
Workshop item, wrote the minimal ini and the sandbox file, started the server, waited, and sent
`quit`. Game 42.22.2, Steam client running, no `-debug`, ports 16300 and (from the fourth start on)
16301.

**It took four starts to get one clean run.** Each failed start taught something the harness
needs. All of it is in 7.1 and 7.5.

| Start | What happened | Lesson |
|---|---|---|
| A1 | A bug of mine in the provisioning (no `Server/` folder). The game was not started. | — |
| A2 | `unknown option "-servername=…"`, `-port=…`, `-udpport=…`. The server fell back to the name `servertest`, stopped at `Enter new administrator password:` and waited there. I ended it after 10 minutes. | Two argument syntaxes. The admin password. Detect both lines. |
| A3 | `zul2` loaded, the world was built, then `Connection Startup Failed. Code: 5` at `GameServer.startServer`. The process stayed alive until I ended it after 7 minutes. | The Steam port and the game port must differ. Detect the line of the exception. |
| A4 | Clean. Up at 99.0 s, `quit` at 114.3 s, exit code 0 at 125.3 s. | — |
| B | Clean, on the world of A4, with Print Hook Mode 3. Up at 100.6 s, exit code 0 at 126.1 s. | — |

**The answers.**

1. *Steam mode.* The Steam client was running, as the owner now requires. With it:
   `SteamUtils initialised successfully`, and the server ran without `-gui`.
2. *Staged item.* Found (`loading zul2` in the console, 34 s after the start). After both runs
   every file of the staged `zul` and `zul2` had the same SHA-256 as the source tree.
3. *Time.* To `OnServerStarted`: 99.0 s on a new world, 100.6 s on the world that existed.
   `OnInitWorld` at 84 to 85 s, `OnInitGlobalModData` at 88 to 90 s. The world existed after
   `quit`: the second start logged `isNewGame = false`.
4. *`zul_test` with no player, and `quit`.* The scenario of the server ran (`ZUL_Server.txt`), with
   no player connected. `quit` on stdin ended the process with exit code 0 after 10 to 11 s.
5. *Where Lua prints land.* In `server-console.txt`, as `LOG  : Lua  f:0 st:…> <text>`. The debug
   log of the session is `<timestamp>_DebugLog-server.txt`.
6. *PerMod on the server.* It works. In mode 3, `zul_test_prints.txt` has every `[zul_test]` line.
   `ZUL_Prints.txt` has the lines that belong to no mod (the radio script manager, the radio
   channel, LuaNet).
7. *Minimal ini and sandbox file.* Accepted. The engine rewrote the ini with its comments and the
   sandbox file in full with `VERSION = 6`, and it kept the block of ZUL.
8. *New sandbox values on a world that exists.* Yes. B started with `PrintHookMode = 3` and the
   hook reported `mode=permod`. `map_sand.bin` did not exist before or after.
9. *Without `-debug`.* Every start of the spike was without it.
10. *Memory.* Peak working set 2.5 GB with `-Xmx3072m`.
11. *World initialization on the server.* In mode 2 the lines `scriptmanager = …` and
    `name = Automated Emergency Broadcast System …` are in `ZUL_Prints.txt`. The server captures
    from `OnGameBoot`, as 5.1 assumes.

**What the runs showed about zul v2 on a dedicated server.** Every file carries `[SERVER]`.
`ZUL.txt` has `ZUL Framework initialized with sandbox settings` and `Global Level: 30`, and three
`(Server Sync)` TRACE lines per start (P2, as predicted). The scenario lines of `ZUL_Server.txt`
and `ZUL_Shared.txt` are those of the checklist. No `[ZUL]` warning line in the console. The first
flush of the print hook came 9 to 11 s after `OnServerStarted`.

**Not answered.** Nothing. The question of the window was put to the owner: none appeared.

**Seen and not changed.** The eight noise lines that name `zul2` in every server start (7.1).
Avoiding them would take two folders inside the mod; that was not tried, because the engine logs
the same lines for every mod.

The cache dir of the spike, `.tmp/gate3-spike/cache` (21 MB), is left in place. It can be deleted.
