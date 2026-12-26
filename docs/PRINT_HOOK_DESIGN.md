# Design: Print Hook — intercepting the global `print` → file log (ZUL 2)

> **STATUS: built on `v2-dev`.** The hook is verified by Gate 1, Gate 2 and Gate 3 (`TESTS/TESTING.md`); the checks
> that need a human in the game are in section 7.

## 1. Intent & why

Mods that spam `print()` ("print evil") cause lag on an MP server (each print = 1 Java call via
the stdout proxy → console.txt) and turn console.txt into a pile that is hard to look through. ZUL will hook the global
`print`, putting output into **a log file instead of the console**, splitting the file by source mod when it can be
identified, with the principle **of never losing a log**: every failure degrades to the layer below, no dropping,
no throwing into the code of the mod calling print.

## 2. Goals / Non-goals / Anti-goals

**Goals**
- Unified sink operates by default, once ZUL has read the sandbox of the session: every `print` → 1 log file instead of the console. Before that first read, prints go to the console (boot passthrough: `docs/ZUL_V2_FIXES_AND_GATE3_DESIGN.md`, section 5.1).
- Per-mod attribution (opt-in): a separate file per mod, using the mod ID.
- Per-print cost in Unified mode ≤ vanilla print cost.
- Strong lag-reduction lever: `GlobalLogLevel ≥ WARN` → print is dropped outright (taking advantage of the existing gate).
- Runs across SP + MP client + dedicated server (file `shared/`).

**Non-goals**
- Does not intercept `DebugLog`/Java-side logging (bypassed completely).
- Does not intercept a mod that caches `local print = print` before ZUL loads (load order — the user decides).
- Does not change `ZUL.logImpl`/the public API of ZUL.
- Does not make a log-viewing UI; does not manage multi-session logs (the session-scoped file is by design).

**Anti-goals (a violation = a failure even though it technically works)**
- Throwing an error into the code of the mod calling print.
- Mutating the global state of the game when running the hot path (the point that once nearly killed Mechanism A — see §4).
- Per-print cost exceeding vanilla when attribution is not opted in.

## 3. Constraints

- Kahlua2 Lua 5.1: no `debug.*`, no `_G`, no `os.*`/`io.*`; `select`/`table.wipe` OK.
- AGENTS.md is the authority: StyLua 100 col / 4-space / LF; filename `snake_case.lua`; localize
  stdlib/Java globals; own counter, not `#t`; event idempotent; do not run build/lint/watch
  when the user does not ask for it; the hook is verified by the three gates (`TESTS/TESTING.md`).
- API must be looked up in Umbrella (`.libraries/library`) before use.

## 4. Engine facts and their sources (lines of `LuaManager.java` on 42.23.0)

| # | Fact | Source |
|---|---|---|
| F1 | `debug` lib does not exist (`LuaManager.java:85-105,1086`) (42.23.0) | [src] |
| F2 | **Chunkname vs prototype fields** (a real run showed it): `getFilenameOfCallframe` returns `prototype.filename` = `FuncState.currentfullFile` = **FULL PATH** of the form `"media/lua/shared/x.lua"` (separator `/`), NOT basename — the basename lies in `prototype.file` = `currentFile` (the name handed to the compiler, `LuaManager.java:1445`); the chunkname basename is only the arg passed into `loadis` (`:1446`); `getFilenameOfCallframe` returns `closure.prototype.origin.filename()`, null for a Java frame (`closure == null`, `:6248-6251`). A real run gave `callframeOk=false, mapLegOk=true` on a direct comparison against the basename; `toString2` verbatim does `filename:replace("/", File.separator)` + check `contains("\mods\")` — only valid if filename is a path. Every comparison/probe must derive the basename (helper `basenameOf` in the hook) | [src verbatim + in-game] |
| F3 | Callframe APIs are NOT gated by `Core.debug`, they run in production: `getCurrentCoroutine` (`LuaManager.java:3817-3820`), `getCallframeTop` (`:6477-6480`), `getCoroutineCallframeStack(c,n)` (`:6502-6505`) | [src] |
| F4 | Thread caveat: `getCurrentCoroutine` hardcodes `LuaManager.thread` (`:3819`) → need to self-validate | [src] |
| F5 | `writeLog(name, logs)` = per-name file: `<cache>/Logs/[ts]_<sanitized-name>.txt`, PrintStream **flushes each call**, does not go to console.txt, format `[dd-MM-yy HH:mm:ss.SSS] <logs> .` (multi-line goes intact as 1 record), cap 10000 KB recreate loses the old one, `FileName.sanitize` handles the characters (`LuaManager.java:7710-7712`, `LoggerManager/ZLogger`) (42.23.0) | [src] |
| F6 | `getFileWriter` whitelists `{ini,cfg,txt,log,json}`, itself mkdirs the parent, PrintWriter without autoFlush, **no flush() for Lua** → do not use | [src] |
| F7 | **`LuaClosure.toString2` (located under `getLuaStackTrace`) MUTATES `PauseBuggedModList`** (`LuaClosure.toString2`, a class the decompiled source does not hold; under `getLuaStackTrace`, `LuaManager.java:6507` on 42.23.0): every mod frame → `rawset(mod.getName(), true)` → the vanilla pause-screen attaches the bugged mod flag. Tag = `Mod.getName()` = display name from `mod.info` (translation-able, ≠ ID). Two different formats: ` | MOD: <name>` (toString2) vs `(MOD:<name>)` (StackTraceElement) | [src, verbatim] |
| F8 | `loadstring` is not exposed to Lua — probe `type(loadstring)` before calling | [src] |
| F9 | `Events.OnSave` exists; `getTimestampMs`, `select` safe | [stub/src] |

