# Gate 1 mod mode migration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển suite gate1 zul2 sang testkit mod mode (engine load order + per-test fresh module state) theo design `docs/GATE1_MOD_MODE_DESIGN.md`.

**Architecture:** `run.lua` cấp `mod = zul2/` → runner tự auto-exec zul2 theo engine LoadDirBase order qua contract require; `reset_per_test` mặc định bật → cache+Events wiped per test → specs re-capture/re-require trong `before_each`. Stubs persist.

**Tech Stack:** Lua 5.1 (zul), pz_lua_testkit `overnight/phase3` @ `e8deeb9`.

**Spec:** `docs/GATE1_MOD_MODE_DESIGN.md` (D1-D6).

## Global Constraints

- Không sửa code `zul2/` (design Non-goals).
- Suite phải green 53/53 ở cả 4 cấu hình: sp / client / server / `--strict`.
- `PZ_TESTKIT=<testkit path>` khi chạy.
- Không commit — user review trước.
- StyLua 4-space, 100 col, snake_case.

## Review Focus

1. **Print chain growth** — nếu quên restore `print = __print_capture` trước re-require hook, mỗi test chồng thêm 1 tầng hook; test flush-fail sẽ thấy chunk đi vào buffer thế hệ trước thay vì console. Task 2 pin behavior này.
2. **Auto-exec state sau reset đầu tiên** — mod auto-exec chạy 1 lần ở setup; reset per test xóa cache + Events → init phải re-require per test, nếu không mọi fire của init spec là no-op im lặng. Task 3 pin.
3. **Strict mode với re-require trong before_each** — `require` phải resolve được dưới strict guard (mod loader roots, không phải lua_path); thiếu là `PZ_STRICT: unknown global` hoặc soft-fail nil. Task 5 (strict run) pin.
4. **Events `_count` exact** — reset_events clear per test; nếu bất kỳ module nào khác còn auto-require, counts lệch. Task 3 assert `== 1`.
5. **SandboxVars stale qua mod auto-exec** — initializeZUL chạy tại setup đọc SandboxVars lúc stub vừa tạo (rỗng) ✓, nhưng spec fixture phải set TRƯỚC fire; stale giữa các suite vẫn wiped vì spec reset `_G.SandboxVars = {}` per test. Task 2/3 giữ wipe.

---

### Task 1: run.lua mod config + stub expose print capture

**Files:**
- Modify: `tests/run.lua`
- Modify: `tests/stubs/zul2_stubs.lua`

**Interfaces:**
- Produces: config `{ mod, stub_packs, stubs, specs }` (bỏ `lua_path`); `_G.__print_capture` (hàm capture print của stub) cho Task 4.

- [ ] **Step 1:** Sửa `tests/run.lua` — `cfg` thêm `mod = HERE .. "/../zul2"`, bỏ `lua_path`; giữ `stub_packs`, `stubs`, `specs`, arg parsing (`--strict`, ctx) nguyên.
- [ ] **Step 2:** `tests/stubs/zul2_stubs.lua` — trong section console capture, thêm `_G.__print_capture = <capture fn>` (giữ forward + `__console` như cũ).
- [ ] **Step 3:** Chạy `PZ_TESTKIT=... tests/run.lua` — mong đợi: suite CHẠY qua mod loader (PZ_REQUIRE hoạt động), một số spec fail do stale-capture (được sửa ở Task 2-4). Không cần green ở đây.

### Task 2: core + sandbox specs — re-capture per test

**Files:**
- Modify: `tests/specs/zul_core_spec.lua`
- Modify: `tests/specs/zul_sandbox_spec.lua`

**Interfaces:**
- Consumes: contract require của mod loader (Task 1); `_G.SandboxVars` reset per test.

- [ ] **Step 1:** Cả 2 file: bỏ `local ZUL = require("zul")` file-top → `local ZUL` + trong `before_each`: `ZUL = require("zul")`.
- [ ] **Step 2:** core spec: bỏ `origLogImpl` + restore trong `after_each` (module fresh per test, mock leak tự tiêu); giữ `mockImpl()` wrapper (testkit bug chưa fix).
- [ ] **Step 3:** sandbox spec: giữ reset `_G.SandboxVars = {}` trong `before_each`; bỏ reset thừa đã được module-fresh đảm bảo (giữ lại nếu không chắc — an toàn hơn).
- [ ] **Step 4:** Chạy sp — 2 file này green trước khi sang Task 3.

### Task 3: init spec — re-require + exact counts

**Files:**
- Modify: `tests/specs/zul_init_spec.lua`

- [ ] **Step 1:** Bỏ require file-top; `before_each`: `ZUL = require("zul")` rồi `require("zul2/zul_init")` (re-register sau reset_events).
- [ ] **Step 2:** Registration assertions: `_count() == 1` exact cho OnGameBoot/OnInitGlobalModData/OnInitWorld/OnGameStart (không còn leakage — hook suite không re-require trong context này).
- [ ] **Step 3:** Bỏ arm hook-stack trong `before_each` (D-design: interaction init/probe chết vì hook không còn auto-registered sau reset). Giữ `after_each` reset SandboxVars.
- [ ] **Step 4:** Chạy sp — green.

### Task 4: print hook spec — restore print + fresh module per test

**Files:**
- Modify: `tests/specs/zul_print_hook_spec.lua`

- [ ] **Step 1:** Bỏ require file-top. `before_each` thứ tự: `print = __print_capture` (restore base) → `resetHookState()` + `_G.SandboxVars = {}` + wipes → `require("zul2/zul_print_hook")` (fresh exec, wrap đúng 1 tầng).
- [ ] **Step 2:** Bỏ flush-leftover ở đầu `before_each` (buffer per-test fresh — không còn leftover); bỏ prefix-match `isUnified` → assert category `"ZUL_Prints"` exact.
- [ ] **Step 3:** Giữ `armAttribution` (fire = probe + conflict check, init không còn registered → sạch); latch/notice tests giờ độc lập per test — không đổi thân test, chỉ dọn constraints comment.
- [ ] **Step 4:** Chạy sp — green (lưu ý Review Focus #1: flush-fail test phải thấy chunk trong console).

### Task 5: docs + verification matrix

**Files:**
- Modify: `tests/TESTING.md`

- [ ] **Step 1:** TESTING.md — mục Quick Run thêm config `mod`; Sequencing Constraints thu gọn (bỏ: buffer persist/rotation suffix, SandboxVars-over-mode — thay bằng contract mod mode + reset per test + print restore); Findings giữ nguyên (mock no-arg + 4 events vẫn chưa fix upstream); pin phase3 `e8deeb9` đã có từ task A.
- [ ] **Step 2:** Chạy đủ 4 cấu hình (`""`, `client`, `server`, `--strict`) — tất cả `total=53 passed=53 failed=0`.
- [ ] **Step 3:** Báo cáo user để review — KHÔNG commit.
