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
- **pz_lua_testkit: pnpm dependency** — `pnpm add -D pz_lua_testkit`
  (hiện tại tarball:
  `file:<testkit path>/dist/pz_lua_testkit-0.1.1.tgz` vì
  repo testkit chưa public; khi public đổi thành version registry).
  `TESTS/run.lua` resolve qua candidate đầu tiên
  `node_modules/pz_lua_testkit` — không dùng `PZ_TESTKIT`, không link folder
  ngoài. Lưu ý: dep kiểu tarball = snapshot lúc pack — testkit đổi code thì
  chạy `pnpm pack` (trong checkout testkit) rồi `pnpm install` lại ở zul.
- Pin dependency: tarball `pz_lua_testkit-0.1.1.tgz` @ 2026-11-16 02:15
  (= development `5d8d200`: mock no-arg fix + 4-event allowlist đã vào).
  Khi bump → `pnpm install` + chạy lại full suite.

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

## Deliverables

| File                     | Purpose                                            |
| ------------------------ | -------------------------------------------------- |
| `run.lua`                | Consumer entry: config table -> `runner.run(cfg)`, exit code |
| `stubs/zul2_stubs.lua`   | Stub riêng của zul2 (console capture, writeLog fail switch, frame stack, files leg, SandboxVars store, AddEvent cho 4 event thiếu allowlist) |
| `specs/zul_core_spec.lua`    | `zul2/zul.lua`: version, resolveLevel, formatting, sink routing, serialize, child logger |
| `specs/zul_sandbox_spec.lua` | `zul2/zul.lua`: loadSandboxOptions state machine, shouldApplySandboxSettings, effective level |
| `specs/zul_init_spec.lua`    | `zul2/zul_init.lua`: boot chain qua `Events.X._fire()` |
| `specs/zul_print_hook_spec.lua` | `zul2/zul_print_hook.lua`: mode dispatch, buffering/flush/rotation, Mechanism B attribution, latch, conflict check |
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
| `LuaEventManager.AddEvent("OnTickEvenPaused"/"OnSave"/"OnInitWorld"/"OnServerStarted")` | 4 event PZ thật chưa có trong allowlist testkit — **cơ chế extend allowlist chính thức trong strict mode** (đã verify testkit-owned, fix planned upstream + Gate 2 parity) |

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
