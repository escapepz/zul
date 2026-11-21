# ZUL 2 Gate 1 Test Suite

Gate 1 suite cho `zul2/` — plain Lua 5.1 trên clean-room stubs, chạy qua
[pz_lua_testkit](https://github.com/escapepz/pz_lua_testkit) runner API
(`runner.run(config)`). Pass gate 1 = logic đúng trên mock; behavior Java thật
(`writeLog` sink, `LoggerManager`, boot timing) thuộc gate 2 và in-game
(`zul_test` mod).

## Requirements

- **Interpreter: LOCAL ONLY.** Không commit binary vào git (`*.exe`, `*.dll`,
  manifest — cấm ship lua exe). Copy một lần Lua 5.1.5 Win64 dist vào
  `TESTS/vendor/lua5.1/` (gitignored):
  - `lua5.1.exe`, `lua5.1.dll`, `lua5.1.exe.manifest`, `lua5.1.dll.manifest`
  - `Microsoft.VC80.CRT/` — bắt buộc, exe/dll khai báo CRT side-by-side qua
    manifest; thiếu là không load được.
- **pz_lua_testkit: pnpm dev dependency từ npm registry** —
  `pnpm add -D -E pz_lua_testkit@<version>` (repo đã public, package đã
  publish: dist-tag `latest` = `0.1.2-rc.202611190505`, `next` =
  `0.2.1-rc.202611211738`).
  `TESTS/run.lua` resolve qua candidate đầu tiên
  `node_modules/pz_lua_testkit` — không dùng `PZ_TESTKIT`, không link folder
  ngoài. Pin exact (`-E`) cho RC: range có prerelease chỉ match cùng tuple
  `[major,minor,patch]`, không tự nhảy lên bản final.
- Pin dependency: `pz_lua_testkit@0.2.1-rc.202611211738` @ 2026-11-21 (npm
  `next`; Gate 2 wire `LuaManager.thread` → `triggerEvent` dispatch thật,
  registry `Hook` thật, strict allowlist đầy đủ 266 event engine + 8 Hook,
  timestamp globals đúng scale engine, mock Java contract fix — suite zul
  không phụ thuộc hành vi cũ nào bị đổi). Khi bump →
  `pnpm add -D -E pz_lua_testkit@<version>` + chạy lại full suite.

## Quick Run

```bat
TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua            :: sp full suite
TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua client     :: ctx matrix
TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua server     :: ctx matrix
TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua --strict   :: strict pass
```

- Ctx matrix: stub đọc ctx một lần lúc load (`PZ_CTX`/`cfg.ctx`), nên
  sp/client/server là 3 run riêng. Assertion về side token trong
  `zul_core_spec` tự derive từ `isServer()/isClient()` nên green ở cả 3.
- Strict pass: `PZ_STRICT=1`-tương đương qua `--strict` — unknown global/event
  = error. "No Invented APIs" được thực thi ở đây.
- Exit code: 0 pass, 1 fail, 2 zero-specs/setup. `EXPECTED_TOTAL = 53` trong
  `TESTS/run.lua` — thêm/bớt test phải cập nhật số đó (chỉ khi change đã
  review). lefthook pre-push chạy lệnh 1 + 4.
- **Mod mode** (`TESTS/run.lua` RECIPE truyền `mod = <repo>/zul2`): mod
  auto-exec theo engine `LoadDirBase` order (file shared, sorted) qua
  contract require (`lua_path` bỏ). `reset_per_test` mặc định ON khi có
  `mod` — per test runner wipe require cache + clear Events; specs
  re-capture `ZUL = require("zul")` / re-require `zul2/zul_init` +
  `zul2/zul_print_hook` trong `before_each` → module state fresh per test.
  Specs nằm ở `TESTS/specs/` (config `specs` tường minh — `TESTS/` ở repo
  ROOT để node_modules candidate resolve đúng; không dùng `zul2/TESTS/`,
  tránh rủi ro packaging).
- Summary cuối in qua `io.write` (không phải `print`) — defensive hygiene:
  cuối suite, mode hook là nil (`getMode()` → "off") nên `hookedPrint` forward
  về `vanillaPrint` (=`__print_capture`, ghi lại + forward ra stdout thật) —
  bình thường summary vẫn hiện được qua `print`. `io.write` giữ lại để chặn
  các trường hợp bất thường: foreign wrap còn sót trên `print` từ conflict
  test, hoặc restore `print` thất bại — nó bypass thẳng stdout.

## Gate 2 (real Kahlua, local only)

Chạy suite `TESTS/specs_gate2/` trên Kahlua thật của `projectzomboid.jar` qua
`PzKahluaRunner` (testkit 0.1.2-rc). Dev-time only — cần JDK bản địa và
install PZ; **không chạy CI**.

```bat
TESTS\run_gate2.cmd                     :: compile + run, PZ_HOME mặc định Steam
set PZ_HOME=<install dir> && TESTS\run_gate2.cmd
TESTS\run_gate2.cmd --ctx server        :: extra args forward thẳng PzKahluaRunner
```

- Yêu cầu: JDK (`javac` + `java`) và `%PZ_HOME%` chứa `projectzomboid.jar` +
  `stdlib.lua`. Build classes nằm ở `TESTS/vendor/gate2-build/` (gitignored,
  cùng vùng LOCAL ONLY với interpreter).
- Runner: `--mod <repo>/zul2` auto-exec mod theo engine load order trước khi
  specs chạy; specs được truyền tường minh `TESTS/specs_gate2` (đường dẫn
  tuyệt đối, JVM CWD = `%PZ_HOME%`).
- Hiện phủ 12 test: `__PZ_MOD_INFO` (B42 dual layout, ctx hợp lệ, deps rỗng,
  load_files đủ 4 file), identity `require("zul")` == `require("zul2/zul")`,
  print hook install đúng một lần, boot chain trực tiếp qua
  `ZUL.loadSandboxOptions` (mapping `PrintHookMode` 1/2/3, guard unloaded),
  boot chain qua **real dispatch** (từ testkit 0.2.1: `OnGameBoot` →
  `initializeZUL` + capture framework log qua override global `writeLog`,
  `OnInitWorld` force-refresh), print-hook smoke (mọi shape arg không lỗi,
  không degrade vanilla console).
- **Không ghi log file thật**: specs không fire `OnSave`/`OnTickEvenPaused`
  (buffer của hook không flush; đường flush đã phủ ở Gate 1). Framework log
  trong dispatch spec đi qua override global `writeLog` — `ZUL.logImpl` đọc
  global tại call time nên override được; hook thì capture `writeLog` lúc
  load, không override được từ spec.
- **Visibility**: `pzspec` in kết quả qua global `print` — bị hook của zul2
  chiếm. Specs khôi phục passthrough sau mỗi test (`printHookMode = "off"`
  trong `after_each`) và `after_all` suite cuối restore
  `print = ZUL._vanillaPrint`; nếu thiếu, toàn bộ kết quả bị buffer nuốt.
- Không pin `EXPECTED_TOTAL` — runner Java tự map `result.ok` sang exit code.

### Gate 2 known gaps

- **`triggerEvent` silent no-op: FIXED upstream (0.2.1)** — nguyên nhân:
  `LuaManager.<clinit>` tự tạo `KahluaThread` riêng và gán vào
  `LuaManager.thread`; runner cũ không repoint field này → `IsMainThread()`
  false → event bị `QueueEvent` vĩnh viễn (diag 2026-11-20). 0.2.1 wire
  `LuaManager.thread` vào thread của runner + thêm regression spec
  `trigger_event_spec` phía testkit. Suite zul giữ real-dispatch specs
  (OnGameBoot/OnInitWorld) như pin thường trực của fix.
- **Ctx suy ra từ `isServer()`/`isClient()` không dùng được ở Gate 2**:
  statics thật đọc `GameServer.server`/`GameClient.client` — không bao giờ
  boot → luôn false bất kể `--ctx`. Ctx chỉ quan sát được qua
  `__PZ_MOD_INFO.ctx`; assertion chấp nhận giá trị hợp lệ (sp/client/server).

## Deliverables

| File                     | Purpose                                            |
| ------------------------ | -------------------------------------------------- |
| `run.lua`                | Consumer entry: config table -> `runner.run(cfg)`, exit code |
| `run_gate2.cmd`          | Gate 2 launcher: javac PzKahluaRunner + run specs_gate2 trên JAR thật |
| `stubs/zul2_stubs.lua`   | Stub riêng của zul2 (console capture, writeLog fail switch, frame stack, files leg, SandboxVars store, AddEvent cho 4 event thiếu allowlist) |
| `specs/zul_core_spec.lua`    | `zul2/zul.lua`: version, resolveLevel, formatting, sink routing, serialize, child logger |
| `specs/zul_sandbox_spec.lua` | `zul2/zul.lua`: loadSandboxOptions state machine, shouldApplySandboxSettings, effective level |
| `specs/zul_init_spec.lua`    | `zul2/zul_init.lua`: boot chain qua `Events.X._fire()` |
| `specs/zul_print_hook_spec.lua` | `zul2/zul_print_hook.lua`: mode dispatch, buffering/flush/rotation, Mechanism B attribution, latch, conflict check |
| `specs_gate2/zul_gate2_load_spec.lua`        | Gate 2: mod auto-exec parity trên Kahlua thật (`__PZ_MOD_INFO`, require identity, hook install) |
| `specs_gate2/zul_gate2_boot_spec.lua`        | Gate 2: boot chain trực tiếp qua API thật (sandbox mapping, unloaded guard) + real dispatch (OnGameBoot/OnInitWorld) |
| `specs_gate2/zul_gate2_print_hook_spec.lua`  | Gate 2: print hook smoke trên Kahlua thật |
| `TESTING.md`             | File này                                            |

## Mocking Strategy

- **Clean-room, không copy game Lua.** Stub chỉ sized đúng call sites của
  zul2; mỗi section trong `zul2_stubs.lua` trích dòng nguồn làm dẫn chứng.
- **No Invented APIs**: chỉ stub global mà zul2 thật sự đọc; strict pass sẽ
  bẫy mọi global/event ngoài danh sách.
- `writeLog` ghi vào `_pz_logs` (stub capture của testkit core), override
  thêm flag `__zul_writeLog_fail` để mô phỏng sink failure.
- Events mock có `_fire`/`_count` — init và probe chain được test bằng fire
  trực tiếp, không cần triggerEvent.

## Environment Audit

Globals được stub thêm ngoài core/packs của testkit:

| Global | Nguồn mô phỏng |
| --- | --- |
| `print` | capture + forward (`__console`) |
| `writeLog` | capture vào `_pz_logs` + fail switch |
| `SandboxVars` | store rỗng namespace-agnostic (SURFACE.md D6) |
| `getCurrentCoroutine`/`getCallframeTop`/`getCoroutineCallframeStack`/`getFilenameOfCallframe` | fake frame stack `__zul_frames` (stack/top/fail_get) |
| `getActivatedMods` | `ArrayList` (java pack) từ `__zul_files.activated` |
| `getModFileReader` | lookup `__zul_files.readers["<modID>|<path>"]` |
| `LuaEventManager.AddEvent("OnTickEvenPaused"/"OnSave"/"OnInitWorld"/"OnServerStarted")` | 4 event PZ — **đã có sẵn trong allowlist testkit upstream (0.1.1+, parity Gate 2 đã verify upstream)**; suite giữ call này vì `AddEvent` là cơ chế extend allowlist chính thức trong strict mode và idempotent khi tên đã tồn tại |

## Sequencing Constraints (print hook)

Mod mode xoá hết constraint sequencing per-process cũ (cache/latch/buffer
persist giữa các suite không còn): `reset_per_test` mặc định ON khi có `mod`
— runner wipe contract-require cache + clear Events trước mỗi test.

- **Module state fresh per test**: buffers, `basenameCache`/`sinkNameCache`
  và latch one-shot (`attributionBroken`, notice `degradeNoticeSent`) reset
  theo từng test — không cần basename caller khác nhau giữa các permod test,
  không cần thứ tự suite.
- **`before_each` restore `print = __print_capture` TRƯỚC khi re-require
  hook**: hook capture `print` lúc require, nên restore trước đảm bảo mỗi
  test wrap đúng 1 lần quanh capture (chain depth 1), không cộng dồn wrap.

## Findings

- **zul2 `identityWarned`: FIXED** — `local identityWarned = false` đã khai
  báo ở file scope (`zul_print_hook.lua`); identity-mismatch path giờ
  strict-safe (chưa có test riêng — thêm khi cần).
- **Testkit `mock()` no-arg: FIXED upstream (0.1.1)** — `__index` dead-code
  đã bỏ, đọc key lạ trả nil như Lua thuần. Suite giữ pattern `mock(fn)`
  (luôn truyền impl) — hợp lệ với mock mới, không cần gỡ.
- **Testkit allowlist 4 event PZ: FIXED upstream (0.1.1)** —
  `OnTickEvenPaused`/`OnSave`/`OnInitWorld`/`OnServerStarted` đã vào
  `events_list.lua` + verify Gate 2 parity. Suite giữ các call
  `LuaEventManager.AddEvent(...)` — idempotent khi tên đã có, giữ làm
  statement of intent.
- **Checker false-positive: 7 game-globals còn lại** (`SandboxVars` + 6
  frame/file APIs — stubbed trong `TESTS/stubs/` nhưng checker chỉ harvest
  core stubs) — item #3: cần cơ chế `--known <stub-dir>` ở checker trước khi
  gate được vào pre-push. Hiện chạy manual.

## Known Gaps

- `MAX_ROTATIONS=10` cap: chưa test (cần 10 lần 8MB).
- Flush throttle 2s (`flusher` trên `OnTickEvenPaused`): chưa test — specs
  flush qua `OnSave._fire()` (không throttle).
- Latch qua đường `pcall` error (`fail_get`): không test được độc lập vì latch
  permanence; resilience của `pcall(attributeWalk)` vẫn được chạy ngầm trong
  mọi test permod.
- Identity mismatch path (`ZUL._VERSION ~= "2.0.0"`): `identityWarned` đã fix
  (local declaration) nên path giờ strict-safe — chưa có test riêng, thêm
  khi cần.

## Extending

1. Pure logic trước; phụ thuộc mới → stub trước spec sau, ghi vào audit.
2. Spec map 1-1 module, suffix `*_spec.lua` (runner scanner chỉ nhận pattern này).
3. State reset trong `before_each`/`after_each`: mod mode + `reset_per_test`
   đã wipe require cache + Events → module state fresh per test; vẫn cần reset
   thủ công các global persist qua test trong `before_each` — `_G.SandboxVars`,
   `_pz_logs`, `__console`.
4. Stub generic dùng được cho mod khác → đề xuất đóng góp về testkit repo,
   không giữ trong `TESTS/`.
