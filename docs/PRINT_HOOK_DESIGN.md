# Design: Print Hook — intercepting the global `print` → file log (ZUL 2)

> **STATUS: FINAL — every question has been closed (builder check 7/7), waiting for the user to approve moving on to
> writing-plans.** Worktree `<worktree>`,
> branch `feat/print-hook`, base ece44c0. This doc replaces the draft
> `docs/PRINT_HOOK_DESIGN.md` (deleted).

## 1. Intent & why

Mods that spam `print()` ("print evil") cause lag on an MP server (each print = 1 Java call via
the stdout proxy → console.txt) and turn console.txt into a pile that is hard to look through. ZUL will hook the global
`print`, putting output into **a log file instead of the console**, splitting the file by source mod when it can be
identified, with the principle **of never losing a log**: every failure degrades to the layer below, no dropping,
no throwing into the code of the mod calling print.

## 2. Goals / Non-goals / Anti-goals

**Goals**
- Unified sink always operates (default on): every `print` → 1 log file instead of the console.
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
  when the user does not ask for it; no test framework → verification in-game via `pnpm watch`.
- API must be looked up in Umbrella (`.libraries/library`) before use.

## 4. Engine facts verified (decompiled source, 3 ask-expert rounds)

| # | Fact | Source |
|---|---|---|
| F1 | `debug` lib does not exist (`LuaManager.java:85-105,1085`) (42.23.0) | [src] |
| F2 | **Chunkname vs prototype fields** (CORRECTED in-game run 2, 2026-11-12): `getFilenameOfCallframe` returns `prototype.filename` = `FuncState.currentfullFile` = **FULL PATH** of the form `"media/lua/shared/x.lua"` (separator `/`), NOT basename — the basename lies in `prototype.file` = `currentFile` (:1352); the chunkname basename is only the arg passed into `loadis` (:1369); null for a Java frame (:6285-6288). Evidence: run 2 gave `callframeOk=false, mapLegOk=true` when comparing directly against basename; `toString2` verbatim does `filename:replace("/", File.separator)` + check `contains("\mods\")` — only valid if filename is a path. Every comparison/probe must derive the basename (helper `basenameOf` in the hook) | [src verbatim + in-game] |
| F3 | Callframe APIs are NOT gated by `Core.debug`, they run in production: `getCurrentCoroutine` (:3711-3714), `getCallframeTop` (:6512), `getCoroutineCallframeStack(c,n)` (:6537-6540) | [src] |
| F4 | Thread caveat: `getCurrentCoroutine` hardcodes `LuaManager.thread` (:3713) → need to self-validate | [src] |
| F5 | `writeLog(name, logs)` = per-name file: `<cache>/Logs/[ts]_<sanitized-name>.txt`, PrintStream **flushes each call**, does not go to console.txt, format `[dd-MM-yy HH:mm:ss.SSS] <logs> .` (multi-line goes intact as 1 record), cap 10000 KB recreate loses the old one, `FileName.sanitize` handles the characters (`LuaManager.java:7710-7712`, `LoggerManager/ZLogger`) (42.23.0) | [src] |
| F6 | `getFileWriter` whitelists `{ini,cfg,txt,log,json}`, itself mkdirs the parent, PrintWriter without autoFlush, **no flush() for Lua** → do not use | [src] |
| F7 | **`LuaClosure.toString2` (located under `getLuaStackTrace`) MUTATES `PauseBuggedModList`** (`LuaClosure.toString2`, a class the decompiled source does not hold; under `getLuaStackTrace`, `LuaManager.java:6507` on 42.23.0): every mod frame → `rawset(mod.getName(), true)` → the vanilla pause-screen attaches the bugged mod flag. Tag = `Mod.getName()` = display name from `mod.info` (translation-able, ≠ ID). Two different formats: ` | MOD: <name>` (toString2) vs `(MOD:<name>)` (StackTraceElement) | [src, verbatim] |
| F8 | `loadstring` is not exposed to Lua — probe `type(loadstring)` before calling | [src] |
| F9 | `Events.OnSave` exists; `getTimestampMs`, `select` safe | [stub/src] |

