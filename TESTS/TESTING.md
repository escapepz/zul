# ZUL 2 Gate 1 Test Suite

Gate 1 suite for `zul2/` — plain Lua 5.1 on clean-room stubs, runs via the
[pz_lua_testkit](https://github.com/escapepz/pz_lua_testkit) runner API
(`runner.run(config)`); one spec covers the checker of the test mod `zul_test`
(`specs/zul_test_check_spec.lua`, loaded by path). Passing gate 1 = correct
logic on mock; real Java behavior (`writeLog` sink, `LoggerManager`, boot
timing) belongs to gate 2 and in-game (`zul_test` mod).

## Requirements

- **Interpreter: LOCAL ONLY.** Do not commit binaries into git (`*.exe`, `*.dll`,
  manifest — shipping lua exe is forbidden). Copy the Lua 5.1.5 Win64 dist once into
  `TESTS/vendor/lua5.1/` (gitignored):
  - `lua5.1.exe`, `lua5.1.dll`, `lua5.1.exe.manifest`, `lua5.1.dll.manifest`
  - `Microsoft.VC80.CRT/` — mandatory, exe/dll declare CRT side-by-side via
    manifest; if missing, they cannot be loaded.
- **pz_lua_testkit: pnpm dev dependency from the npm registry** —
  `pnpm add -D -E pz_lua_testkit@<version>` (repo already public, package already
  published: dist-tag `latest` = `0.2.1-rc.202611211738`, `next` =
  `0.3.1-rc.202612130012`).
  `TESTS/run.lua` takes the first candidate that holds `src/gate1/runner.lua`:
  `PZ_TESTKIT` when the variable is set, then `node_modules/pz_lua_testkit`, then the
  folder `../pz_lua_testkit` next to the repository. Exact pin (`-E`) for RC: a range with a
  prerelease only matches the same tuple `[major,minor,patch]`, does not automatically jump
  up to the final version.
- Pin dependency: `pz_lua_testkit@0.3.1-rc.202612130012` @ 2026-12-13 (npm
  `next`; the only change over 0.2.1 is that `check_globals` fails when it cannot scan
  its target, and this repository does not run `check_globals`. In 0.2.1, over 0.1.2: Gate 2 wires
  `LuaManager.thread` → real `triggerEvent` dispatch,
  real `Hook` registry, full strict allowlist of 266 engine events + 8 Hook,
  timestamp globals at the correct engine scale, mock Java contract fix — the zul suite
  does not depend on any old behavior that was changed). When bumping →
  `pnpm add -D -E pz_lua_testkit@<version>` + rerun the full suite.

## Quick Run

```bat
TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua            :: sp full suite
TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua client     :: ctx matrix
TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua server     :: ctx matrix
TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua --strict   :: strict pass
```

- Ctx matrix: the stub reads ctx once at load (`PZ_CTX`/`cfg.ctx`), so
  sp/client/server are 3 separate runs. Assertion about the side token in
  `zul_core_spec` derives automatically from `isServer()/isClient()` so it is green in all 3.
- Strict pass: `PZ_STRICT=1`-equivalent via `--strict` — unknown global/event
  = error. "No Invented APIs" is enforced here.
- Exit code: 0 pass, 1 fail, 2 zero-specs/setup. `EXPECTED_TOTAL = 85` in
  `TESTS/run.lua` — adding/removing a test must update that number (only when the change has been
  reviewed). lefthook pre-push runs commands 1 + 4.
- **Mod mode** (`TESTS/run.lua` RECIPE passes `mod = <repo>/zul2`): the mod
  auto-execs following engine `LoadDirBase` order (shared files, sorted) via
  contract require (`lua_path` dropped). `reset_per_test` is ON by default when there is
  `mod` — per test runner wipe require cache + clear Events; specs
  re-capture `ZUL = require("zul")` / re-require `zul2/zul_init` +
  `zul2/zul_print_hook` in `before_each` → module state fresh per test.
  Specs are located in `TESTS/specs/` (explicit `specs` config — `TESTS/` is at the repo
  ROOT so that the node_modules candidate resolves correctly; `zul2/TESTS/` is not used,
  to avoid a packaging risk).
- The final summary is printed via `io.write` (not `print`) — defensive hygiene:
  at the end of the suite, the hook mode is nil (`getMode()` → "off") so `hookedPrint` forwards
  to `vanillaPrint` (=`__print_capture`, records + forwards to real stdout) —
  normally the summary can still appear via `print`. `io.write` is kept to block
  abnormal cases: a foreign wrap left over on `print` from a conflict
  test, or a failed `print` restore — it bypasses straight to stdout.

## Gate 2 (real Kahlua, local only)

Run the `TESTS/specs_gate2/` suite on the real Kahlua of `projectzomboid.jar` via
`PzKahluaRunner` (testkit 0.3.1-rc). Dev-time only — needs a local JDK and
a PZ install; **not run in CI**.

```bat
TESTS\run_gate2.cmd                     :: compile + run, PZ_HOME defaults to Steam
set PZ_HOME=<install dir> && TESTS\run_gate2.cmd
TESTS\run_gate2.cmd --ctx server        :: extra args forwarded straight to PzKahluaRunner
```

- Requirements: JDK (`javac` + `java`) and `%PZ_HOME%` containing `projectzomboid.jar` +
  `stdlib.lua`. Build classes are located in `TESTS/vendor/gate2-build/` (gitignored,
  same LOCAL ONLY area as the interpreter).
- Runner: `--mod <repo>/zul2` auto-execs the mod following engine load order before
  specs run; specs are explicitly passed as `TESTS/specs_gate2` (absolute
  path, JVM CWD = `%PZ_HOME%`).
- Currently covers 12 tests, 4 in `zul_gate2_load_spec.lua`, 5 in `zul_gate2_boot_spec.lua` and 3 in
  `zul_gate2_print_hook_spec.lua`: `__PZ_MOD_INFO` (B42 dual layout, valid ctx, empty deps,
  `load_files` has `zul.lua`, `zul_init.lua` and `zul_print_hook.lua`), identity
  `require("zul")` == `require("zul2/zul")`, print hook installed exactly once, boot chain directly via
  `ZUL.loadSandboxOptions` (mapping `PrintHookMode` 1/2/3, guard unloaded),
  boot chain via **real dispatch** (from testkit 0.2.1: `OnGameBoot` and
  `OnInitWorld` leave the settings unloaded in SP, `OnInitGlobalModData` →
  `initializeZUL` + capture framework log via a global `writeLog` override),
  print-hook smoke (every arg shape error-free; in Unified mode under a closed gate
  the hook builds no line, and the identity mismatch hands the print to the engine's console).
- **Does not write a real log file**: specs do not fire `OnSave`/`OnTickEvenPaused`
  (the hook's buffer is not flushed; the flush path is already covered in Gate 1). Framework log
  in the dispatch spec goes through the global `writeLog` override — `ZUL.logImpl` reads
  the global at call time so it can be overridden; the hook, however, captures `writeLog` at
  load, and cannot be overridden from a spec.
- **Visibility**: `pzspec` prints results via the global `print` — which the zul2 hook
  takes over. Specs restore passthrough after each test (`printHookMode = "off"`
  in `after_each`) and the final suite's `after_all` restores
  `print = ZUL._vanillaPrint`; if missing, all results are swallowed by the buffer.
- `EXPECTED_TOTAL` is not pinned — the Java runner automatically maps `result.ok` to the exit code.

### Gate 2 known gaps

- **`triggerEvent` silent no-op: FIXED upstream (0.2.1)** — cause:
  `LuaManager.<clinit>` creates its own `KahluaThread` and assigns it to
  `LuaManager.thread`; the old runner does not repoint this field → `IsMainThread()`
  false → the event is `QueueEvent`-ed permanently (diag 2026-11-20). 0.2.1 wires
  `LuaManager.thread` into the runner's thread + adds regression spec
  `trigger_event_spec` on the testkit side. The zul suite keeps the real-dispatch specs (they
  assert that `OnGameBoot` and `OnInitWorld` leave the settings unloaded in SP) as a standing pin
  of the fix.
- **Ctx derived from `isServer()`/`isClient()` cannot be used at Gate 2**:
  the real statics read `GameServer.server`/`GameClient.client` — never
  boot → always false regardless of `--ctx`. Ctx can only be observed via
  `__PZ_MOD_INFO.ctx`; the assertion accepts a valid value (sp/client/server).

## Gate 3 (headless dedicated server)

Run the eleven scenarios of `TESTS/gate3/lib/scenarios.mjs` on the headless dedicated server
of the game, once per scenario, with the built Workshop item (Windows only).

```bat
pnpm test:gate3                      :: every scenario; exit 0 = GATE3 VERDICT: PASS
pnpm test:gate3:unit                 :: the unit tests of the harness; no game, no build
```

What Gate 3 needs, how it is configured and read, its scenarios and its exit codes are in
[`TESTS/gate3/README.md`](gate3/README.md).

## Deliverables

| File                     | Purpose                                            |
| ------------------------ | -------------------------------------------------- |
| `run.lua`                | Consumer entry: config table -> `runner.run(cfg)`, exit code |
| `run_gate2.cmd`          | Gate 2 launcher: javac PzKahluaRunner + run specs_gate2 on the real JAR |
| `stubs/zul2_stubs.lua`   | zul2's own stubs (console capture, writeLog fail switch, frame stack, files leg, SandboxVars store, AddEvent for 4 events, kept although the allowlist of the testkit has them) |
| `specs/zul_core_spec.lua`    | `zul2/zul.lua`: version, resolveLevel, formatting, sink routing, serialize, child logger |
| `specs/zul_sandbox_spec.lua` | `zul2/zul.lua`: loadSandboxOptions state machine, shouldApplySandboxSettings, effective level |
| `specs/zul_init_spec.lua`    | `zul2/zul_init.lua`: boot chain via `Events.X._fire()` |
| `specs/zul_print_hook_spec.lua` | `zul2/zul_print_hook.lua`: mode dispatch, buffering/flush/rotation, level gate, flush interval, Mechanism B attribution, latch, conflict check, identity mismatch |
| `specs/zul_test_check_spec.lua` | `zul_test/42/media/lua/shared/zul_test/check.lua`: registry, core checks, verdict (loaded by path) |
| `specs_gate2/zul_gate2_load_spec.lua`        | Gate 2: mod auto-exec parity on the real Kahlua (`__PZ_MOD_INFO`, require identity, hook install) |
| `specs_gate2/zul_gate2_boot_spec.lua`        | Gate 2: boot chain directly via the real API (sandbox mapping, unloaded guard) + real dispatch (OnGameBoot and OnInitWorld leave the settings unloaded in SP; OnInitGlobalModData loads) |
| `specs_gate2/zul_gate2_print_hook_spec.lua`  | Gate 2: print hook smoke on the real Kahlua |
| `TESTING.md`             | This file                                            |

## Mocking Strategy

- **Clean-room, do not copy game Lua.** The stub is sized only to the exact call sites of
  zul2.
- **No Invented APIs**: only stub the globals that zul2 really reads; strict pass will
  trap every global/event outside the list.
- `writeLog` writes to `_pz_logs` (the capture stub of the testkit core), additionally overrides
  the flag `__zul_writeLog_fail` to simulate sink failure.
- Mock events have `_fire`/`_count` — init and probe chains are tested by firing
  directly, no need for triggerEvent.

## Environment Audit

Globals stubbed in addition to the core/packs of the testkit:

| Global | Simulated source |
| --- | --- |
| `print` | capture + forward (`__console`) |
| `writeLog` | capture into `_pz_logs` + fail switch |
| `SandboxVars` | empty namespace-agnostic store |
| `getCurrentCoroutine`/`getCallframeTop`/`getCoroutineCallframeStack`/`getFilenameOfCallframe` | fake frame stack `__zul_frames` (stack/top/fail_get) |
| `getActivatedMods` | `ArrayList` (java pack) from `__zul_files.activated` |
| `getModFileReader` | lookup `__zul_files.readers["<modID>|<path>"]` |
| `LuaEventManager.AddEvent("OnTickEvenPaused"/"OnSave"/"OnInitWorld"/"OnServerStarted")` | 4 PZ events — **already available in the upstream testkit allowlist (0.1.1+, Gate 2 parity verified upstream)**; the suite keeps this call because `AddEvent` is the official mechanism for extending the allowlist in strict mode and is idempotent when the name already exists |

Not stubbed but swapped: `getTimestampMs` is replaced by a frozen clock (`clockNow`, moved by the flush test) for every test of `zul_print_hook_spec.lua`, and the kit's clock is put back in `after_each`; the kit stub answers `os.time() * 1000`.

## Sequencing Constraints (print hook)

Mod mode removes all the old per-process sequencing constraints (cache/latch/buffer
persisting between the suites are gone): `reset_per_test` is ON by default when `mod` is present
— the runner wipes the contract-require cache + clears Events before each test.

- **Module state fresh per test**: buffers, `basenameCache`/`sinkNameCache`
  and the one-shot latch (`attributionBroken`, notice `degradeNoticeSent`) reset
  per test — no need for different basename callers between the permod tests,
  no suite order needed.
- **`before_each` restores `print = __print_capture` BEFORE the re-require of
  the hook**: the hook captures `print` at require time, so restoring first ensures each
  test wraps exactly 1 time around capture (chain depth 1), no wrap accumulation.
  It also installs the frozen clock before the re-require (`getTimestampMs = frozenClock`)
  and `after_each` puts the kit's clock back: the hook captures `getTimestampMs` at require
  time as well (`local getTimestampMs = getTimestampMs`, at the top of `zul_print_hook.lua`).
- **One test fires the flusher**: `writes a buffer at most once per flush interval` moves the
  frozen clock across the two seconds of `FLUSH_INTERVAL_MS` and fires `OnTickEvenPaused`; every
  other test flushes through `OnSave._fire()`.

## Findings

- **zul2 `identityWarned`: FIXED** — `local identityWarned = false` has been declared
  at file scope (`zul_print_hook.lua`); the identity-mismatch path is now
  strict-safe and tested: Gate 1 `zul_print_hook_spec.lua` (routes every print to the
  console with one warning) and the Gate 2 print-hook spec.
- **Testkit `mock()` no-arg: FIXED upstream (0.1.1)** — `__index` dead-code
  has been dropped, reading an unknown key returns nil like pure Lua. The suite keeps the `mock(fn)` pattern
  (always passing impl) — valid with the new mock, no need to remove.
- **Testkit allowlist 4 event PZ: FIXED upstream (0.1.1)** —
  `OnTickEvenPaused`/`OnSave`/`OnInitWorld`/`OnServerStarted` have been added to
  `events_list.lua` + Gate 2 parity verified. The suite keeps the calls
  `LuaEventManager.AddEvent(...)` — idempotent when the name already exists, kept as
  statement of intent.
- **Checker false-positive: the 7 remaining game-globals** (`SandboxVars` + 6
  frame/file APIs — stubbed in `TESTS/stubs/` but the checker only harvests
  core stubs) — item #3: a `--known <stub-dir>` mechanism is needed in the checker before
  the gate can go into pre-push. Currently run manually.

## Known Gaps

- `MAX_ROTATIONS=10` cap: not tested yet (needs 10 rounds of 8MB).
- Latch via the `pcall` error path (`fail_get`): no test reaches it. The walk runs inside
  `pcall(attributeWalk)` only when both legs of the probe are up and the latch is not taken
  (`permod` in `hookedPrint`), so a test with a leg down never walks: the first three prints of
  `does not format a print the gate drops when Per Mod cannot attribute`, and the one print of
  `degrades permod prints to the unified sink after a failed probe`. The only test that sets
  `fail_get` (`latches on a hook-less stack, warns once and routes unified`) sets it after its
  first print took the latch, when the walk is no longer called.

## Extending

1. Pure logic first; a new dependency → stub first, spec after, record it in the audit.
2. Spec maps 1-1 to a module, suffix `*_spec.lua` (the runner scanner only accepts this pattern).
3. State reset in `before_each`/`after_each`: mod mode + `reset_per_test`
   have wiped the require cache + Events → module state fresh per test; still need to manually reset
   the globals that persist across tests in `before_each` — `_G.SandboxVars`,
   `_pz_logs`, `__console` — and, in `zul_print_hook_spec.lua`, swap `getTimestampMs` for the
   frozen clock and restore it in `after_each`.
4. Generic stubs usable for other mods → propose contributing them to the testkit repo,
   do not keep them in `TESTS/`.
