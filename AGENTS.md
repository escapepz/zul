# AGENTS.md — Project Zomboid Build 42 Lua modding

Rules for AI agents editing this mod. Target: **PZ Build 42** (verified against `escapepz/pz_vanilla_code_base` branch `42.23.0`, decompiled Java (Zomboid Decompiler v0.3.2) + vanilla Lua. All `file:line` refs are for 42.23.0, read again on 2026-12-26). Built with `pzstudio`.
**Do not use Build 41 knowledge.** If a claim is not in this file and you can't verify it in the vanilla code base, say it's unverified. Don't present it as fact.

Evidence tags used below:
- **[src]** read directly in the decompiled Java or vanilla Lua (path:line or class/method given from verified source extractions).
- **[obs]** seen at runtime in this user's mods; the code behind it (Kahlua internals) is not in the repo.
- **[inf]** inference / general advice.
- **[stub]** only seen in an Umbrella stub (signature, not behavior). Never treat it as truth.

---

## Development workflows

Nine skills under `.agents/skills/` carry the process of this repository: the phases, the
process skills to invoke, the gates and the stops. They are the DEVELOPMENT workflow of the
repository. A question of a mod author who uses the ZUL API is answered from the user
documents (`README.md`, `docs/QUICKSTART.md`, `docs/EXAMPLES.md`, `examples/`), not from a
skill. When a row below matches the request, that skill comes before a user-level process
skill of the same subject: invoke it first and follow its phases.

| The request | Skill | Not this one when |
|---|---|---|
| A bug, a regression, a failing test | `fix-bug` | The behavior has to change, or a design decision is open: `add-feature` |
| A feature, a change of behavior, a change of the public table of `ZUL` | `add-feature` | The behavior stays the same: `refactor` |
| A document of the repository | `write-docs` | Only the comments are in question: `comment-audit` |
| A review of a diff, a branch, the whole code or a task of a plan | `review-change` | A finding has to be applied: the workflow that holds the write lock |
| A release of the Workshop item | `prepare-release` | Only a document changed: `write-docs` |
| The game moved to a version | `game-update` | One API call has to be verified: the lookup protocol below |
| Another structure, the same behavior | `refactor` | The behavior changes: `add-feature` |
| The comments of a diff or of the whole code, reported | `comment-audit` | Code, not comments: `review-change` |
| The workflows against how they ran | `evolve` | One workflow has to run now: its own skill |

### Gates and stops

Shared by the workflows that change code.

- **Gate 1**: `TESTS/vendor/lua5.1/lua5.1.exe TESTS/run.lua`, then the same with `client`,
  `server` and `--strict`. A test added or removed changes `EXPECTED_TOTAL` in `TESTS/run.lua`
  and the count in `TESTS/TESTING.md`.
- **Gate 2**: `TESTS/run_gate2.cmd`.
- **Gate 3**: a rebuild with `pnpm build`, which cleans first, when anything under `zul2/`
  changed, then `pnpm test:gate3 --check`, then `pnpm test:gate3`. It starts a real dedicated
  server. The rebuild and the run are the controller's, never a subagent's. Required
  when the change is under `zul2/42/media/lua`, or touches the synchronization of a
  multiplayer game, the boot order, the print hook, or `TESTS/gate3`. Otherwise skipped, with
  the reason in the summary. One approval of the owner covers the server starts of a session;
  every start goes to the ledger.
- **The frozen copy**: after any command that can write a `mod.info`, and after a build,
  `git diff --stat v1 -- zul` prints nothing.
- **The comment check**: at the end of a workflow that changes code, invoke `comment-audit`
  over the diff and the files it touches. It reports. The workflow that holds the write lock
  applies what it confirmed, before the final gates.
- **STOP, the owner decides**: a design decision; the first server start of a session; the
  number of a release; a change made by `evolve`.
- **STOP, the end of a workflow**: the changes stay local. Push, pull request, merge and the
  upload to the Workshop are the owner's (section 9.3).

### The run line

The last phase of every workflow appends one JSON line to `.agents/runs.jsonl` (not tracked):
pointers and counts, never prose.

```
{"ts":"2026-12-20T18:40:00+07:00","workflow":"fix-bug","branch":"v2-dev","head":"c322d7e","ledger":null,"gates":{"g1":"pass","g2":"pass","g3":"skipped"},"fix_rounds":0,"owner_q":1,"subagents":1,"anomaly":null}
```

`ledger` is the progress file of the plan, or null. `gates` holds `pass`, `fail` or `skipped`
for each gate; the reason of a skip is in the summary. `fix_rounds`, `owner_q` and `subagents`
are counts. `anomaly` is null or one short phrase (a slip, a withdrawn ruling, a gate skipped,
a failure that repeated). A run in a temporary worktree appends to the copy of that worktree;
an audit names the copies it read.

### The shape of a workflow skill

For a new skill, and for a change made by `evolve`.

- Frontmatter `name` (the name of the folder) and `description`: when to use it, which skill
  for the neighbouring tasks, and that a question of a mod author who uses the ZUL API is not
  its task.
- A body under 65 lines, 80 at the very most, in numbered phases. A phase says what to do,
  which installed skill to invoke, which gate to pass and where to stop.
- Near the top, the return cue: after an invoked skill finishes, return to the next phase.
- At the place of temptation, one line that points at this file. No rule copied, and none
  stated more softly.
- At most two subagents at a time, and only on files that do not overlap. A subagent that stops
  on an error of the provider is resumed with its brief, not replaced; a new one is dispatched
  only after the failed one is closed.
- English only. Nothing personal or machine-specific (section 9.3), a machine name and a model
  provider included. No tool of the owner's setup is named; a skill is named by its name.

---

## Source lookup protocol (fail-closed, read before any lookup)

Goal: verify APIs with the fewest tokens. **Search for keywords first, then read only small line ranges. Never read a whole file.** (`LuaManager.java` is >10k lines and the `IsoPlayer` stub is >1.3k lines.)