## 5. Approaches (laid out, the user chose)

Three ways to build attribution, the common floor is the unified sink (every approach falls back to unified when it fails):

| Approach | Mechanism | Pros | Cons |
|---|---|---|---|
| **A. Parse `MOD:` from `getLuaStackTrace`** | trace string per print | short code, "native mod tag" | expensive (full-stack string every print); format was once [inference] |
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
  at top-level = earliest).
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
  may lose ≤ the last buffer (no verified exit event) — stated clearly in the README, accepted
  limitation #4.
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
  still gets its line on the console; the gate decides for the rest (§9, Round P).
- Accepted format quirk (F5): only the first line of the record has a timestamp, there is ` .` at the end of the chunk,
  file session-scoped by StartupTimeStamp, cap 10MB recreate loses the old one. The hook rotates a sink below that
  cap: at 8 MB (`ROTATE_BYTES`, `zul_print_hook.lua`) the sink takes its next name, `base_2` up to `base_10`
  (`MAX_ROTATIONS`); past the tenth the last file is kept.

### 6.4 Attribution Mechanism B (PerMod mode)

- **Processing order for each print (PerMod):** passthrough check (`shouldApplySandboxSettings(modID)`
  — only when modID has been attributed) → global gate (§6.3) → attribution → sink.
  Wait: passthrough needs modID, the gate needs to come before attribution to drop early → execution: global gate
  runs first (drop every print blocked by level, including those of an excluded mod? NO — an excluded mod goes
  through passthrough vanillaPrint, skipping the gate) → the actual order: (1) if the line is already known to belong to an excluded
  mod → passthrough; because modID is only known after attribution, the planned execution: global gate
  first → attribution → if excluded → passthrough again via vanillaPrint. **These order
  details are left to the builder to finalize while keeping the semantics unchanged: an excluded mod is never gate
  dropped, and a print that does not pass the gate incurs no attribution cost. As built, the second rule
  holds in Unified mode and in Per Mod mode without a usable attribution: there the print ends before a
  line is built. In Per Mod mode with a usable attribution the line is built and the walk is paid before
  the gate, by design: a mod ZUL does not manage gets its line on the console, and the gate decides for
  the rest (§9, Round P).**
