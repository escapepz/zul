# ZUL v2 Design — print hook foundation + production hardening (`zul2`)

> **STATUS: implemented on branch `v2-dev`.** Three gates verify it (`TESTS/TESTING.md`): Gate 1, 85
> tests on stubs (`EXPECTED_TOTAL` in `TESTS/run.lua`); Gate 2, 12 on the real Kahlua; Gate 3, 11
> scenarios on a headless server (`TESTS/gate3/lib/scenarios.mjs`). The rest needs a hand in
> the game (§9). Base spec of the hook: `docs/PRINT_HOOK_DESIGN.md`; this record, v2 as a product.

## 1. Mission & why

- **Mission A (this release):** ship the print hook as **ZUL v2.0.0** via a second mod id
  (`zul2`) in the Workshop item of v1, with production hardening: benchmark, dedicated verification,
  boot-behavior fix, conflict policy, v1-compat, packaging.
- **Mission B (roadmap after 2.0.0):** advanced rotation (retention/compression), in-game log viewer,
  sink registration API, boot-config file, multi-language, per-mod level via hook.

## 2. Identity & shipping

| Item | Decision |
|---|---|
| Mod id | `zul2`, the second mod id in the Workshop item of v1 (`3653948326`); v1 stays available as `zul` (owner's decision of 2026-12-13) |
| Display name | proposed "ZUL 2 — Zomboid Unified Logging" (the user finalizes at packaging) |
| Version | `modversion=2.0.0`, `versionMin=42.22.0` |
| `incompatible=` | `zul` — **mandatory** (see §3: the subfolder layout drops the last-mod-wins mechanism → this is the sole layer blocking dual-enable in the ModSelector) |
| `require=` | does not itself require v1; **consumer** declares `require=zul2` (framework pattern) |

## 3. Dual-install & identity

Engine mechanism (verified): the subfolder layout means **no file collision left** with v1 → if the user
forces both through the server ini, **both run together → double print hook**. Three defense layers:

1. `incompatible=zul` — blocks dual-enable in the ModSelector (main layer).
2. **Identity bootstrap:** `zul2/.../zul_print_hook.lua` is the unique-of-v2 file, always runs regardless of
   order. It checks the module received from `require("zul")`: if the marker `ZUL._VERSION == "2.0.0"` is missing
   (i.e. the shim is overridden by v1 / a messy environment) → **WARN emitted once**, then every print goes to the
   console through `vanillaPrint` for as long as the mismatch lasts: nothing is captured. Not silent
   (`docs/PRINT_HOOK_DESIGN.md`, §6.2; Gate 1, "routes every print to the console with one warning").
3. **Schema parity:** every old sandbox option keeps its type/numValues (`ZUL.*` table name unchanged)
   — schema drift causes clamp ping-pong via `updateFromLua()` (verified). The new option (`ZUL.PrintHookMode`)
   is added with a Lua-side fallback (already present).
4. **No `loadModAfter=zul`:** the generated `mod.info` of v2 does not declare it. `incompatible=zul`
   (item 1) is the layer that blocks dual-enable, and `require=zul2` in a consumer stays the
   ordering mechanism the engine enforces.
5. **Runtime bypass docs:** Java engine (`loadMods`/`ActiveMods`) does NOT enforce
   `incompatible=` — 3 dual-run scenarios: server ini `Mods=`, require-connivance, manual mods.txt.
   `incompatible=` is bidirectional in the **ModSelector UI** (declares one way, blocks both ways — verified)
   → the "no patch v1" decision is confirmed correct. **Hot-patch does NOT go into A** (WARN-only is enough:
   v2.0.0 adds no new public API — the hook degrades gracefully on the v1 module); hot-patch module
   functions when the marker is missing → B-roadmap as the v2 API grows.

## 4. Skeleton (AGENTS.md §1.2/§9.2 compliant)

```
zul2/
  common/
    mod.info                              # id=zul2, metadata version-independent
    media/lua/shared/translate/en/...     # sandbox.json + mod.json + sandbox_en.txt (EN)
  42/
    mod.info                              # modversion=2.0.0, incompatible=zul
    media/sandbox-options.txt             # VERSION=1 header + 4 option (schema parity with v1)
    media/lua/
      shared/
        zul.lua                           # COMPAT SHIM: `return require("zul2/zul")` — sole seam for require("zul")
      shared/zul2/
        zul.lua                           # real framework module (ZUL._VERSION = "2.0.0")
        zul_init.lua                      # lifecycle (reads the sandbox when the engine has it)
        zul_print_hook.lua                # print hook (unique basename — identity file)
```

- **Do not create** `client/zul2/_client_init.lua` / `server/zul2/_server_init.lua`: all of ZUL is
  shared-by-design (runs in every env, the event chain covers both sides) — a side-split entry only adds an empty shell.
  [design call — the rulebook says an entry SHOULD exist when there is code on that side]
- Load order confirmed: `shared/zul.lua` (shim) sorts before `shared/zul2/*` → shim `require` pre-loads
  the real module → `LoadDirBase` skips it (already in `LuaManager.loaded`) → the module runs exactly 1 time. A consumer
  calling `require("zul")` at any time still hits the shim/cached module.
- Re-sync when moving: `HOOK_CHUNKNAME = "zul_print_hook.lua"` stays unchanged (basename); `mapLegOk` probe
  changes to `getModFileReader("zul2", "media/lua/shared/zul2/zul.lua", false)`.

## 5. v2 delta on top of the print hook (base spec: PRINT_HOOK_DESIGN.md)

### 5.1 Boot passthrough fix (kills the "NO !" quirk)
- Before settings load (`printHookMode == nil`): **passthrough `vanillaPrint(...)`** like mode=off.
  Consequence: load-time/main-menu prints are not captured in ANY mode — accepted, the docs state it
  clearly. Print evil is in-game spam; losing menu capture does not harm the goal.
- Scenario `zul_test_print_hook.lua` updates the expectation (load-time print → console).
- First read, 2026-12-13, after the manual test: `initializeZUL` loads at `OnGameBoot` on a server
  only. In single-player the engine loads the sandbox of the save after `OnInitWorld`
  (`IsoWorld.java:1918-1923` on 42.22.2, `:1931-1936` on 42.23.0). On a client, `OnGameBoot` fires from `Core.ResetLua`
  (`Core.java:3576` on 42.22.2, `:3611` on 42.23.0), which `ConnectToServerState.java:126`
  calls as `ResetLua("client", …)`, before the sandbox arrives: the sandbox comes through
  `receiveSandboxOptions` (`:131-135`), called at `:435`. So on a client and in single-player
  the first read is `OnInitGlobalModData`. Before the change, four lines of the world
  initialization went to the sink in SP in every mode (manual test G1). Game versions: these
  lines were read on 42.22.2 on 2026-12-13; `ConnectToServerState.java:126`, `:131-135` and
  `:435` were read again on 42.23.0 on 2026-12-20 and are the same there; `Core.java:3611` and
  `IsoWorld.java:1931-1936` were read on 42.23.0 on 2026-12-26.

### 5.2 Size-aware rotation (APPROVED — kills the 10MB recreate consequence)
- When the engine recreates the file at >10000 KB, all the old content is lost (F5). Under print-evil (~1MB/s) the
  print file blows the cap every ~10-15s — ZUL must rotate proactively on its own.
- Mechanism (zero extra Java call): each sink buffer adds `bytes += #line + 1` at append (free);
  at flush: if `bytes >= ROTATE_BYTES (8,000,000)` → append the boundary line
  `--- rotated: size limit ---` to the buffer, flush, then **rename the sink** `base .. "_" .. seq`
  (seq from 2), reset counter. The engine never recreates the ZUL file on its own.
- Applies to both unified and per-mod sinks (counter per buffer, the structure already exists).
- Resulting file names: `<ts>_ZUL_Prints.txt` → `<ts>_ZUL_Prints_2.txt`...; per-mod likewise.
- Sanitize: the seq suffix is a number — `FileName.sanitize` does not touch it.
- **Scope [builder-check Q3 — the author's call]: rotation ONLY covers print sinks (buffered).**
  `ZUL.logImpl` writes each call directly (no buffer) — the structured files (`<ts>_ZUL.txt`,
  `<ts>_<modID>.txt`) still undergo engine recreate at 10MB → **the limitation is documented** (§8 adjusted).
  Routing logImpl through the buffer = changing the API semantics (immediate → delayed flush) → B-roadmap.
- **Hardening (approved by the owner):** `MAX_ROTATIONS = 10` — `LoggerManager.s_loggers`
  keeps one PrintStream open **per logger name permanently**; unlimited rotation = running out of file descriptors on
  a dedicated server running for many days. Cap exhausted → keep writing to the last file (the engine recreates it — accepted).
  Threshold 9MB → **8MB**, counter **+32 padding per writeLog call** (timestamp prefix + ` .` +
  `\r\n` ≈ 26-30 bytes; `#str` = UTF-16 units while the disk is UTF-8).

### 5.3 Conflict policy (directive: "checking other hooks and WARN, no silent pass")
- At `OnGameBoot` (after every shared file has loaded): if `print ~= hookedPrint` (someone has wrapped it after
  ZUL during load) → **WARN once**: `[ZUL] print() was wrapped by another mod after ZUL - chain
  preserved, ZUL sink may not see all prints`. Not silent; no un-wrap.
- A wrapper installed BEFORE ZUL: cannot be detected — the chain is still preserved (our vanillaPrint = their wrapper);
  the docs state the limitation clearly.

### 5.4 Latch WARN
- The `attributionBroken` latch within the session → **one-shot WARN** via the unified sink: cause + consequence
  (prints fall to unified), symmetric with the notice at probe time.

### 5.5 Benchmark (no figures yet — in-game only, approved by the owner)
- Extend `zul_test_performance`: 4 scenarios — vanilla print baseline / unified / permod /
  permod + GlobalLogLevel=WARN (drop path).
- **Measure in-game on Kahlua2 only**: the real cost lies in the Lua↔Java bridge (reflection/invoker) +
  GC pressure from short-lived strings/tables — a plain Lua runner is not representative; 10^4-10^5 loops after
  JIT warm-up; **separate cases** filtered/buffered vs flush (`writeLog`).
- Deliverable: figures go into README (claim "≤ vanilla").

### 5.6 Dedicated server verification
- Protocol: shared load, probe chain (`OnServerStarted`), flush `OnSave`, file sink server-side,
  rotation works server-side.

### 5.7 Packaging
- README badge + internal Changelog updated to 2.0.0; workshop/content prep; changelog entry
  v2.0.0 (listing: print hook, rotation, boot behavior, incompatible, migration note).

### 5.8 Dev hygiene
- Open: exercise the per-mod file name normalization in the game with a mod id that has strange
  characters (§8). Gate 1 covers it on stubs (`normalizes mod IDs into safe sink names`), and the
  game source of 42.23.0 was read for it on 2026-12-26: the engine keeps an id as written
  (`ChooseGameInfo.java:324-327`), finds the mod by it (`getModDetails`, `:136-152`, through
  `getModFileReader`, `LuaManager.java:5250-5275`) and opens the file from the name ZUL hands it
  (`LoggerManager.getLogFilePath`). An id outside `A-Z a-z 0-9 _ . -` only loses mod storage there
  (`ModStorage.forMod` throws).

## 6. Compat & migration (v1 → v2)

- **API:** `require("zul")` keeps its shape + old members unchanged; only additions. `ZUL.logImpl`,
  `ZUL.log` semantics do not change.
- **Sandbox:** `ZUL.*` schema parity; an old save loads → `PrintHookMode` gets the default (verified: SP bin
  + MP sync flow are both safe).
- **Migration note for v1 users:** install `zul2`, the ModSelector will block enabling it together with v1 (`incompatible`) →
  turn off v1; no need to migrate the save; the new sandbox option gets the default.

## 7. Goals / Non-goals / Anti-goals

- **Goals:** 3 modes verified production; the lag claim has figures; dual-install is safe; no logs lost beyond
  the documented limits; skeleton follows the rulebook.
- **Non-goals (B-roadmap):** advanced rotation (retention/compression), viewer, sink API,
  boot-config, multi-language, per-mod level via hook.
- **Anti-goals:** throw into the caller; mutate global state in the hot path (lesson from `PauseBuggedModList`);
  silent degrade; per-print Java call exceeds vanilla in Unified.

## 8. Limitations (documented, not fixed in A)

- Menu/MP-quit loses ≤ the last buffer; **the structured files (`<ts>_ZUL.txt`, `<ts>_<modID>.txt`) still undergo
  engine 10MB recreate** — rotation only covers print sinks (§5.2 scope); a wrapper installed before ZUL cannot
  be detected; per-mod file name normalization exists but has not been exercised with a real id with strange characters (the game source of 42.23.0, read on 2026-12-26, has no path where such an id is handled differently); two ids that differ only in the characters the file name replaces (`my.mod` and `my_mod`) share one file.
- Rotation cap 10: the last file (`_10`) still undergoes engine recreate when it exceeds 10MB on its own — accepted.
- Dual-install through server ini/require-connivance bypasses `incompatible=` (Java does not enforce) —
  the identity WARN is the last layer; stale v1 hook behavior in the [v1,v2] order is documented (§10 Q2).

## 9. Verification plan

**Three gates (`TESTS/TESTING.md`)** verify the design: Gate 1 runs the specs of `TESTS/specs/` on
plain Lua with clean-room stubs, Gate 2 the specs of `TESTS/specs_gate2/` on the real Kahlua, and
Gate 3 the scenarios of `TESTS/gate3/lib/scenarios.mjs` on a headless dedicated server. The list
below is the verification in the game; the gates cover its items in part, or not at all.

1. Benchmark the 4 scenarios (5.5) — Unified ≤ vanilla, figures go into README.
2. Dedicated server (5.6).
3. Dual-install test: force both v1+v2 through the server ini → identity WARN appears, no double-hook
   crash; the ModSelector blocks when `incompatible=`.
4. Rotation test: spam scenario until ≥ 8MB → boundary marker + file `_2` appear, no lines lost.
5. Boot fix: mode=Disabled + load-time print → console (not into the file).
6. Latch WARN: cause a thread-mismatch (hard — accept checking via code review + unit-ish scenario).

## 10. Builder-check resolutions (author calls)

| Q | Question | Resolution |
|---|---|---|
| Q1 | Which id do the test mods bind for v2? | `zul_test` and `zul_test_dep` say `require=zul2_dev`, in `mod.info` and in `project.json`: both are built into the development output only (`build.devOnly`), never into the Workshop item, and there the framework has the id `zul2_dev`. The engine reads every id of `require` as a hard need (`ZomboidFileSystem.loadModAndRequired`, 42.23.0), so `require=zul2`, which they said until 2026-12-26, kept them from loading when that output was built alone. Gate 3 loads the framework from the main item as `zul2` and rewrites the line in its copy, for the two it loads (`TESTS/gate3/README.md`). `zul_test_guardrails` and `zul_test_performance` say the same. |
| Q2 | Dual-install acceptance bar by mod-list order (WARN does not fire in every order) | **Finalized: WARN must fire in EVERY order** — identity/conflict check is registered OUTSIDE the `firstInstall` guard. Order [v1,v2] (v1 stale hook runs silent): the boot-check catches `print ~= hookedPrint` → WARN + docs record "stale v1 hook behavior" as a limitation. NO takeover re-wrap (double-logging) — B-roadmap. Duplicate sandbox option rows when force-enabled → observed-and-documented |
| Q3 | Does rotation cover logImpl? | **Print sinks only** (§5.2 scope); logImpl keeps immediate write; the wording of §8 is revised; buffered structured logs → B-roadmap |
| Q4 | `incompatible=` one-directional → v1 companion patch? | **THEIRS — answered: NO patch v1.** One-way dual-enable through the server ini remains feasible → docs limitation; the identity WARN (the layer outside the guard) is the last layer |
| Q5 | workshop/content prep for the 2nd item? | **THEIRS — answered on 2026-12-13: one Workshop item for both mod ids. `workshop.id` is not swapped: `zul` (v1, a frozen copy of `v1:zul`) and `zul2` ship together in the item.** Artifact: zul2 own changelog entry in `workshop/changelog.txt` (v2.0.0 at the top of the file); project.json publishing wiring is a matter for upload time |
| Q6 | Attribution walk ceiling (base spec: 5 examined frames) | **RATIFIED: 12** — debug run 5 placed the caller at examined 6 (sawHook=true, basename=nil), so cap 5 silently unattributes every print; 12 keeps the hard bound (~24 Java calls worst case, opt-in mode) and covers nested print wrappers |
