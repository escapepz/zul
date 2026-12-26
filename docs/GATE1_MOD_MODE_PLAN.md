# Gate 1 mod mode migration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the gate1 zul2 suite to testkit mod mode (engine load order + per-test fresh module state) following the design `docs/GATE1_MOD_MODE_DESIGN.md`.

**Architecture:** `run.lua` provides `mod = zul2/` → the runner itself auto-execs zul2 following engine LoadDirBase order via contract require; `reset_per_test` is on by default → cache+Events wiped per test → specs re-capture/re-require in `before_each`. Stubs persist.

**Tech Stack:** Lua 5.1 (zul), pz_lua_testkit `overnight/phase3` @ `e8deeb9`.

**Spec:** `docs/GATE1_MOD_MODE_DESIGN.md` (D1-D6).

## Global Constraints

- Do not modify `zul2/` code (design Non-goals).
- The suite must be green 53/53 in all 4 configurations: sp / client / server / `--strict`.
- `PZ_TESTKIT=<testkit path>` when running.
- Do not commit — the user reviews first.
- StyLua 4-space, 100 col, snake_case.

## Review Focus

1. **Print chain growth** — if the restore of `print = __print_capture` is forgotten before the re-require of the hook, each test stacks 1 more hook layer; the flush-fail test will see the chunk go into the previous generation's buffer instead of the console. Task 2 pins this behavior.
2. **Auto-exec state after the first reset** — the mod auto-exec runs 1 time at setup; the reset per test clears cache + Events → init must re-require per test, otherwise every fire of the init spec is a silent no-op. Task 3 pins.
3. **Strict mode with re-require in before_each** — `require` must be able to resolve under strict guard (mod loader roots, not lua_path); if missing, it is `PZ_STRICT: unknown global` or soft-fail nil. Task 5 (strict run) pins.
4. **Events `_count` exact** — reset_events clear per test; if any other module still auto-requires, counts are off. Task 3 asserts `== 1`.
5. **SandboxVars stale via mod auto-exec** — initializeZUL running at setup reads SandboxVars when the stub has just been created (empty) ✓, but the spec fixture must set it BEFORE fire; stale between the suites is still wiped because the spec resets `_G.SandboxVars = {}` per test. Task 2/3 keeps the wipe.

---

### Task 1: run.lua mod config + stub expose print capture

**Files:**
- Modify: `tests/run.lua`
- Modify: `tests/stubs/zul2_stubs.lua`

**Interfaces:**
- Produces: config `{ mod, stub_packs, stubs, specs }` (drop `lua_path`); `_G.__print_capture` (the print capture function of the stub) for Task 4.

- [ ] **Step 1:** Modify `tests/run.lua` — `cfg` adds `mod = HERE .. "/../zul2"`, drops `lua_path`; keep `stub_packs`, `stubs`, `specs`, arg parsing (`--strict`, ctx) unchanged.
- [ ] **Step 2:** `tests/stubs/zul2_stubs.lua` — in the console capture section, add `_G.__print_capture = <capture fn>` (keep forward + `__console` as before).
- [ ] **Step 3:** Run `PZ_TESTKIT=... tests/run.lua` — expected: the suite RUNS via the mod loader (PZ_REQUIRE works), some specs fail due to stale-capture (fixed in Task 2-4). No need to be green here.

### Task 2: core + sandbox specs — re-capture per test

**Files:**
- Modify: `tests/specs/zul_core_spec.lua`
- Modify: `tests/specs/zul_sandbox_spec.lua`

**Interfaces:**
- Consumes: the contract require of the mod loader (Task 1); `_G.SandboxVars` reset per test.

- [ ] **Step 1:** All 2 files: drop the file-top `local ZUL = require("zul")` → `local ZUL` + in `before_each`: `ZUL = require("zul")`.
- [ ] **Step 2:** core spec: drop `origLogImpl` + the restore in `after_each` (module fresh per test, mock leak self-destructs); keep the `mockImpl()` wrapper (testkit bug not yet fixed).
- [ ] **Step 3:** sandbox spec: keep the reset `_G.SandboxVars = {}` in `before_each`; drop the redundant reset already guaranteed by module-fresh (keep it if unsure — safer).
- [ ] **Step 4:** Run sp — these 2 files are green before moving on to Task 3.

### Task 3: init spec — re-require + exact counts

**Files:**
- Modify: `tests/specs/zul_init_spec.lua`

- [ ] **Step 1:** Drop the file-top require; `before_each`: `ZUL = require("zul")` then `require("zul2/zul_init")` (re-register after reset_events).
- [ ] **Step 2:** Registration assertions: `_count() == 1` exact for OnGameBoot/OnInitGlobalModData/OnInitWorld/OnGameStart (no leakage left — the hook suite does not re-require in this context).
- [ ] **Step 3:** Drop the arm hook-stack in `before_each` (D-design: the init/probe interaction dies because the hook is no longer auto-registered after reset). Keep the `after_each` reset of SandboxVars.
- [ ] **Step 4:** Run sp — green.

### Task 4: print hook spec — restore print + fresh module per test

**Files:**
- Modify: `tests/specs/zul_print_hook_spec.lua`

- [ ] **Step 1:** Drop the file-top require. `before_each` order: `print = __print_capture` (restore base) → `resetHookState()` + `_G.SandboxVars = {}` + wipes → `require("zul2/zul_print_hook")` (fresh exec, wrap exactly 1 layer).
- [ ] **Step 2:** Drop the flush-leftover at the start of `before_each` (buffer per-test fresh — no leftover left); drop the prefix-match `isUnified` → assert category `"ZUL_Prints"` exact.
- [ ] **Step 3:** Keep `armAttribution` (fire = probe + conflict check, init no longer registered → clean); latch/notice tests are now independent per test — no change to the test body, only a cleanup of the constraints comment.
- [ ] **Step 4:** Run sp — green (note Review Focus #1: the flush-fail test must see the chunk in the console).

### Task 5: docs + verification matrix

**Files:**
- Modify: `tests/TESTING.md`

- [ ] **Step 1:** TESTING.md — the Quick Run section adds config `mod`; Sequencing Constraints condensed (drop: buffer persist/rotation suffix, SandboxVars-over-mode — replace with contract mod mode + reset per test + print restore); Findings kept unchanged (mock no-arg + 4 events still not fixed upstream); the phase3 `e8deeb9` pin already exists from task A.
- [ ] **Step 2:** Run all 4 configurations (`""`, `client`, `server`, `--strict`) — all `total=53 passed=53 failed=0`.
- [ ] **Step 3:** Report to the user for review — DO NOT commit.