- Walk: `coro = getCurrentCoroutine()` → `top = getCallframeTop(coro)` → iterate over
  `getCoroutineCallframeStack(coro, i)` from `top-1` descending, **cap 12 examined frames**
  (`ATTRIBUTION_MAX_FRAMES`; it was 5 until verification run 5, 2026-11-12): skip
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
- Since 2026-12-13 `initializeZUL` reads on four of them: `OnGameBoot` loads on a server only
  (a dedicated one, or the server process a co-op host starts), a client and single-player load at
  `OnInitGlobalModData`, and it no longer reads at `OnInitWorld` (README, "Initialization
  Lifecycle").
- Map-leg sanity (builder-check Q2), as built: `getModFileReader("zul2",
  "media/lua/shared/zul2/zul.lua", false)` with the mod id of ZUL 2 itself — nil → the leg is dead
  → PerMod degrades to unified (not silent).

### 6.6 Sandbox option plumbing (Task 1)

- `zul.lua`: `printHookMode = nil` added to `ZUL.sandboxOptions`; `loadSandboxOptions` reads
  `SandboxVars.ZUL.PrintHookMode` (enum 1-3) → map `[1]="off",[2]="unified",[3]="permod"`
  (the existing `levelMap` pattern); nil → the hook defaults to "unified".
- `sandbox-options.txt` + `translate/en/sandbox.json` + `sandbox_en.txt`: label
  "Print Hook Mode", tooltip of 3 values, `Sandbox_ZUL_PrintHookMode_option1..3`.

## 7. Left to the builder

- Internal layout of `zul_print_hook.lua` (order of local/upvalue, internal variable names) — following
  convention AGENTS.md §9.
- Specific content of the `zul_test_print_hook.lua` scenario (top-level print, event print,
  `local print` bypass demo, nil/table/multiple args, simulated basename collision) — following the
  pcall-require pattern of `zul_test_guardrails`.
- Wording README/changelog, adjusting the buffer parameters if the benchmark (`zul_test_performance`)
  shows it is needed.

## 8. Verification (in-game, the user runs it via `pnpm watch`)

1. SP: `Zomboid\Logs\<ts>_ZUL_Prints.txt` receives lines; console.txt has fewer prints; format is correct.
2. PerMod (NO `-debug`): prints from zul_test → `<ts>_zul_test_prints.txt`; tag fail → unified.
3. Disabled → vanilla; `ZUL.log` still goes to the console (it logs at INFO, under the level gate); hot reload does not double-wrap.
4. Dedicated server: server-side log file + flush on save.
5. Benchmark before/after with `zul_test_performance` (Unified mode must be ≤ vanilla print).

## 9. Builder check — outcomes

A fresh builder (general-purpose subagent) reads the doc + AGENTS.md + zul.lua/zul_init.lua, answers
7 questions. Classification per the brainstorming process:

| Q | Question | Classification | Resolution |
|---|---|---|---|
| Q1 | The `GlobalLogLevel` gate dies silently when a server uses an include list; does the per-mod sink have a gate? | Minor — settled (the author's call) | §6.3: the gate reads globalLogLevel directly, bypass `shouldApplySandboxSettings`; gate before attribution when none is usable; excluded mod passthrough is never gated |
| Q2 | What does `getActivatedMods()` return (id vs folder, casing)? Does `getModFileReader` accept that key? | Minor — settled (the author's call + probe) | §6.4/§6.5: strip `\` prefix; matching case-insensitive; sanity probe getModFileReader with "zul2" at Phase 0 — nil → PerMod degrades to unified, not silent |
| Q3 | Flush coverage outside in-game unpaused (menu/pause/MP-quit) | Minor — settled (the author's call) | §6.3: OnTickEvenPaused flusher; menu/MP-quit loses ≤ the last buffer — stated clearly in the README (limitation #4) |
| Q4 | Probe re-run on a dedicated server (OnGameStart does not fire) | Answered (project fact) | §6.5: five events; the probe does not read the sandbox |
| Q5 | Per-mod sink shares a file with `ZUL.logImpl` (raw print mixes with the structured log) | **THEIRS — answered** | The user chose a separate sink: `writeLog(modID .. "_prints", chunk)` — separates print from the structured log, protects the structured log from the 10MB recreate of the print file |
| Q6 | Who owns the 2s time check (anti-goal per-print cost) | Minor — settled (the author's call) | §6.3: the print path only checks the counter; the time check is exclusively in the flusher |
| Q7 | Flush failure policy (memory unbounded vs console spam vs drop) | Minor — settled (the author's call) | §6.3: pcall writeLog; fail → degrade chunk via vanillaPrint + clear (rate limited by the flusher cadence) |

- **Final-review note (spec trade-off, finalized):** §6.4's "excluded mod is never
  gate-dropped" and "a print blocked by the gate incurs no attribution cost" exclude each other —
  passthrough needs modID, which only attribution can provide; the plan chooses the order
  attribute → passthrough → gate, keeping the first constraint unchanged. Consequence: PerMod mode when the lever
  is raised, a print blocked by the gate still pays the walk cost (cheap: cap 12 examined frames, cache
  basename) — no buffer, no writeLog.
- **Round P (2026-12-20):** the gate runs before the line is built everywhere except Per Mod
  with a usable attribution (the early return after the off check in `hookedPrint`, on one
  decision: the mode, both legs of the probe, the latch not taken); a print under a closed gate
  costs no `tostring` and makes no string. Per Mod with a usable attribution keeps the order
  above; without one — before the probe, after a leg of it failed, once `attributionBroken` is
  latched — it is the unified path.
