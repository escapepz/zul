# Gate 1 testsuite → testkit mod mode (short design)

## Intent

Move the gate1 zul2 suite from the loading style "lua_path + manual require" to
**mod mode** of testkit (`overnight/phase3`): the mod itself auto-execs following the
real engine LoadDirBase load order, require goes via contract require
(`PzRequire`), and module state is **fresh per-test** via
`reset_per_test` (on by default when `mod` is present). Goal: higher fidelity with in-game
and remove the "state leak between the suites" bug class (stale SandboxVars, buffer
persist, latch one-shot) at the root instead of patching each spot.

## Goals

- `run.lua` config: `mod = <zul2>/`, drop `lua_path` (the loader itself provides require
  roots), keep `stub_packs`/`stubs`/`specs`.
- Per-test fresh module state: spec re-capture `ZUL` in `before_each`
  (`ZUL = require("zul")`) instead of keeping the cached module from file-load time.
- Remove the workarounds that are no longer needed: prefix-match category
  (`ZUL_Prints_2`), the arm hook-stack in the init suite (notice latch), the
  redundant state resets.
- The green suite keeps its meaning unchanged: 53 tests ×4 configurations (sp/client/server/
  strict). 53 is the count of 2026-12-12; the current one is in `TESTS/TESTING.md`.

## Non-goals

- Do not touch the zul2 code (`zul2/` stays unchanged).
- Do not adopt Umbrella serve mode (wait for testkit Q10 to finish migrating MAF/JASM).
- Do not change the test volume — only change the load/reset mechanism.

## Approaches considered

1. **Keep lua_path + manual require** (the status quo): cost 0 but keeps
   the entire state-leak workaround class and a load order that is not the engine order.
2. **Mod mode + specs in `zul2/TESTS/`** (testkit convention): fidelity
   is highest but `TESTS/` lies inside the mod dir — workshop packaging risk
   (pzstudio build) and `tests/` separated from self-contained.
3. **Mod mode + specs kept in `tests/specs/`** (explicit `config.specs` wins over
   TESTS default — read in the runner.lua step "load specs"): choose this one.
   Self-contained `tests/`, does not touch packaging, still gets the full engine order +
   per-test reset.

## Finalized decisions

- **D1** — specs stay in `tests/specs/`, pass explicit `specs` in the config.
- **D2** — print re-wrap: mod auto-exec + per-test reset make
  `zul_print_hook` re-execute per test and wrap `print` in stacked layers (pzrequire
  does not restore the pristine print). Fix in the stub: expose `_G.__print_capture`
  (the capture function of the stub); the print-hook spec restores `print = __print_capture`
  in `before_each` AFTER the global reset tier → chain depth is always 1.
- **D3** — `reset_per_test` is left at its default (on when `mod` is present); `keep()`/`provide()`
  are not used initially.
- **D4** — Events are cleared per-test by `reset_events` → the init spec re-requires
  `zul2/zul_init` in `before_each` to re-register; `_count` assertions
  are now exact (no registrant leakage from another suite left).
- **D5** — `mod.info` has no `require=` → no need for `PZ_MOD_PATH`.
- **D6** — stubs (`tests/stubs/`) load before the mod auto-exec (runner step
  order) and are not touched by the reset → capture console + fail-switch + frame
  stack persist; only `SandboxVars`/`_pz_logs`/`__console` are still wiped in
  `before_each` as before.

## Remaining for the builder

- Modify `tests/run.lua` (config `mod`), expose `__print_capture` in the stub.
- Adjust the 4 spec files per D2/D4/D5 (re-capture + re-require in
  `before_each`, drop dead workarounds).
- Run the 4 configurations; update `tests/TESTING.md` (pin, mod mode contract,
  sequencing constraints condensed).
- Do not commit — the user reviews.