## 5. Approaches (laid out, the user chose)

Three ways to build attribution, the common floor is the unified sink (every approach falls back to unified when it fails):

| Approach | Mechanism | Pros | Cons |
|---|---|---|---|
| **A. Parse `MOD:` from `getLuaStackTrace`** | trace string per print | short code, "native mod tag" | expensive (full-stack string every print); two tag formats by code path, read in the source (F7) |
| **B. Callframe walk + lazy map** | `getCurrentCoroutine` + `getCallframeTop` + a walk of at most 12 examined frames + `getFilenameOfCallframe` → basename → map via `getModFileReader` probe | cheap (~2-6 Java calls, no string building), verified production-safe, self-validates the thread | basename collision → ambiguous → unified; ~80 lines of map code |
| **C. Hybrid probe A→B** | runtime probe chooses A, B if it fails | "A is cheap in code" if format is OK | 2 code paths + 2 failure surfaces |

**Decision process (recorded in full):** the user initially chose C (hybrid) and asked to check
the safety of A. Round 3 decompiled the kahlua jar and **VETOED A**: (1) `toString2` mutates
`PauseBuggedModList` — per-print it will flag every mod that often prints as bugged (anti-goal §2);
(2) the tag is the display name ≠ mod ID → collision + translation drift, cannot be validated in reverse;
(3) two formats differ by code path. The user confirmed the flip to **B-only**.

**Chosen: B-only.** A is eliminated entirely (including as a fallback — the same side effect per-print).

## 6. The how — the decided part

### 6.1 Modes (sandbox option — the user chose the enum)

`ZUL.PrintHookMode` enum: `1=Disabled, 2=Unified (default), 3=PerMod`. Fallback-to-unified is
mandatory (architecture, not an option).

| Mode | Behavior |
|---|---|
| 1 | print → `vanillaPrint` (like vanilla) |
| 2 | every print that passes the gate → buffer → `writeLog("ZUL_Prints", chunk)` — does not call attribution |
| 3 | B walk → modID → `writeLog(modID, chunk)`; B fail/ambiguous/broken → unified sink |

### 6.2 Install & anti-recursion

- New file `zul_print_hook.lua` (shared/, sorts after `zul_init.lua` → runs in every env, installs the hook
  at top-level = earliest). The internal layout of the file (the order of the locals, the names of the
  internal variables) follows the conventions of AGENTS.md §9.
- `vanillaPrint = print` captured **1 time**, guard `ZUL._printHookInstalled`, keep the original on
  `ZUL._vanillaPrint` (hot-reload does not double-wrap).
- `print = hookedPrint` assigned directly to the global (NOT via `_G`).
- `_log(usePrint=true)` in `zul.lua` switches to `vanillaPrint` so that `ZUL.log` keeps the console meaning; the level gate still applies: `ZUL.log` logs at INFO, so for a mod ZUL manages it prints nothing while the Global Log Level is WARN or above.
- Not the hook body but the steps of it that can throw are wrapped in `pcall`: the format (an error →
  passthrough `vanillaPrint(...)` of the raw arguments), the attribution walk (an error → `attributionBroken`,
  unified) and `writeLog` (§6.3).