### Sources and tools
| # | What | Where | Check | Status |
|---|---|---|---|---|
| 1 | **Umbrella** Lua stubs ([PZ-Umbrella/Umbrella](https://github.com/PZ-Umbrella/Umbrella), EmmyLua `---@meta`, auto-generated) | **`.libraries/` is the Umbrella root** (a git submodule of the project, pinned at release tag `42.23.0`, the build of the vanilla source this file cites; in a new clone or worktree run `git submodule update --init --depth 1` once) | `test -f .libraries/library/events.lua` | required |
| 2a | **Decompiled source** `pz_vanilla_code_base` (Java + vanilla Lua) | outside the project. **Ask the user for its location and for read permission.** | `test -f "$V/java/zombie/Lua/LuaManager.java"` | preferred |
| 2b | **Game's vanilla Lua only** | the game install's `media/lua` (default on Windows 10: `C:\Program Files (x86)\Steam\steamapps\common\ProjectZomboid\media\lua`; Steam libraries can live elsewhere). **Ask the user to confirm the path and grant read permission.** | `test -d "$G/shared" && test -d "$G/client" && test -d "$G/server"` | fallback when the user has no decompiled source |
| 3 | **ripgrep** `rg` | on `PATH` | `command -v rg` | required |
| 4 | **ast-grep skills** `ast-grep` and `ast-grep-outline` (official: [ast-grep/agent-skill](https://github.com/ast-grep/agent-skill)), plus the `ast-grep` CLI they use | enabled in your agent | the skills are in your skill list and `command -v ast-grep` works | required |

Variables used below: `U=.libraries/library`, `V=<pz_vanilla_code_base path the user gave you>`, `G=<game media/lua path the user gave you>`.

### Fail-closed rules
- Run the checks at the start of the session. Stop immediately and tell the user exactly what is missing (the item plus the path or command you checked) if:
  - #1 Umbrella is missing (in a fresh checkout an empty `.libraries/` means that the submodule was not initialized: the user runs `git submodule update --init --depth 1` in the root, a session does not), **or**
  - neither #2a nor #2b is available (the user gave no path or no permission, or the check fails), **or**
  - #3 `rg` is missing, **or**
  - #4 is missing. In that case ask the user to install or enable the `ast-grep` / `ast-grep-outline` skills.

  While stopped, make no API claims and write no code that depends on an unverified API.
- **Ask for #2a first.** Only if the user says they don't have the decompiled source, ask for #2b. Never guess, scan drives, or search for these folders yourself.
- **Read scope = the project root plus the exact paths the user granted.** Nothing else: no home dir, no `~/Zomboid`, no other repos, no other folders in the game install.
- **Use only the tools listed above.** No fallback to tools that aren't set up (`find`/`grep` over huge trees, downloading stubs, web search), and don't install anything yourself.
- If Umbrella and the source are on **different game versions**, say so in your report. When they disagree, the source wins.

### Evidence depends on what you have
| Mode | Lua behavior | Java behavior (exposure, method logic, side checks, network types) |
|---|---|---|
| **A**: #1 + #2a | **[src]** from `$V/lua` | **[src]** from `$V/java` |
| **B**: #1 + #2b (no decompiled Java) | **[src]** from `$G` | **[stub] only.** An Umbrella Java stub shows that a signature exists. It is **not** proof of behavior, side (client/server), or that a call works. Never claim a Java stub is truth. Say "per Umbrella stub, unverified in Java source" and tell the user that confirming it needs the decompiled source or an in-game test. |

### Lookup order
1. **Umbrella first (keywords / signatures, cheap).** The stubs give you names, parameters, types, and event callback arguments, but **not behavior**.
   - Layout under `$U`: `java/<package path>/<Class>.lua` (one Java class per file: `---@class X: Parent`, `function __X:method(args) end`), `java/__global.lua` (Java global functions), `events.lua` (`Events.X = { Add, Remove }` plus `---@alias Callback_X fun(...)`), `lua/{client,server,shared}/` (vanilla Lua modules), `lua/__kahlua.lua` (Kahlua stdlib extras: `table.wipe`, `table.isempty`, `string.split`, `string.trim`, …).
   - If a name isn't in Umbrella, assume it doesn't exist until the source proves otherwise.
2. **Then the source (logic / authority).** Read the function body, the side checks (`GameServer.server`, `GameClient.client`), and exposure (`setExposed`, `@HiddenFromLua`). Use `$V` in Mode A. In Mode B, use `$G` for Lua only. Cite `path:line` from the **source**, never from a stub.
3. **Read only the range you found** (e.g. `sed -n 'A,Bp' file`). Don't `cat` the file.

### ripgrep recipes (verified on Umbrella 42.23.0 + vanilla 42.23.0 on 2026-12-26)
> **Gotcha:** `.libraries/` is a nested git repository: ripgrep does not apply the project's `.gitignore` inside it, and on Windows its dot name does not hide it, so `rg` run from the project root **also searches the stubs**. Pass the path explicitly when you want the stubs (`rg … .libraries/library`), and add `-g '!.libraries'` when you search the project. Don't use `-uu` on the root, because that also scans `.git` and everything else. Quote `$V`/`$G` because Windows paths contain spaces.
```bash
U=.libraries/library
# Umbrella: global function / class file / method list (outline) / event signature
rg -n '^function sendClientCommand\(' $U/java/__global.lua
rg --files -g 'IsoObject.lua' $U/java
rg -n '^function __IsoObject:(getModData|hasModData|transmitModData)\(' $U/java/zombie/iso/IsoObject.lua
rg -n 'Callback_OnClientCommand|^Events\.OnClientCommand = ' $U/events.lua
# Mode A only: Java global, exposure, event registration/trigger
rg -n '@LuaMethod\(name = "sendClientCommand"' "$V/java/zombie/Lua/LuaManager.java"
rg -n 'setExposed\(IsoDeadBody\.class\)' "$V/java/zombie/Lua/LuaManager.java"
rg -n 'AddEvent\("OnClientCommand"\)|triggerEvent\("OnClientCommand"' "$V/java"
# Vanilla Lua usage. L="$V/lua" (Mode A) or L="$G" (Mode B); both contain client/ server/ shared/
rg -n 'Events\.OnClientCommand\.Add' "$L"
rg -n '^function ISBaseTimedAction[:.]' "$L/shared/TimedActions/ISBaseTimedAction.lua"
```
Useful flags: `-l` (files only), `-c` (count), `-m N` (stop after N), `-g '*.lua'`, `-w`, `-F` (literal).

### ast-grep
For structural search (whole function or method bodies, call sites, overloads), use the **`ast-grep`** skill. For a cheap structural map of a file before you read it, use the **`ast-grep-outline`** skill. Follow those skills for syntax. Point them only at `$U`, `$V`, or `$G`.
- Vanilla Lua defines functions in two styles: `function X:f()` and `X.f = function(...)` (e.g. `ClientCommands.OnClientCommand`, `lua/server/ClientCommands.lua:1336`). A structural query for one style misses the other, so search for both.

---

## 0. Golden rules (read first)

1. **Verify before calling** (lookup order and fail-closed rules: *Source lookup protocol* above). Before you use any Java method from Lua, check that (a) the class is in `LuaManager.Exposer.exposeAll()` (`java/zombie/Lua/LuaManager.java` ~1795–2828) and (b) the method is `public` and has no `@HiddenFromLua`. Copy the exact name and arity from the Java source.
2. **Vanilla Lua is the reference implementation.** Before you write a pattern, grep `lua/{client,server,shared}` for how vanilla does it.
3. **Never block the main thread.** Lua runs synchronously inside the game loop (see §4).
4. **Assume MP.** Every feature has to work in SP, on a MP client, and on a dedicated server. Decide which side owns each piece of state *before* you write code.
5. **No hot code that allocates or calls Java when it doesn't need to.** Cache, throttle, and prefer event hooks over polling.

---

## 1. Mod folder layout & Load order (B42)

### 1.1 Runtime mod layout (Game Engine)
```
<ModRoot>/                    # e.g. Zomboid/Workshop/<Item>/Contents/mods/<ModName>/
  common/                     # version-independent files (optional)
    media/...
  42/                         # version folder (B42). Also allowed: "42.0", "42.12", ...
    mod.info
    poster.png
    media/
      lua/
        shared/               # loaded first
        client/               # loaded second
        server/               # loaded at world load (see below)
      sandbox-options.txt
      scripts/ ...
```

### 1.2 `pzstudio` workspace layout & project files
In this repository (`?` is the root of the codebase):
- `?/{mod_id}/common/media/lua/shared/translate/en` — translations (`getText("Key")`).
- `?/{mod_id}/42/media/lua/shared/{mod_id}/` — shared code (runs on both client and server).
- `?/{mod_id}/42/media/lua/server/{mod_id}/` — server code (entry point SHOULD start with `_server_init.lua`).
- `?/{mod_id}/42/media/lua/client/{mod_id}/` — client code (entry point SHOULD start with `_client_init.lua`).
- `?/{mod_id}/workshop/content/` — Steam Workshop files.
- `.libraries/` — Umbrella stubs, a git submodule pinned at a release tag (loaded via EmmyLua `library`; in a new clone or worktree run `git submodule update --init --depth 1` once).
- `.template-mod/`, `.template-language/` — templates of `pzstudio`, not in git; `.agents/skills/` — the development workflows (the section "Development workflows").
- `project.json` — `pzstudio` config; `.emmyrc.json` — EmmyLua analyzer (Lua 5.1, `requirePattern` for `shared`/`client`/`server`).

### 1.3 Verified engine discovery & file loading [src]
- A mod is detected when `common/mod.info` **or** `<versionDir>/mod.info` exists. [src] `ZomboidFileSystem.java:509`
- The version dir is the folder whose name parses (`"42"` → 42000, `"42.12"` → 42012) to the **highest version ≤ the running game version**, with a floor of `42.0`. [src] `ZomboidFileSystem.getModVersionDirName` :481-496, `getGameVersionIntFromName` :587-599; `Core.java:158` (`breakModGameVersion = new GameVersion(42, 0, 0, "")`; 42.21.0 held that floor in a constant of `ChooseGameInfo.java`)
- For each `lua/<sub>`, files load from **`common/` first, then the version dir**. Vanilla files load first, sorted case-insensitively. After that comes each mod in mod-list order, with each mod's files sorted case-insensitively. Paths are stored as **lowercased relative paths** (`media/lua/client/foo.lua`) and resolved through `ZomboidFileSystem.activeFileMap`. Each relative path runs **once** (`HashSet done`). A mod file at the **same relative path as a vanilla (or other mod) file replaces it** (case-insensitive), so **never replace vanilla files** — pick unique paths like `media/lua/client/{mod_id}/...` and hook via `Events`. [src] `LuaManager.LoadDirBase` :1128-1213, `searchFolders` :1244-1257, `ZomboidFileSystem.getAbsolutePath` :386-388
- `mod.info` keys parsed: `id=`, `name=`, `poster=`, `description=`, `require=` (comma list), `pack=`, `tiledef=`, `versionMin=`, `versionMax=`, `url=`, `modversion=`, `author=`, `icon=`, `category=`, `incompatible=`, `loadModAfter=`, `loadModBefore=`, and `renamedFromId=` (new in 42.23.0: an old id of the mod). [src] `ChooseGameInfo.java:293-426`. **Note:** most keys use `inputLine.contains("key=")`. Don't put a line like `description=... require=...` in there, because it may match the wrong key.
- `sandbox-options.txt` is read from the version dir, falling back to `common/`. [src] `sandbox/CustomSandboxOptions.java:32-36`

### 1.4 Load order per environment [src]
| Environment | shared | client | server |
|---|---|---|---|
| Main menu / SP boot | `Core.java:3598`, `GameWindow.java:984` → `LoadDirBase()` = shared + client | ✔ | — |
| Entering a world (SP **and** MP client) | already loaded | already loaded | `GameLoadingState.java:148` → `LoadDirBase("server")` (**unconditional**) |
| Dedicated server (`GameServer.doMinimumInit`) | `GameServer.java:1479` (`LoadDirBase("shared")`) | `:1480` (`LoadDirBase("client", true)` — `onlyChecksum = true`, **not executed**) | `:1481` (`LoadDirBase("server")`) |

Consequences:
- **Effective execution order is `shared → client → server` on Client/SP, and `shared → server` on Dedicated Server** (`client` is only scanned for checksum validation on the server).
- **`media/lua/server/*` also runs on MP clients.** Vanilla server files start with `if isClient() then return end` (e.g. `lua/server/ClientCommands.lua:1`; 31 server files start with it on 42.23.0). Use the same guard for server-authoritative code.
- **`media/lua/client/*` does not run on a dedicated server.** Don't put anything the server needs there.
- In SP, client and server code share **one Lua state**, and both `isClient()` and `isServer()` are `false`. [src] `LuaManager.java:4073-4091` (`isServer = GameServer.server`, `isClient = GameClient.client`, `isMultiplayer = client || server`)

**A second load of `shared` and `client` always comes with a new Lua state [src].** Each of the three callers of the no-argument `LoadDirBase()` calls `LuaManager.init()` first: the boot (`GameWindow.java:981`, then `:984`); `Core.ResetLua(activeMods, reason)` (`Core.java:3521-3614`: `init()` at `:3559`, `LoadDirBase()` at `:3598`; it is called from `ConnectToServerState.java:126` when a client connects, and from `Core.CheckDelayResetLua` (`Core.java:3621-3627`) after the mod list or the options changed); and `IngameState.exit()` (`IngameState.java:799`: `init()` at `:1002`, `LoadDirBase()` at `:1071`), the end of the in-game state. `init()` (`LuaManager.java:1072-1122`) builds a new environment and registers the events again: the files of `shared` and `client` run again in it, and what a mod changed at run time is gone. `OnGameBoot` fires after each of the three loads (`GameWindow.java:658`, `Core.java:3611`, `IngameState.java:1078`); `ResetLua` also fires `OnMainMenuEnter` and `OnResetLua(reason)` (`Core.java:3612-3613`). Inside one Lua state a file of these folders runs once: `done` is a local of `LoadDirBase` (`LuaManager.java:1189`), and no caller loads a folder twice without `init()` first. A dedicated server calls `init()` once, before its loads (`GameServer.java:1427`).

### 1.5 Side detection cheat-sheet
```lua
local SP          = not isClient() and not isServer()
local MP_CLIENT   = isClient()
local MP_SERVER   = isServer()            -- dedicated or the hosting process
local AUTHORITY   = not isClient()        -- SP or server: may mutate world state
```
42.23.0 adds the global `isServerSoftReset()`: `GameServer.server && GameServer.softReset` (`LuaManager.java:4078-4081`). A mod that keeps state across a soft reset reads it where it reads `isServer()`.

### 1.6 `require` and how `LuaManager.paths` grows [src]
- Each `LoadDirBase(sub)` call adds `"media/lua/" + sub + "/"` to `LuaManager.paths` before loading files from that directory:
  - While loading `shared`: `paths` contains `shared/`.
  - While loading `client`: `paths` contains `shared/`, `client/`.
  - While loading `server`: `paths` contains `shared/`, `client/`, `server/`.
- `require "Foo/Bar"` is a custom Java `@LuaMethod` (`LuaManager.GlobalObject.require`) that searches `LuaManager.paths` (only the paths registered so far), appends `.lua`, and runs the file **once** (tracked in Java-side `LuaManager.loaded`, not `package.loaded`). Later calls return the cached first return value. A recursive require logs `recursive require()` and returns `nil`. [src] `LuaManager.java:5085-5103`, `RunLua` :1321-1483
- **Top-level `require` constraints by directory:**
  - `shared/` can only require `shared/` at load time.
  - `client/` can require `shared/` and `client/` at load time (`client/` **cannot** require `server/` at boot because `server/` isn't in `paths` yet).
  - `server/` can require `shared/` and `server/`. (**Dedicated server caveat:** `client/` is in `paths` when `server/` loads, so if `server/` requires a `client/` file, it will find and execute it on the dedicated server! Never require `client/` from `server/`).
- A failed require **does not throw**. It logs `require("x") failed` and returns `nil`. Always check the result if you depend on it.
- **Module return vs Vanilla globals:** For your own modules, use `local M = {}; ...; return M` — this keeps state out of globals and works with `require`'s return cache. Note that vanilla modules (`require "ISBaseObject"`, `require "TimedActions/ISBaseTimedAction"`, `require "ISUI/ISPanelJoypad"`) usually don't return a table; instead they register a global table (`ISBaseObject`, `luautils`, etc.).

---

## 2. Kahlua2 exposure rules

### What is reachable from Lua
- **Global functions**: every `@LuaMethod(name="x", global=true)` in `LuaManager.GlobalObject` (e.g. `getPlayer`, `getSpecificPlayer`, `getCell`, `getGameTime`, `getSandboxOptions`, `instanceItem`, `sendClientCommand`, `sendServerCommand`, `triggerEvent`, `getTimestampMs`, `ZombRand`, `getModFileReader/Writer`, `instanceof`, `typeof`). Grep `@LuaMethod(name = "` in `LuaManager.java` to check.
- **Classes**: only those registered with `setExposed(X.class)` in `Exposer.exposeAll()` [src] `LuaManager.java:1795+`. Exposed classes are also globals by simple name (e.g. `ArrayList.new()`, `IsoDirections.N`, `Keyboard.KEY_ESCAPE`, `LuaEventManager.AddEvent`).
  - **Debug-only classes [src]:** `Field.class`, `Method.class`, and `Coroutine.class` are only exposed inside `if (Core.debug) { ... }` (`LuaManager.java:2782-2785`). In normal (non-debug) gameplay, you cannot use Java reflection or inspect `Coroutine` objects from Lua.
- Objects of **unexposed** classes are opaque userdata. Calling a method on them fails. Seen in practice [obs]: JOML `Matrix4f`, `ModelInstance`, `AnimatedModel`, `AdvancedAnimator`.
- `@HiddenFromLua` (on methods/fields) hides individual members. [src] `java/zombie/HiddenFromLua.java`

### Methods vs fields
- **Instance methods**: use `obj:method(args)` (colon). Overloads are picked by argument count/type, so pass exactly what the Java signature expects.
- **Instance fields: assume NOT readable or writable.** [obs] `model.scale` → `nil`, `IsoSprite.def` → fails. Use the getter/setter. If there's no public getter, the data isn't reachable from Lua.
- **Static fields / enum constants are readable** (vanilla does `Keyboard.KEY_ESCAPE`, `IsoDirections.N`). [src] `lua/client/ISUI/SpeedControlsHandler.lua:16`, `ISInventoryPage.lua:1655`
  - [obs] They behave like a value snapshot. `GameTime.instance` from Lua was stale. For singletons, always call the accessor (`getGameTime()`, `getCore()`, `getWorld()`, `getCell()`), never the `X.instance` field.
- `private` and package-private methods are not callable.

### Type conversions [src]
- Lua numbers are `Double`. Converters coerce them to `int/long/float` for Java parameters. [src] `KahluaNumberConverter.java`. Integers you get back are doubles in Lua, so use `math.floor` when you need an integer key.
- Java arrays → **1-based** Lua tables. [src] `KahluaArrayConverter.java:33` (`rawset(i + 1, ...)`)
- Java `List/ArrayList` stay Java objects and are **0-based**: `for i = 0, list:size() - 1 do local x = list:get(i) end` (62 such loops in the vanilla Lua of 42.23.0).
- Java `null` ↔ Lua `nil`.
- `instanceof(obj, "IsoPlayer")` works on exposed class simple names plus `LuaClosure`, `LuaJavaInvoker`, `KahluaTableImpl` and `PZNetKahluaTableImpl`. [src] `LuaManager.java:3025-3040`
- `typeof(x)` returns the Java/Lua type, or `t.Type` for tables that have a string `Type` (the `ISBaseObject:derive` convention). [src] `LuaManager.java:3042+`, `lua/shared/ISBaseObject.lua:9-16`

### Before writing any Java call, check:
```
grep -n "setExposed(<Class>.class)" java/zombie/Lua/LuaManager.java
grep -n "public .* <method>(" java/zombie/**/<Class>.java
grep -rn "<method>(" lua/            # how vanilla calls it
```

---

## 3. Lua 5.1 on Kahlua2: language, limitations & stdlib rules

Kahlua2 is a Lua 5.1 VM on the JVM. Rules:

### Language & Unavailable Standard Features [src]
- **Lua 5.1 syntax only.** No `goto`/labels (5.2), no integer division `//`, no bitwise operators `& | ~ << >>`, no `_ENV`, no `table.pack`/`table.unpack` (use global `unpack`), no `utf8` lib. Vanilla has zero real `goto` uses (`lua/server/metazones/metazoneHandler.lua:92` jokes about it). [src grep]
- **Unavailable Lua 5.1 libraries/functions in Kahlua2 [src]:**
  - **No `package.*` library:** `package.path`, `package.cpath`, `package.loaded`, `package.loaders`, and `package.seeall` do not exist.
  - **No C/native modules:** JVM-based; cannot load `.dll`/`.so` modules.
  - **No `dofile`, `module()`, `setfenv`, `getfenv`:** Zero matches across vanilla Lua; use `require` instead.
  - **No standard `debug.*` library:** `debug.getinfo`, `debug.sethook`, `debug.getlocal` do not exist. PZ provides Java-side functions like `getLuaStackTrace()`, `getCurrentCoroutine()`, `getLocalVarCount()`, `getLocalVarName()` (most introspection is only meaningful when `Core.debug` is `true`).
- Use **`local` everywhere**. All files share one global env (`LuaManager.env`), so a global named `Utils` in your mod collides with every other mod.
- Prefix everything that has to be global: `MyMod = MyMod or {}`.
- `#t` is only reliable on sequences without holes. For maps, keep your own count.

### Stdlib: what vanilla actually uses (so it's safe) [src grep over `lua/`, occurrences of `name(` in 42.23.0]
| Use freely | Count in vanilla |
|---|---|
| `table.insert` / `table.remove` / `table.sort` / `table.concat` | 2065 / 60 / 117 / 6 |
| `table.wipe(t)` (Kahlua extension: clears a table in place) | 75 |
| `string.format` with `%s %d %.Nf %02d` | 220 |
| `string.sub/gsub/match/find/lower/rep`, `:split()`, `string.trim` | ~many |
| `tostring`, `tonumber`, `pairs`, `ipairs`, `unpack`, `select`, `setmetatable` | many |
| `math.floor`, `math.fmod`, `math.min/max/abs` | many |

**Correction to a common belief:** Kahlua **does** have the `table` library. `table.insert` is the most-used stdlib call in vanilla. What it lacks are 5.2+ additions.

Avoid or replace:
| Don't | Use instead | Why |
|---|---|---|
| `math.random` | `ZombRand(n)` / `ZombRand(min,max)` / `ZombRandFloat(a,b)`, and `ZombRandBetween(min,max)` (42.23.0: the same as `ZombRand(min,max)`) [src `LuaManager.java:6050-6093`] | 0 vanilla uses of `math.random`; ZombRand is the game RNG |
| `os.time` / `os.clock` / `os.*` | `getTimestampMs()`, `getTimestamp()`, `getTimeInMillis()` [src `LuaManager.java:7765-7773`, `:3812`]; game time via `getGameTime()` | No `os.execute`/`os.remove`; `os.*` is effectively unused (1 `os.date` in vanilla) |
| `io.*` | `getModFileReader(modId, path, create)`, `getFileReader/Writer` (Zomboid cache dir), `getFileInput/Output` [src `LuaManager.java:5189-5866`; `getModFileWriter`, which 42.21.0 had, is gone in 42.23.0] | `io.*` does not exist; Java I/O helpers are sandboxed |
| `coroutine.*` | state machines across ticks (see §4) | 0 vanilla uses; `Coroutine` class is debug-only |
| `pcall` around everything | use it targeted (see §7) | errors are already isolated per event callback |
| `loadstring` | direct function references | Not a Lua global on 42.23.0 as far as the decompiled source and the Umbrella stubs show (`LuaManager.java` has no `@LuaMethod` of that name, and the stubs have none); 0 vanilla uses in 42.23.0 (42.19.0 still had 8 in legacy context-menu glue). Not proven for the base library of the VM, which the decompiled source does not hold: unverified |

**File I/O traps [src]:**
- All file I/O helpers enforce a `hasRelativePath` check that **blocks `..` path traversal**, preventing escape from the sandboxed cache or mod directories.
- `getModFileReader` reads from the **version dir, then falls back to `common/`** [src `LuaManager.java:5251-5257`]. 42.23.0 has no `getModFileWriter` any more (42.21.0 had it, writing to **`common/`**): a mod that kept a file with it needs another store, for example `getFileWriter` (the cache dir).

### Performance rules (Kahlua is an interpreter on the JVM)
These are [inf] backed by structure: each Java call goes through the exposer/converter layer (argument conversion, overload resolution). Lua table access does not.
1. **Cache Java results inside one function call.** Example: `local player = getPlayer(); local sq = player:getCurrentSquare()`. Don't chain `getPlayer():getX()` five times. Always guard nullable API calls (`if player then ... end`).
2. **Cache globals and library functions as upvalues at file top**: `local floor, insert = math.floor, table.insert`. Lookup cost goes from global-table lookup to upvalue access. Don't do this for vanilla/other-mod Lua functions (see *Localizing functions* below).
3. **Cache static data across calls** (script items, translations, sprite names, parsed configs). Recompute only when it changes.
   - **Do NOT cache world objects across ticks** (`IsoGridSquare`, `IsoObject`, `IsoZombie`, `InventoryItem`, `IsoPlayer`). Chunks unload, zombies get recycled, items move. Store coordinates/IDs and resolve again, and nil-check.
   - **Do NOT cache the `SandboxVars` table at file load.** The engine replaces the global with `rawset("SandboxVars", …)` on load. [src] `SandboxOptions.java:833-875`. Read `SandboxVars.MyMod.X` when you need it, or refresh in `OnGameStart`/`OnInitGlobalModData`.
4. **Avoid allocating in hot paths** (`{}` literals, string concatenation, closures inside `OnTick`/`OnPlayerUpdate`/`OnZombieUpdate`). Reuse a module-level table and clear it with `table.wipe(t)` (see *Tables on Kahlua2* below).
5. **Build strings with `table.concat`** when looping, not `s = s .. x`.
6. **Loops (`while`/`repeat`/`for`) are fine when bounded.** The problem is *unbounded* loops: there is no instruction limit or watchdog in the call path, and the game thread waits for your Lua to return (§4). So:
   - every `while` needs a guaranteed exit, plus a hard iteration cap for anything driven by data: `local guard = 0; while cond and guard < 10000 do guard = guard + 1 ... end`.
   - never spin-wait for a state change (`while not ready do end` freezes the game forever). Use an event or a tick-based state machine instead.
   - big jobs (scanning thousands of squares, all items in a container tree) get **spread over ticks** with a cursor (§4).
7. Prefer numeric `for i = 1, n` over `ipairs` in hot loops, and `ipairs` over `pairs` for arrays [inf, general Lua 5.1].

### Tables on Kahlua2: reuse, "rehash", localizing functions

**How a table is stored [src].** A Kahlua table is a Java object that wraps a `java.util.Map`. You can see this because Java code reads `KahluaTableImpl.delegate` directly (`LuaManager.java:10329`, `vehicles/VehicleType.java:52`, `text/templating/ReplaceProviderLua.java:69`). The networked variant `PZNetKahluaTableImpl` wraps a `LinkedHashMap` (`LuaManager.java:3015`). The source for `KahluaTableImpl` and `platform.newTable()` is **not** in the repo. The points below come from `network/PZNetKahluaTableImpl.java`, which follows the same contract. Treat them as [src] for that class and [inf] for normal tables.
- **There is no array part.** Integer keys are converted to `Double` (`rawset(int)` → `KahluaUtil.toDouble`, :192-194) and hashed like any other key. `t[1]` and `t[1.0]` are the same key.
- **`#t` is O(log n), not O(1).** `len()` = `KahluaUtil.len(this, 0, 2*size)` (:218-220), a binary search made of map lookups. That means `table.insert(t, v)` and `t[#t+1] = v` both pay that cost on every append. In hot loops, keep your own counter: `n = n + 1; t[n] = v`.
- **Assigning `nil` removes the key** (`rawset`: `value == null` → `delegate.remove`, :135-150). If you leave holes in an "array", `#t` becomes unreliable, the same as in Lua 5.1.
- **`pairs()` allocates.** The iterator copies `keySet().toArray()` before it walks the table (:224). Don't call `pairs` on a large table every tick.

**Table "rehash": don't port PUC-Lua tricks [src+inf].** PUC-Lua 5.1 advice like "pre-size with `{nil,nil,nil}` / `{true,true,true}`" or "avoid array/hash part rehash" doesn't apply here, because there is no array/hash split. A `nil` store is a `remove`, so it can't reserve slots. Growth and resize are handled by the Java `Map`, and Lua has no API to pre-size it. What you can actually control is **how many tables you create and how often you grow them from empty.** Reusing a table keeps the map's capacity it already grew to, so it skips both the allocation and the regrow.

**Table reuse [src].**
- `table.wipe(t)` clears in place (`wipe()` → `delegate.clear()`, :268). The object stays the same, so references to it stay valid. Java code reuses tables the same way (`copyTable(to, from)` calls `to.wipe()`, `LuaManager.java:1696-1700`). Vanilla wipes per-refresh buffers instead of allocating new ones (`ISUI/ISInventoryPage.lua:1554,1642,1665`, `ISUI/ISInventoryPaneContextMenu.lua:123`).
  ```lua
  local scratch = {}                    -- module-level, private
  local function nearbyZombies(list)    -- list: java ArrayList
      table.wipe(scratch)
      local n = 0
      for i = 0, list:size() - 1 do
          local z = list:get(i)
          if z:isAlive() then n = n + 1; scratch[n] = z end
      end
      return scratch, n                 -- caller must NOT keep it past this tick
  end
  ```
- **Aliasing trap.** You can only reuse a scratch table if nothing else keeps a reference to it. Never store it, never put it in `getModData()`, never return it to code you don't own, and never send it in a command after you've changed it. Don't wipe tables you didn't create either: wiping a `getModData()` or `ModData.getOrCreate()` table deletes persisted data, and wiping a vanilla table breaks vanilla.
- If a buffer once grew huge (say a one-off 100k-entry scan), replace it with `{}` afterwards. `clear()` keeps the large capacity, and clearing a big Java map costs time proportional to its capacity [inf: `java.util.HashMap`].
- For per-frame objects (vectors, small records), use a small free-list pool instead of `{}` in `OnTick`/`OnPlayerUpdate`/`OnZombieUpdate`.
- **Sorting.** `table.sort` works. There is also a Java global, `timSort(t, cmp)`: a stable `Arrays.sort` over `delegate.values()` that writes the result back to `1..n` (`LuaManager.java:10324-10336`, used at `ISUI/ISInventoryPane.lua:600,613`). Constraints [src `LuaManager.java:10591-10605`, `TimSortComparator.compare`]:
  - Only use it on **pure arrays**. Values under non-integer keys get mixed in and rewritten.
  - The comparator is `cmp(a,b) == true → -1, else → 1`, and it returns `0` only when `a` equals `b` (`Objects.equals`). For two distinct elements that tie, it returns `1` in both directions. That breaks the Java comparator contract, and `Arrays.sort` may then throw `Comparison method violates its general contract` [inf: JDK behavior]. **Give it a strict ordering with a tie-break** (e.g. item ID).
  - `cmp` runs through `pcallBoolean`, so if it throws, the result counts as "false" and you get no visible error.

**Localizing functions.** Globals live in the `LuaManager.env` table. Each read of a global is a map lookup by string key, while locals and upvalues aren't [src: `env.rawget(...)` used throughout `LuaManager`; VM internals are inf].
- **Do localize** stdlib and Java globals at file top. Their values don't change during the session:
  ```lua
  local floor, min, max, abs = math.floor, math.min, math.max, math.abs
  local insert, concat, wipe = table.insert, table.concat, table.wipe
  local pairs, ipairs, type, tostring = pairs, ipairs, type, tostring
  local ZombRand, getTimestampMs, instanceof, getPlayer = ZombRand, getTimestampMs, instanceof, getPlayer
  ```
- **Do keep your own functions `local`** and define them at file level. Defining a `function` inside a hot handler creates a new closure on every call.
- **Do cache Java *results*** for the duration of a call: `local objs = sq:getObjects(); local n = objs:size()`. **Don't cache Java *method refs*** (`local get = list.get`). Field lookup on userdata does return a callable [obs], but it saves little, and overloaded or subclass methods make it fragile.
- **Don't localize patchable Lua functions.** That means vanilla Lua functions and tables (`ISTimedActionQueue.add`, `ISInventoryPaneContextMenu.*`, `ISBaseTimedAction`, …) and other mods' APIs. A local captures the value at the moment your file loads. If another mod wraps the function later, or you hot-reload it yourself, your code keeps calling the old version and skips those wrappers. Look them up through the table at call time. Only capture the original when **you** are the one wrapping it (§5.1).
- **Load order:** a Lua global from another file may still be `nil` when your file runs (§1). `require` it first, or resolve it lazily. Java globals are always there.

---

## 4. Events vs OnTick

### How events work [src `java/zombie/Lua/Event.java`, `LuaEventManager.java`]
- `Events.X.Add(fn)` appends a **LuaClosure** to an `ArrayList`. Anything that isn't a Lua function is silently ignored. **Duplicates are not deduped.** If `Add` runs twice with the same function, it fires twice. Guard with a flag or `Remove` before `Add`.
- While a file loads with `rewriteEvents=true` (that's what `reloadLuaFile` does), `Events.X.Add/Remove` are **no-ops**. The **old** closure stays registered, so your edited handler code won't run after a hot reload. Register thin trampolines so the reload takes effect: `Events.OnTick.Add(function(...) return MyMod.onTick(...) end)`. [src] `Event.java` Add/Remove `if (LuaCompiler.rewriteEvents) return 0`, `LuaManager.java:1441,1481`
- `Events.X.Remove(fn)` removes by **identity**. Keep a reference to the exact function; an inline anonymous function can't be removed.
- Removing yourself while the event is running is safe (the loop adjusts its index).
- Each callback runs in its **own protected call**. An error is logged and the next callback still runs. Your error won't break other mods, but your handler fails every time it fires and spams the log.
- Events fired from a non-main thread are queued and run on the main thread later.
- `triggerEvent("Name", ...)` (Lua global) and `LuaEventManager.AddEvent("MyMod_OnThing")` let you define custom events (vanilla does this in `lua/client/Foraging/ISSearchManager.lua:34`). Prefix custom event names with your mod id.
- A misspelled `Events.OnTikc.Add` → `attempt to index nil`. Event names are case-sensitive. The full list (263 names in 42.23.0, including the newer `OnTileObjectAdded` and `LogLevelPerk`) is the `AddEvent("...")` calls at `LuaEventManager.java:578-840`.
- Debug option `SlowLuaEvents` logs `SLOW Lua event callback <file> <ms>` for callbacks over 250 ms. [src] `Event.java:32-45`, `DebugOptions.java:424`

### Tick events [src]
| Event | Fires | Args |
|---|---|---|
| `OnTick` | every game-loop update while **not paused** (`IngameState.java:1646-1647`: `onTick`, which `updateInternal` at `:1328` calls). On a dedicated server too (server runs `state.update()` at `GameServer.java:1061`, lockFPS 10). Server pauses if empty + `PauseEmpty`. | `numberTicks` (double) |
| `OnTickEvenPaused` | also while paused (`IngameState.java:1338`, `GameWindow.java:363`) | `numberTicks` |
| `OnRenderTick` / `OnPostRender` / `OnPreUIDraw` / `OnPostUIDraw` | per rendered frame, **client only** | — |
| `OnPlayerUpdate` | per `IsoPlayer.update` (`IsoPlayer.java:2321`). On an MP client, only for local players. | `player` |
| `OnZombieUpdate` | **per zombie per update** (`IsoZombie.java:3365`), which can mean hundreds of calls per tick | `zombie` |
| `EveryOneMinute` / `EveryTenMinutes` / `EveryHours` / `EveryDays` | **in-game** time boundaries from `GameTime.update` (`GameTime.java:697-751`; `EveryDays` is fired from `advanceOneDay()`). They scale with game speed. | — |

There is **no `OnGameTimeUpdate` event** in B42. Don't invent event names. Grep `AddEvent("` before you use one.

### Choosing the hook
1. **A specific event exists → use it.** Some common ones: `OnGameBoot` (earliest hook, definitions), `OnInitGlobalModData(isNewGame)` (global moddata), `OnGameStart` / `OnLoad` (after world is ready; register key bindings or world-dependent listeners here), `OnCreatePlayer(playerIndex, player)`, `OnServerStarted`, `OnClientCommand`, `OnServerCommand`, `OnFillWorldObjectContextMenu`, `OnFillInventoryObjectContextMenu`, `OnWeaponHitCharacter`, `OnZombieDead`, `OnPlayerDeath`, `OnContainerUpdate`, `OnObjectAdded`, `LoadGridsquare`, `OnKeyPressed`, `OnEquipPrimary`, `OnClothingUpdated`.
2. **Game-time logic** (hunger, crops, timers measured in game minutes) → `EveryOneMinute`/`EveryTenMinutes`, not OnTick with a counter.
3. **Real-time logic** → `OnTick` throttled with `getTimestampMs()`:
   ```lua
   local NEXT_MS, INTERVAL = 0, 500
   local function onTick()
       local now = getTimestampMs()
       if now < NEXT_MS then return end
       NEXT_MS = now + INTERVAL
       -- work
   end
   Events.OnTick.Add(onTick)
   ```
4. **One-shot / temporary work** → add the handler, then `Events.OnTick.Remove(self)` when done (5 vanilla files call `Events.OnTick.Remove`, e.g. `lua/client/ISUI/ISButtonPrompt.lua:241`).
5. **Large jobs** → a cursor-based batch per tick:
   ```lua
   local queue, cursor, BATCH = {}, 1, 200
   local function step()
       local last = math.min(cursor + BATCH - 1, #queue)
       for i = cursor, last do process(queue[i]) end
       cursor = last + 1
       if cursor > #queue then table.wipe(queue); cursor = 1; Events.OnTick.Remove(step) end
   end
   ```
6. **`OnZombieUpdate` / `OnPlayerUpdate`**: put the cheapest early-out first (`if not zombie:getModData().myFlag then return end`). Never scan the world from them.
7. **Animation-synced effects** (sound at a frame) → AnimSet XML events, not OnTick polling.

---

## 5. Shared-state traps & Vanilla patterns

### 5.1 Shared-state traps [src]
1. **One global Lua env for all mods + vanilla.** Unprefixed globals collide. Overwriting a vanilla function replaces it for everyone. **Wrap instead:**
   ```lua
   local orig = ISSomething.method
   function ISSomething.method(self, ...)
       -- pre
       local r = orig(self, ...)
       -- post
       return r
   end
   ```
   Keep the signature and return values. Do this only after the vanilla file has loaded (use `require` it, or wrap in `OnGameBoot`).
2. **SP = client and server share one state.** Module tables on the "server side" are the same tables the client sees. Don't rely on client/server isolation in SP. Test both SP and dedicated.
3. **Script/definition objects are shared per type.** For example `VehicleScript`, script `Item`. Mutating one changes every instance of that type and may persist into saves or other systems. Prefer per-instance data (`getModData()`). If you must mutate shared data, save the original value and restore it, and never re-run script "Loaded" style init per tick (it is not idempotent).
4. **`getModData()` lazily creates a table** (`IsoObject.java:1079-1085`). `hasModData()` is true only if it's non-empty. Calling `getModData()` just to read still allocates. Use `hasModData()` first in hot paths. Always prefix your `modData` keys with your mod ID (e.g. `modData["myMod_health"] = 100`) to prevent collisions with other mods on shared objects (`IsoObject`, `InventoryItem`, `IsoGridSquare`, `GameTime`).
5. **ModData persistence and sync are explicit:**
   - `obj:getModData()` on `IsoObject` is saved with the object. To sync in MP, call `obj:transmitModData()` (client→server or server→clients) [src `IsoObject.java:4918-4928`].
   - Item moddata: `syncItemModData(player, item)` (global) **only works on the server** [src `LuaManager.java:10173-10178`].
   - Global moddata: `ModData.getOrCreate(tag)` / `ModData.get` / `ModData.exists` / `ModData.remove`; `ModData.transmit(tag)` (client→server, or server→**all** clients); `ModData.request(tag)` is **client only** [src `world/moddata/ModData.java`, `GlobalModData.java:113-180`]. Initialize in `Events.OnInitGlobalModData` (vanilla `lua/client/Foraging/forageClient.lua:9`). Receive in `Events.OnReceiveGlobalModData(tag, table)` (table may be `false` if missing [src `GlobalModDataPacket.java:44-50`]).
6. **References to Java objects die.** Squares unload, zombies are pooled and reused, items get destroyed or moved. Re-resolve them from coordinates or IDs, and nil-check.
7. **Event registration must be idempotent.** Duplicate `Add` calls fire twice, and hot reload keeps the old closures (see §4).
8. **Timed actions in B42 are server-authoritative when they define `complete()`.** If the action table has `complete`, the server runs it (`NetTimedAction.perform` → `complete`), and the MP client **does not** (`LuaTimedActionNew.complete`: `if (!GameClient.client)`). Without `complete`, the action uses custom remote sync [src `LuaTimedActionNew.java:79-81,170-176`, `NetTimedAction.java:131-140`]. Put world mutations in `complete()`. Keep `perform()` for client-side/UI cleanup. Base class: `lua/shared/TimedActions/ISBaseTimedAction.lua`. Mirror a vanilla action from `lua/shared/TimedActions/` (240 files under `lua/` define `:complete()` on 42.23.0).

### 5.2 Vanilla OOP, TimedActions, Predicates & Localization
- **Use `ISBaseObject:derive()` for OOP — Never Raw Metatables:**
  `ISBaseObject:derive("Name")` sets up `setmetatable`, `__index`, and a `Type` string (used by `typeof()`). For UI elements, derive from `ISUIElement` or its subclasses (`ISPanel`, `ISPanelJoypad`, `ISCollapsableWindow`). For file-scoped classes, keep them `local`:
  ```lua
  require "ISBaseObject"

  local MyClass = ISBaseObject:derive("MyClass")

  function MyClass:new(param)
      local o = ISBaseObject.new(self)
      o.param = param
      return o
  end
  ```
- **TimedAction Lifecycle (`shared/`):**
  Derive from `ISBaseTimedAction` and queue via `ISTimedActionQueue.add()` or `ISTimedActionQueue.addAfter()`. Always call `ISBaseTimedAction.stop(self)` in `:stop()` and `ISBaseTimedAction.perform(self)` in `:perform()`:
  ```lua
  require "TimedActions/ISBaseTimedAction"

  MyAction = ISBaseTimedAction:derive("MyAction")

  function MyAction:isValid() return true end -- checked every frame; false cancels

  function MyAction:waitToStart()
      self.character:faceThisObject(self.target)
      return self.character:shouldBeTurning()
  end

  function MyAction:start() end
  function MyAction:update() end

  function MyAction:stop()
      ISBaseTimedAction.stop(self) -- MUST call super
  end

  function MyAction:perform()
      ISBaseTimedAction.perform(self) -- MUST call super (client/UI cleanup)
  end

  function MyAction:complete()
      -- B42 server-authoritative world mutations here (also runs in SP)
      return true
  end

  function MyAction:new(character, target)
      local o = ISBaseTimedAction.new(self, character)
      o.target = target
      o.maxTime = 100
      return o
  end
  ```
- **Predicate Functions for Item Searches:**
  Define `local` predicate functions at the top of the file and pass them to inventory search methods (`getFirstEvalRecurse`, `getFirstTagEvalRecurse`):
  ```lua
  local function predicateNotBroken(item)
      return not item:isBroken()
  end
  local wrench = playerObj:getInventory():getFirstTagEvalRecurse(ItemTag.PIPE_WRENCH, predicateNotBroken)
  ```
- **Localization:**
  Never hardcode user-facing strings. Use `getText("Key")` with translation files under `common/media/lua/shared/Translate/EN/` (or `42/media/lua/shared/Translate/EN/`).

---

## 6. MP sync

### Commands [src `LuaManager.java:7492-7557`, `GameServer.java:2188-2242`, `GameClient.java:917-935`, `spnetwork/*`]
```lua
-- client
sendClientCommand(player, "MyMod", "doThing", { x = 1, y = 2 })   -- player must be local
-- server
Events.OnClientCommand.Add(function(module, command, player, args)
    if module ~= "MyMod" then return end
    -- validate! args come from an untrusted client
end)
sendServerCommand("MyMod", "update", args)            -- all clients
sendServerCommand(player, "MyMod", "update", args)    -- one client
-- client
Events.OnServerCommand.Add(function(module, command, args) ... end)
```
- `sendClientCommand` throws `IllegalStateException` on a server **except** for the `(player, ...)` overload, which on the server triggers `OnClientCommand` locally. In **SP** it routes through `SinglePlayerClient/Server`, so your `OnClientCommand` handler still runs. Code written this way works in SP and MP alike.
- `sendServerCommand` (Lua) **does nothing** unless `GameServer.server` is true, so it is a **no-op in SP**. In SP, server-side handlers must apply results directly (e.g. `if not isServer() then applyLocally(args) else sendServerCommand(...) end`). `SinglePlayerServer.sendServerCommand` exists but isn't the Lua global.
- The handler signature differs by side: `OnClientCommand(module, command, player, args)` vs `OnServerCommand(module, command, args)`.
- **Serializable payload** [src `network/TableNetworkUtils.java`]: keys must be `string` or `number`. Values may be `string`, `number`, `boolean`, nested table, `InventoryItem`, `IsoDirections`, `IsoDeadBody` (new in 42.21.0: sent as its `ObjectID` and looked up again on receipt, `TableNetworkUtils.java:29,98,146-148,177`; it can come back `nil` if the receiver doesn't know that body [inf]). Anything else (functions, other Java objects like `IsoPlayer`, `IsoGridSquare`) is **silently dropped** with a `can't save key,value=` log. Send coordinates/IDs, not objects.
- The server logs every command to the `cmd` log (`module.command @ x,y,z`).
- Follow vanilla's dispatch table (`lua/server/ClientCommands.lua`):
  ```lua
  local Commands = {}
  Commands.doThing = function(player, args) ... end
  Events.OnClientCommand.Add(function(module, command, player, args)
      if module == "MyMod" and Commands[command] then Commands[command](player, args) end
  end)
  ```
- **Server validates everything.** Check that `player` is allowed, that coordinates are near the player, and that values are in range. Never trust client-computed results.
- Don't send per tick. Batch, throttle, or send only deltas.
- On the dedicated server there is no local player. `getPlayer()` (`IsoPlayer.getInstance()`) is not meaningful there. Use the `player` argument, `getOnlinePlayers()`, or `getPlayerByOnlineID(id)`.

### Who owns what
| State | Owner | Sync |
|---|---|---|
| World object state / object moddata | server | mutate on server → `obj:transmitModData()` / vanilla sync packets |
| Item moddata | server | `syncItemModData(player, item)` (server) |
| Global mod state | server | `ModData` + `ModData.transmit(tag)`; clients `ModData.request(tag)` |
| UI, rendering, input, sounds for local player | client | none |
| Sandbox settings | server (file) | read `SandboxVars.MyMod.*`, never write at runtime |

---

## 7. Debugging & `console.txt`

- **Log files** (Zomboid user dir, e.g. `~/Zomboid/` / `C:\Users\<you>\Zomboid\`):
  - `console.txt`: client/SP. stdout/stderr (including Lua `print`) are proxied to this file. [src `MainScreenState.java:165-169`] Size limit: `-console_dot_txt_size_kb=`.
  - `coop-console.txt`: co-op host's server process [src `CoopSlave.java:37`].
  - `server-console.txt`: dedicated server [src `ZipLogs.java:63-67`].
  - The game-load error screen prints the console path [src `GameLoadingState.java:597`].
- **Debug mode:** launch with `-debug` [src `MainScreenState.java:221-222`]. Then `getDebug()` / `isDebugEnabled()` return true. Gate verbose logging behind it:
  ```lua
  local DEBUG = getDebug()
  local function log(...) if DEBUG then print("[MyMod]", ...) end end
  ```
  Always prefix logs with `[MyMod]` so you can grep for them.
- **Reading errors:**
  - Load-time errors log `Error found in LUA file: <path>` (syntax) or `SEVERE` with the Lua stack trace (runtime error during file execution) [src `LuaManager.java:1463-1470`]. **A file that errors at load stops executing at that line.** Everything after it (including `Events.X.Add` calls) never registers.
  - Runtime errors inside an event callback are caught per callback and logged through `ExceptionLogger` [src `Event.java`].
  - [obs] Stack frames look like `Lua((MOD:ModName)).func(file.lua:LINE)`. Grep `console.txt` for `MOD:<YourMod>` and read the exception text that comes **after** the frame lines.
  - `getLuaStackTrace()` (global, returns ArrayList of strings) for manual traces [src `LuaManager.java:6507`].
- **Hot reload:** `reloadLuaFile(path)` blocks relative paths (`hasRelativePath`), validates the prefix (`ZomboidFileSystem.instance.validatePrefix`), removes the file from the loaded cache, and re-runs it with `rewriteEvents=true` [src `LuaManager.java:3822-3832`]. During that run, `Events.*.Add/Remove` are ignored, so the old handlers stay registered. Use trampolines (§4) if you want reloads to pick up handler changes. Module-level state in the file is re-initialized.
- **Profiling:** enable debug option `SlowLuaEvents` (logs callbacks > 250 ms). Each event is also profiled as `Lua - <EventName>` in `GameProfiler`.
- Use `pcall` **around risky calls you want to recover from** (e.g. calls into other mods' APIs, optional features). Don't wrap whole handlers just to hide errors. Log the error (`if not ok then print("[MyMod] ERR", err) end`).
- When you report an issue to the user, include the exact `console.txt` lines (frame + exception). Don't paraphrase them.

---

## 8. Sandbox Options (`sandbox-options.txt`) [src]

- **Discovery & Header:** Placed in `media/sandbox-options.txt` (version dir first, falling back to `common/` [src `sandbox/CustomSandboxOptions.java:32-36`]). Discovered during `CustomSandboxOptions.init()`. Must start with `VERSION = 1,` (otherwise parsing throws a `RuntimeException`).
- **Option ID Naming:** Always use `TableName.OptionName` dot notation (e.g. `option MyMod.EnableFeature`). The engine splits on `.` so `initSandboxVars()` creates `SandboxVars.MyMod.EnableFeature`. Flat IDs without a dot go directly into root `SandboxVars` and risk collisions.
- **5 Supported Option Types** (missing required fields cause `"failed to parse custom sandbox option"`):
  - `boolean`: requires `default` (`true`/`false`).
  - `integer`: requires `min`, `max`, `default` (valid integers, not `Integer.MIN_VALUE`).
  - `double`: requires `min`, `max`, `default` (valid doubles, not `NaN`).
  - `enum`: requires `numValues` (> 0) and `default` (> 0, **1-indexed**; `0` returns `null`). Optional: `valueTranslation`.
  - `string`: requires `default`.
- **Common Optional Fields (`parseCommon()`):** `page = MyMod` (UI tab grouping), `translation = MyMod_Key` (overrides label key).
- **Translation Keys (`Sandbox_EN.txt`):**
  - Label: `Sandbox_<ShortName>` (or `Sandbox_<translation>`).
  - Tooltip: `Sandbox_<ShortName>_tooltip` (`integer`/`double` auto-append `Sandbox_MinMaxDefault`).
  - Enum values: `Sandbox_<ValueTranslation>_option<N>`.
- **Reading & Runtime Rules:**
  - Read via `SandboxVars.MyMod.OptionName` or `getSandboxOptions():getOptionByName("MyMod.OptionName"):getValue()`.
  - **Never write to `SandboxVars` directly at runtime** (writes don't sync back to Java unless `updateFromLua()` is called).
  - `CustomSandboxOptions.Reset()` clears custom options on reset; never cache option references across resets or at file load (`SandboxOptions.java:833-875`).

---

## 9. Project Tooling, Commands & Code Style (`pzstudio`)

### 9.1 Commands
- **Agent Rule:** Do **NOT** run project build/lint/watch commands directly unless the user explicitly asks for it. (Read-only lookup checks in *Source lookup protocol* are exempt, and so are the commands that the section *Development workflows* names, for the controller of a session).
- Build: `pnpm build` (`= pzstudio clean && pzstudio build`); watch: `pnpm watch`; clean: `pnpm clean`; update the Umbrella stubs: in `.libraries`, `git fetch --depth 1 origin tag <release tag>` and `git checkout --detach <its commit>`; in the root, `git add .gitmodules .libraries` after the comment line of `.gitmodules` names the new tag and hash (`pnpm update` is the command of the package manager and `pnpm run update` refreshes the templates of the build tool; neither updates the stubs). Then update the two places of this file that name the tag of Umbrella: the table of sources and the heading of the recipes.
- Format: `pnpm format` (StyLua); check: `pnpm format:check`. Filename lint: `pnpm exec ls-lint`.
- Pre-commit (`lefthook`) runs `ls-lint` + `stylua -c` on staged `*.lua`. The tests are the three gates ("Development workflows", "Gates and stops"; `TESTS/TESTING.md`); what they cannot see is verified in game. Single-file lint check: `pnpm exec stylua -c path/to/file.lua`.

### 9.2 Code Style & Naming Conventions
- **StyLua:** 4-space indent, LF line endings, 100 column width, Lua 5.1 syntax.
- **Naming:**
  - Filenames: `snake_case.lua` (enforced by `ls-lint`). Main entry files SHOULD start with `_client_init.lua` and `_server_init.lua`.
  - Variables / Methods / Fields: `camelCase`.
  - Constants: `SCREAMING_SNAKE_CASE`.
  - Enums / Classes: `PascalCase`.
- **Annotations:** Prefer EmmyLua annotations (`---@class`, `---@param`, `---@return`) for types.

### 9.3 Branch model & repo language

Details: `.superpowers/specs/2026-12-12-v2-dev-branch-model-and-repo-hygiene-design.md` in the
`zul.worktrees/v2-dev` worktree. It is a local file, not in git, and does not exist on `main`.
- `v2-dev` is the primary branch: all new work goes there (worktree `zul.worktrees/v2-dev`).
- `zul/` on `v2-dev` is a frozen copy of `v1:zul`: never edit it there. A change to v1, if there
  ever is one, is made on `v1` by the owner and copied again.
- `main` is managed by the owner and `v1` is a read-only archive: never commit to them, and never
  merge or cherry-pick `v1` into `v2-dev` (hand-port instead; rename detection can silently copy
  v1 code into `zul2/`).
- Push and merge are the owner's actions: never push a branch, never merge or fast-forward one
  (not even locally, in any worktree), and never change GitHub settings. `main` receives `v2-dev`
  only through a pull request that the owner creates on origin (owner's decision of 2026-12-13,
  after an authorized local fast-forward of `main` was stopped and undone).
- Repository content is English only (code, comments, docs, commit messages), whatever language the
  conversation uses.
- Never commit personal or machine-specific information: local absolute paths, emails, account
  names other than the public alias `escapepz`, dependency paths to local folders. Use placeholders.
- Design and plan notes written by agents stay in `.superpowers/` (excluded from git).

---

## 10. Checklist before you finish a change
- [ ] Every API claim was looked up in Umbrella first, then the source (`$V`, or `$G` for Lua only), reading only the project root and the paths the user granted. Citations come from the source. Java claims without decompiled source are tagged [stub]. Stopped and reported if anything required was missing.
- [ ] Every Java class/method used is exposed (grep `setExposed`, public, not `@HiddenFromLua`, not debug-only `Field`/`Method`/`Coroutine`) and called with the right arity.
- [ ] No Build 41-only API or event name. Event names grep-verified in `LuaEventManager.java`.
- [ ] File is in the right side folder (`snake_case.lua`). Server-authoritative code is guarded with `if isClient() then return end`. Top-level `require` respects `LuaManager.paths` load order (`client/` never requires `server/` at load; `server/` never requires `client/`).
- [ ] Works in SP (`isClient()==false and isServer()==false`), MP client, dedicated server.
- [ ] Network payloads contain only string/number/boolean/table/InventoryItem/IsoDirections/IsoDeadBody.
- [ ] Server validates client commands.
- [ ] No unbounded loops. Hot handlers throttled, allocation-free, with early returns.
- [ ] No cross-tick caching of world objects or the `SandboxVars` table.
- [ ] Event registration is idempotent. Vanilla overrides wrap the original (§5.1) and preserve its return.
- [ ] Classes use `ISBaseObject:derive()`, TimedActions implement `:complete()` for server mutations and call super in `:stop()`/`:perform()`, user-facing strings use `getText()`, and `modData` keys are prefixed.
- [ ] All globals prefixed. Everything else `local`.
- [ ] Stdlib/Java globals localized. Vanilla/other-mod Lua functions are **not** localized. Scratch tables are private, wiped with `table.wipe`, and never stored or sent. Hot appends use a counter, not `#t`. `timSort` comparators have a tie-break.
- [ ] Logs prefixed `[ModId]` and gated by `getDebug()`.