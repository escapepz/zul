# Gate 1 testsuite → testkit mod mode (short design)

## Intent

Chuyển suite gate1 của zul2 từ kiểu nạp "lua_path + require thủ công" sang
**mod mode** của testkit (`overnight/phase3`): mod tự auto-exec theo thứ tự
tải engine LoadDirBase thật, require đi qua contract require
(`PzRequire`), và trạng thái module **mới per-test** qua
`reset_per_test` (mặc định bật khi có `mod`). Mục tiêu: fidelity với in-game
cao hơn và xóa lớp bug "state leak giữa các suite" (stale SandboxVars, buffer
persist, latch one-shot) từ gốc thay vì vá từng chỗ.

## Goals

- `run.lua` config: `mod = <zul2>/`, bỏ `lua_path` (loader tự cấp require
  roots), giữ `stub_packs`/`stubs`/`specs`.
- Per-test fresh module state: spec re-capture `ZUL` trong `before_each`
  (`ZUL = require("zul")`) thay vì giữ cached module từ file-load time.
- Xóa các workaround không còn cần thiết: prefix-match category
  (`ZUL_Prints_2`), arm hook-stack trong init suite (notice latch), các
  reset state thừa.
- Suite green giữ nguyên ngữ nghĩa: 53 tests ×4 cấu hình (sp/client/server/
  strict).

## Non-goals

- Không đụng code zul2 (`zul2/` giữ nguyên).
- Không adopt Umbrella serve mode (đợi testkit Q10 migrate xong MAF/JASM).
- Không đổi khối lượng test — chỉ thay đổi cơ chế nạp/reset.

## Approaches đã cân nhắc

1. **Giữ lua_path + require thủ công** (hiện trạng): chi phí 0 nhưng giữ
   nguyên cả lớp state-leak workaround và thứ tự nạp không phải engine order.
2. **Mod mode + specs ở `zul2/TESTS/`** (convention testkit): fidelity cao
   nhất nhưng `TESTS/` nằm trong mod dir — rủi ro packaging workshop
   (pzstudio build) và tách `tests/` khỏi self-contained.
3. **Mod mode + specs giữ ở `tests/specs/`** (explicit `config.specs` thắng
   TESTS default — đã đọc trong runner.lua step "load specs"): chọn cái này.
   Self-contained `tests/`, không đụng packaging, vẫn nhận đủ engine order +
   per-test reset.

## Các quyết định đã chốt

- **D1** — specs giữ `tests/specs/`, truyền explicit `specs` trong config.
- **D2** — print re-wrap: mod auto-exec + per-test reset khiến
  `zul_print_hook` re-executes per test và wrap `print` chồng tầng (pzrequire
  không restore pristine print). Fix ở stub: expose `_G.__print_capture`
  (hàm capture của stub); print-hook spec restore `print = __print_capture`
  trong `before_each` SAU global reset tier → chain depth luôn 1.
- **D3** — `reset_per_test` để mặc định (bật khi có `mod`); `keep()`/`provide()`
  không dùng ban đầu.
- **D4** — Events được `reset_events` clear per-test → init spec re-require
  `zul2/zul_init` trong `before_each` để re-register; `_count` assertions
  giờ exact (không còn registrant leakage từ suite khác).
- **D5** — `mod.info` không có `require=` → không cần `PZ_MOD_PATH`.
- **D6** — stubs (`tests/stubs/`) load trước mod auto-exec (runner step
  order) và không bị reset đụng → capture console + fail-switch + frame
  stack persist; chỉ `SandboxVars`/`_pz_logs`/`__console` vẫn wipe trong
  `before_each` như cũ.

## Còn lại cho builder

- Sửa `tests/run.lua` (config `mod`), expose `__print_capture` trong stub.
- Điều chỉnh 4 spec file theo D2/D4/D5 (re-capture + re-require trong
  `before_each`, bỏ workaround chết).
- Chạy 4 cấu hình; cập nhật `tests/TESTING.md` (pin, mod mode contract,
  sequencing constraints thu gọn).
- Không commit — user review.