- The hook NEVER calls `print`. A line that passes the gate goes into the buffer → `writeLog`. A
  passthrough goes to the console through `vanillaPrint` instead: mode off, an identity mismatch, a
  format error, a mod ZUL does not manage in Per Mod mode, and a chunk whose `writeLog` fails.

### 6.3 Hot path (shared by Unified & PerMod)

- Format like vanilla: `tostring` each arg, join `"\t"` (`select("#", ...)`).
- Buffer per-sink: map `sinkName → {n, lines...}`, own counter (not `#t`), reuse the table.
- **Flush triggers (builder-check Q6 — the author's call):** the print path ONLY checks the counter
  `n >= 100` (no Java call); the time check `now < nextFlushMs` (`FLUSH_INTERVAL_MS`, 2000 ms) lies
  **exclusively in the OnTick-flusher** → per-print costs no additional Java call beyond vanilla.
- Flusher event: **`Events.OnTickEvenPaused`** (throttle getTimestampMs 2s, early-return when
  empty) instead of OnTick — covers pause too; [builder-check Q3] main-menu/MP-quit-to-desktop still
  may lose ≤ the last buffer (no verified exit event) — stated in the README, under "Print Hook",
  "Limitations".
- **Flush failure policy [builder-check Q7 — the author's call]:** `writeLog` is called in pcall;
  fail → degrade the chunk via `vanillaPrint` once + clear the buffer (the rate is limited by the
  2s flusher cadence — no console spam per print, no lost lines, memory bounded).
- Flush = **1 call `writeLog(<sinkName>, <chunk multi-line>)`** (F5: per-name file, flush
  Java-side each call — batching brings N×flush/2s down to 1×flush/2s; this is the main lag-reduction point).
- **Gate [builder-check Q1 — the author's call]:** the print gate reads `globalLogLevel` DIRECTLY
  (`INFO >= (globalLogLevel or defaultLevel)`), **does not go through `shouldApplySandboxSettings`**
  — otherwise, a server with an include list will make the lever `GlobalLogLevel ≥ WARN → drop` die silently
  (because the pseudo-name "ZUL.Prints" is not in the include list). The include/exclude list only decides
  **capture vs passthrough** (via modID in §6.4), does not decide the level gate. In PerMod the gate
  ends the print **before attribution**, the cheapest drop, only when the attribution is not usable:
  before the probe, after a leg of it failed, once `attributionBroken` is latched. With a usable
  attribution the line is built and the print is attributed first, so that a mod ZUL does not manage
  still gets its line on the console; the gate decides for the rest (§8).
- Accepted format quirk (F5): only the first line of the record has a timestamp, there is ` .` at the end of the chunk,
  file session-scoped by StartupTimeStamp, cap 10MB recreate loses the old one. The hook rotates a sink below that
  cap: at 8 MB (`ROTATE_BYTES`, `zul_print_hook.lua`) the sink takes its next name, `base_2` up to `base_10`
  (`MAX_ROTATIONS`); past the tenth the last file is kept.

### 6.4 Attribution Mechanism B (PerMod mode)

- **Processing order for each print (PerMod):** build the line → attribution → passthrough for a mod ZUL
  does not manage (`shouldApplySandboxSettings(modID)`) → global gate (§6.3) → sink. The passthrough needs
  the mod ID, so it cannot run before the attribution. A mod ZUL does not manage must keep its line on the
  console whatever the level, so the gate runs after the passthrough. A print that the gate then drops has
  paid for the line and the walk (cheap: at most 12 examined frames, a cached basename) — no buffer, no
  `writeLog`. Without a usable attribution Per Mod is the unified path: the gate ends the print before a
  line is built, as in Unified mode (§8).
- Walk: `coro = getCurrentCoroutine()` → `top = getCallframeTop(coro)` → iterate over
  `getCoroutineCallframeStack(coro, i)` from `top-1` descending, **cap 12 examined frames**
  (`ATTRIBUTION_MAX_FRAMES`. A run in the game showed that the frame of the hook is the 5th examined and the
  caller the 6th, so the cap cannot go below 6; the note is at the constant in `zul_print_hook.lua`): skip
  Java frames (`getFilenameOfCallframe` = nil, F2) + skip the hook's chunkname frame → the first basename.
- **Self-validate (F4):** the walk must meet ≥1 frame with chunkname `"zul_print_hook.lua"`; if not →
  `attributionBroken` flag (not retried within the session) → unified.
- **Lazy map basename→modID:** cache `basename → modID|false`; miss → iterate over
  `getActivatedMods()` (strip `\` prefix B42) → probe
  `getModFileReader(modID, "media/lua/<shared|client|server>/<basename>", false)`;
  count owners: 1 = owner, ≥2 = ambiguous (cache false), 0 = unknown (cache false).
  Cost O(#mods × 3) per strange basename, exactly 1 time. [builder-check Q2 — the author's call]
  Matching include/exclude + check `== "ZUL"` normalized **case-insensitive** (guarding against
  case differences between mod.info and user input); Phase 0 adds a sanity probe `getModFileReader`
  with 1 known modID (if it returns nil for every activated mod → the map leg is dead → PerMod itself
  degrades to unified, not silent).
- **Passthrough:** `shouldApplySandboxSettings(modID) == false` (exclude list / include
  list does not contain / ZUL itself) → `vanillaPrint(line)`. Unattributed/ambiguous → unified via
  a `"ZUL.Prints"`-equivalent gate (direct global gate).
- **Per-mod sink = `writeLog(sinkNameFor(modID), chunk)`** — F5 gives this for free: session-scoped,
  cap 10MB. [builder-check Q5 — the user's choice] **A separate sink** separates raw print from the structured log file
  of the ZUL API (`writeLog(modID)`) of the same mod — technical reason: the print file can hit the cap
  10MB recreate without dragging the structured log down with it. **Normalize file names (hardening,
  2026-11-12):** `sinkNameFor` Lua-side keeps `[A-Za-z0-9_-]` (strange characters → `_`), cap 48 characters,
  well below Windows `MAX_PATH` for `<cache>/Logs/<ts>_<name>.txt`; cache per modID — ASCII-predictable
  file names regardless of the charset of the ZLogger PrintStream; Java `FileName.sanitize` is still the
  last net. Two modIDs normalizing to the same key → share 1 file (mixed lines, no lost log) — accepted.

### 6.5 Phase 0 probes

- `type(loadstring)` / `type(debug)` — informational (F8).
- B probe (in-world, refreshes on five events — OnGameBoot,
  OnInitGlobalModData, OnInitWorld, OnGameStart, OnServerStarted — [builder-check Q4] because
  OnGameStart does not fire on a dedicated server): `getCurrentCoroutine()` non-nil?
  `getCallframeTop` ok? does the walk see the hook frame? Fail → attribution off → unified.
- `initializeZUL` (`zul_init.lua`) does not read at `OnInitWorld`: in single-player the engine loads the
  sandbox of the save after that event, so there is nothing to read then (README, "Initialization
  Lifecycle"). It reads on the other four: at `OnGameBoot` on a server only (a dedicated one, or the
  server process a co-op host starts), at `OnInitGlobalModData` on a client and in single-player, and
  again at `OnGameStart` and `OnServerStarted`.
- Map-leg sanity (builder-check Q2), as built: `getModFileReader("zul2",
  "media/lua/shared/zul2/zul.lua", false)` with the mod id of ZUL 2 itself — nil → the leg is dead
  → PerMod degrades to unified (not silent).

### 6.6 Sandbox option plumbing

- `zul.lua`: `printHookMode = nil` added to `ZUL.sandboxOptions`; `loadSandboxOptions` reads
  `SandboxVars.ZUL.PrintHookMode` (enum 1-3) → map `[1]="off",[2]="unified",[3]="permod"`
  (the existing `levelMap` pattern); a value the map does not know → "unified".
- Until the first read the mode is `nil`, and the hook lets every print go to the console
  (`getMode()` returns "off": the boot passthrough of `docs/ZUL_V2_FIXES_AND_GATE3_DESIGN.md`,
  section 5.1).
- `sandbox-options.txt` + `translate/en/sandbox.json` + `sandbox_en.txt`: label
  "Print Hook Mode", tooltip of 3 values, `Sandbox_ZUL_PrintHookMode_option1..3`.

## 7. Verification

Gate 1 verifies the hook on stubs with `TESTS/specs/zul_print_hook_spec.lua` (the modes, the buffer and its
flushes, the rotation, the level gate, the attribution walk, the latch, the conflict check and the identity
mismatch), Gate 2 on the real Kahlua with `TESTS/specs_gate2/zul_gate2_print_hook_spec.lua`, and Gate 3 on
the headless dedicated server, reading its log files and its console (`TESTS/gate3/README.md`, "The
scenarios"). `TESTS/TESTING.md` says what each gate covers and holds the current counts; the count of Gate 1
is `EXPECTED_TOTAL` in `TESTS/run.lua`.

In the game, the prints come from the scenario of the test mod `zul_test`,
`zul_test/42/media/lua/shared/zul_test_print_hook.lua`: a print at the top level of the file, prints inside
events, and `print()` with no argument, with `nil`, with a table and with several arguments. These checks
need a human in the game:

1. Single-player and an MP client: `Zomboid\Logs\<ts>_ZUL_Prints.txt` receives the lines, console.txt has
   fewer prints, and a record has the format of F5.
2. Per Mod on a client, without `-debug`: the prints of `zul_test` go to `<ts>_zul_test_prints.txt`; a failed
   attribution falls back to the unified file.
3. A hot reload of `zul_print_hook.lua` does not wrap `print` a second time.
4. The benchmark of `zul_test_performance` (`print_benchmark.lua`, started from the Lua console with
   `ZUL_StartPrintBenchmark()`): in Unified mode a print must not cost more than a vanilla print. No number of
   ZUL 2 exists yet (README, "ZUL 2 (`zul2`) — what changed"); the buffer parameters are the designed ones,
   100 lines and 2 s.

## 8. Seven questions and their decisions

| Q | Question | Kind of answer | Resolution |
|---|---|---|---|
| Q1 | The `GlobalLogLevel` gate dies silently when a server uses an include list; does the per-mod sink have a gate? | The author's call | §6.3: the gate reads globalLogLevel directly, bypass `shouldApplySandboxSettings`; gate before attribution when none is usable; excluded mod passthrough is never gated |
| Q2 | What does `getActivatedMods()` return (id vs folder, casing)? Does `getModFileReader` accept that key? | The author's call, and a probe | §6.4/§6.5: strip `\` prefix; matching case-insensitive; sanity probe getModFileReader with "zul2" at Phase 0 — nil → PerMod degrades to unified, not silent |
| Q3 | Flush coverage outside in-game unpaused (menu/pause/MP-quit) | The author's call | §6.3: OnTickEvenPaused flusher; menu/MP-quit loses ≤ the last buffer — stated in the README ("Print Hook", "Limitations") |
| Q4 | Probe re-run on a dedicated server (OnGameStart does not fire) | A project fact | §6.5: five events; the probe does not read the sandbox |
| Q5 | Per-mod sink shares a file with `ZUL.logImpl` (raw print mixes with the structured log) | The author's choice | The user chose a separate sink: `writeLog(modID .. "_prints", chunk)` — separates print from the structured log, protects the structured log from the 10MB recreate of the print file |
| Q6 | Who owns the 2s time check (anti-goal per-print cost) | The author's call | §6.3: the print path only checks the counter; the time check is exclusively in the flusher |
| Q7 | Flush failure policy (memory unbounded vs console spam vs drop) | The author's call | §6.3: pcall writeLog; fail → degrade chunk via vanillaPrint + clear (rate limited by the flusher cadence) |

- **The order that is built.** Two rules pull against each other: an excluded mod is never gate-dropped,
  and a print blocked by the gate incurs no attribution cost. The passthrough needs the mod ID, and only the
  attribution can provide it, so one print cannot have both. The gate runs before the line is built
  everywhere except Per Mod with a usable attribution (the early return after the off check in `hookedPrint`
  decides it in one test: the mode, both legs of the probe, the latch not taken). Outside that case a print
  under a closed gate costs no `tostring` and makes no string. Per Mod with a usable attribution keeps the
  order of §6.4: when the lever is raised, a print that the gate then drops has still paid for the line and
  the walk (cheap: at most 12 examined frames, a cached basename) — no buffer, no `writeLog`. Per Mod
  without a usable attribution — before the probe, after a leg of it failed, once `attributionBroken` is
  latched — is the unified path.
