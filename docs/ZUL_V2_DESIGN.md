# ZUL v2 Design — print hook foundation + production hardening (`zul2`)

> **TRẠNG THÁI: FINAL — đã implement trên v2-dev (tasks 1-7), chờ in-game verification.** Worktree
> `<worktree>`, branch `v2-dev`.
> Nền móng print hook đã implement + verified (design: `docs/PRINT_HOOK_DESIGN.md` — vẫn là
> base spec cho cơ chế hook). Doc này định nghĩa **v2 như một sản phẩm**: restructure + hardening + ship.

## 1. Mission & why

- **Mission A (bản này):** ship print hook (đã verified runs 1-6) như **ZUL v2.0.0** qua Workshop item
  **mới** (`zul2`), kèm production hardening: benchmark, dedicated verification, boot-behavior fix,
  conflict policy, v1-compat, packaging.
- **Mission B (roadmap sau 2.0.0):** rotation nâng cao (retention/compression), log viewer in-game,
  sink registration API, boot-config file, multi-language, per-mod level qua hook.

## 2. Identity & shipping

| Hạng mục | Quyết định |
|---|---|
| Mod id | `zul2` (workshop item mới, KHÔNG publish cùng id với v1) |
| Display name | đề xuất "ZUL 2 — Zomboid Unified Logging" (user chốt lúc packaging) |
| Version | `modversion=2.0.0`, `versionMin=42.13.1` |
| `incompatible=` | `\zul` — **bắt buộc** (xem §3: subfolder layout bỏ cơ chế last-mod-wins → đây là lớp chặn duy nhất cho dual-enable ở ModSelector) |
| `require=` | không tự require v1; **consumer** khai `require=\zul2` (framework pattern — `require=` là cơ chế ordering duy nhất engine enforce, AGENTS.md §1.6) |

## 3. Dual-install & identity

Cơ chế engine (verified): subfolder layout nghĩa là **không còn file collision** với v1 → nếu user
force cả hai qua server ini, **cả hai cùng chạy → double print hook**. Ba lớp phòng:

1. `incompatible=\zul` — chặn dual-enable ở ModSelector (lớp chính).
2. **Identity bootstrap:** `zul2/.../zul_print_hook.lua` là file unique-of-v2, luôn chạy bất kể
   order. Nó kiểm tra module nhận từ `require("zul")`: nếu thiếu marker `ZUL._VERSION == "2.0.0"`
   (tức shim bị v1 đè / môi trường lộn xộn) → **WARN to một lần** + hook vẫn hoạt động trên module
   có được. Không im lặng.
3. **Schema parity:** mọi sandbox option cũ giữ nguyên type/numValues (`ZUL.*` table name không đổi)
   — schema drift gây clamp ping-pong qua `updateFromLua()` (verified). Option mới (`ZUL.PrintHookMode`)
   thêm vào với fallback Lua-side (đã có).
4. **`loadModAfter=\zul`** cũng khai báo trong mod.info v2 [expert round 4, APPROVED]: zero runtime
   effect (chỉ bias UI Auto Sort) nhưng khi user dùng Auto Sort, v2 nằm dưới v1 → thắng slot
   `require("zul")`. Harmless.
5. **Runtime bypass docs [expert round 4]:** Java engine (`loadMods`/`ActiveMods`) KHÔNG enforce
   `incompatible=` — 3 kịch bản dual-run: server ini `Mods=`, require-connivance, mods.txt thủ công.
   `incompatible=` bidirectional ở **ModSelector UI** (khai một chiều, chặn hai chiều — verified)
   → quyết định "no patch v1" được xác nhận đúng. **Hot-patch KHÔNG vào A** (WARN-only đủ:
   v2.0.0 không thêm public API mới — hook degrade graceful trên module v1, `printHookMode` nil →
   unified); hot-patch module functions khi marker thiếu → B-roadmap khi API v2 lớn dần.

## 4. Skeleton (AGENTS.md §1.2/§9.2 compliant)

```
zul2/
  common/
    mod.info                              # id=zul2, metadata version-independent
    media/lua/shared/translate/en/...     # sandbox.json + mod.json + sandbox_en.txt (EN)
  42/
    mod.info                              # modversion=2.0.0, incompatible=\zul
    media/sandbox-options.txt             # VERSION=1 header + 4 option (schema parity với v1)
    media/lua/
      shared/
        zul.lua                           # COMPAT SHIM: `return require("zul2/zul")` — seam duy nhất cho require("zul")
      shared/zul2/
        zul.lua                           # framework module thật (ZUL._VERSION = "2.0.0")
        zul_init.lua                      # lifecycle (5-event chain như hiện tại)
        zul_print_hook.lua                # print hook (unique basename — identity file)
```

- **Không tạo** `client/zul2/_client_init.lua` / `server/zul2/_server_init.lua`: toàn bộ ZUL là
  shared-by-design (chạy mọi env, event chain phủ cả hai bên) — entry tách side chỉ thêm vỏ rỗng.
  [design call — rulebook nói entry SHOULD tồn tại khi có code side-đó]
- Load order xác nhận: `shared/zul.lua` (shim) sort trước `shared/zul2/*` → shim `require` pre-load
  module thật → `LoadDirBase` skip (đã trong `LuaManager.loaded`) → module chạy đúng 1 lần. Consumer
  gọi `require("zul")` bất cứ lúc nào cũng trúng shim/cached module.
- Re-sync khi move: `HOOK_CHUNKNAME = "zul_print_hook.lua"` giữ nguyên (basename); `mapLegOk` probe
  đổi thành `getModFileReader("zul2", "media/lua/shared/zul2/zul.lua", false)`.

## 5. v2 delta trên nền print hook (base spec: PRINT_HOOK_DESIGN.md)

### 5.1 Boot passthrough fix (diệt quirk "NO !")
- Trước settings load (`printHookMode == nil`): **passthrough `vanillaPrint(...)`** như mode=off
  (trước đây nil → unified). Hệ quả: print load-time/main-menu không bị capture ở MỌI mode — chấp
  nhận, docs ghi rõ. Print evil là spam in-game; mất capture menu không tổn hại mục tiêu.
- Scenario `zul_test_print_hook.lua` cập nhật kỳ vọng (load-time print → console).

### 5.2 Size-aware rotation (APPROVED — diệt hệ quả 10MB recreate)
- Engine recreate file ở >10000 KB mất toàn bộ nội dung cũ (F9). Dưới print-evil (~1MB/s) file
  print nổ cap mỗi ~10-15s — ZUL phải tự rotate chủ động.
- Cơ chế (zero extra Java call): mỗi sink buffer cộng `bytes += #line + 1` lúc append (free);
  tại flush: nếu `bytes >= ROTATE_BYTES (9,000,000)` → append boundary line
  `--- rotated: size limit ---` vào buffer, flush, rồi **đổi tên sink** `base .. "_" .. seq`
  (seq từ 2), reset counter. Engine không bao giờ tự recreate file ZUL.
- Áp cho cả unified lẫn per-mod sink (counter per buffer, đã có cấu trúc).
- Tên file kết quả: `<ts>_ZUL_Prints.txt` → `<ts>_ZUL_Prints_2.txt`...; per-mod tương tự.
- Sanitize: seq suffix là số — `FileName.sanitize` không đụng.
- **Phạm vi [builder-check Q3 — call của author]: rotation CHỈ phủ print sinks (buffered).**
  `ZUL.logImpl` ghi trực tiếp từng call (không buffer) — file structured (`<ts>_ZUL.txt`,
  `<ts>_<modID>.txt`) vẫn chịu engine recreate ở 10MB → **giới hạn được docs** (§8 điều chỉnh).
  Route logImpl qua buffer = đổi semantics API (immediate → delayed flush) → B-roadmap.
- **Hardening [expert round 4, APPROVED]:** `MAX_ROTATIONS = 10` — `LoggerManager.s_loggers`
  giữ một PrintStream mở **mỗi tên logger vĩnh viễn**; rotate vô hạn = cạn file descriptors trên
  dedicated chạy nhiều ngày. Hết cap → ghi tiếp file cuối (engine recreate nó — chấp nhận).
  Ngưỡng 9MB → **8MB**, counter **+32 padding mỗi writeLog call** (timestamp prefix + ` .` +
  `\r\n` ≈ 26-30 bytes; `#str` = UTF-16 units trong khi đĩa là UTF-8).

### 5.3 Conflict policy (directive: "checking other hooks and WARN, no silent pass")
- Tại `OnGameBoot` (sau khi mọi shared file load): nếu `print ~= hookedPrint` (ai đó đã wrap sau
  ZUL trong load) → **WARN một lần**: `[ZUL] print() was wrapped by another mod after ZUL — chain
  preserved, ZUL sink may not see all prints`. Không im lặng; không un-wrap.
- Wrapper cài TRƯỚC ZUL: không detect được — chain vẫn giữ (vanillaPrint của ta = wrapper của họ);
  docs ghi rõ giới hạn.

### 5.4 Latch WARN (deferred minor #5 — USER problem)
- `attributionBroken` latch giữa session → **one-shot WARN** qua unified sink: nguyên nhân + hậu quả
  (print rơi unified), đối xứng với notice lúc probe.

### 5.5 Benchmark (chưa có số — IN-GAME only [expert round 4, APPROVED])
- Mở rộng `zul_test_performance`: 4 kịch bản — vanilla print baseline / unified / permod /
  permod + GlobalLogLevel=WARN (drop path).
- **Chỉ đo in-game trên Kahlua2**: chi phí thật nằm ở Lua↔Java bridge (reflection/invoker) +
  GC pressure từ string/table ngắn hạn — plain Lua runner không đại diện; 10^4-10^5 vòng sau
  JIT warm-up; **tách case** filtered/buffered vs flush (`writeLog`).
- Deliverable: số liệu vào README (claim "≤ vanilla").

### 5.6 Dedicated server verification
- Protocol: shared load, probe chain (`OnServerStarted`), flush `OnSave`, file sink server-side,
  rotation hoạt động server-side.

### 5.7 Packaging
- README badge + Changelog nội bộ (#4) cập nhật 2.0.0; workshop/content prep; changelog entry
  v2.0.0 (liệt kê: print hook, rotation, boot behavior, incompatible, migration note).

### 5.8 Dev hygiene (1 commit)
- Minors #1 (scenario comment 4/4), #2 (zul.lua-reload-first double-wrap — thêm note/defense nếu
  rẻ), #3 (`#SUB_FOLDERS`), #8 (normalize test với id ký tự lạ trong scenario).

## 6. Compat & migration (v1 → v2)

- **API:** `require("zul")` giữ nguyên shape + thành viên cũ; mới chỉ thêm. `ZUL.logImpl`,
  `ZUL.log` semantics không đổi.
- **Sandbox:** `ZUL.*` schema parity; save cũ load → `PrintHookMode` nhận default (verified: SP bin
  + MP sync flow đều an toàn).
- **Migration note cho user v1:** cài `zul2`, ModSelector sẽ chặn bật cùng v1 (`incompatible`) →
  tắt v1; không cần migrate save; sandbox option mới nhận default.

## 7. Goals / Non-goals / Anti-goals

- **Goals:** 3 mode verified production; lag claim có số; dual-install an toàn; không mất log ngoài
  giới hạn đã docs; skeleton theo rulebook.
- **Non-goals (B-roadmap):** rotation nâng cao (retention/compression), viewer, sink API,
  boot-config, multi-language, per-mod level qua hook.
- **Anti-goals:** throw vào caller; mutate global state ở hot path (bài học `PauseBuggedModList`);
  silent degrade; per-print Java call vượt vanilla ở Unified.

## 8. Limitations (đã docs, không fix trong A)

- Menu/MP-quit mất ≤ buffer cuối; **file structured (`<ts>_ZUL.txt`, `<ts>_<modID>.txt`) vẫn chịu
  engine 10MB recreate** — rotation chỉ phủ print sinks (§5.2 scope); wrapper cài trước ZUL không
  detect được; normalize per-mod tên file đã có nhưng chưa exercise với id thật ký tự lạ.
- Rotation cap 10: file cuối (`_10`) vẫn chịu engine recreate khi tự vượt 10MB — chấp nhận.
- Dual-install qua server ini/require-connivance bypass `incompatible=` (Java không enforce) —
  identity WARN là lớp cuối; stale v1 hook behavior trong order [v1,v2] được docs (§10 Q2).

## 9. Verification plan

**Pyramid 3 tầng — tầng testkit DEFERRED [user decision 2026-11-12]:** `pz_lua_testkit`
(<testkit path>, đang phát triển) sẽ cung cấp gate 1 (lua5.1 + stubs, CI)
và gate 2 (Kahlua2 thật qua reflection) — specs cho pure core (`basenameOf`, `resolveBasename`,
`sinkNameFor`, rotation counter, cap walk) **chờ testkit integrate**. Pure-core extraction
(tách logic không-Java thành hàm nhận tham số) **vẫn làm trong restructure** — structural prep.
Hiện tại **in-game là gate ACTIVE** cho mọi verification dưới đây:

1. Benchmark 4 kịch bản (5.5) — Unified ≤ vanilla, số liệu vào README.
2. Dedicated server (5.6).
3. Dual-install test: force cả v1+v2 qua server ini → identity WARN xuất hiện, không double-hook
   crash; ModSelector chặn khi `incompatible=`.
4. Rotation test: spam scenario đến ≥ 9MB → boundary marker + file `_2` xuất hiện, không mất dòng.
5. Boot fix: mode=Disabled + load-time print → console (không vào file).
6. Latch WARN: gây thread-mismatch (khó — chấp nhận kiểm qua code review + unit-ish scenario).

## 10. Builder-check resolutions (author calls)

| Q | Câu hỏi | Resolution |
|---|---|---|
| Q1 | Test mods bind id nào cho v2? | `zul_test*/42/mod.info` → `require=\zul2`; **re-exclude** khỏi Workshop build (config gốc trước 075ff32). Dev-alias cục bộ (zul_dev/zul_test_dev junctions) là việc của máy dev, không ràng buộc repo |
| Q2 | Dual-install acceptance bar theo mod-list order (WARN không fire mọi order) | **Chốt: WARN phải fire MỌI order** — identity/conflict check đăng ký NGOÀI guard `firstInstall` (one-shot flag riêng). Order [v1,v2] (v1 stale hook chạy silent): boot-check bắt `print ~= hookedPrint` → WARN + docs ghi "stale v1 hook behavior" làm limitation. KHÔNG takeover re-wrap (double-logging) — B-roadmap. Duplicate sandbox option rows khi force-enable → observed-and-documented |
| Q3 | Rotation phủ logImpl không? | **Print sinks only** (§5.2 scope); logImpl giữ immediate write; §8 sửa wording; buffered structured logs → B-roadmap |
| Q4 | `incompatible=` one-directional → v1 companion patch? | **THEIRS — đã trả lời: KHÔNG patch v1.** Dual-enable một hướng qua server ini vẫn khả thi → docs limitation; identity WARN (lớp ngoài guard) là lớp cuối. Planning vẫn verify enforcement direction (expert/$V) để docs chính xác |
| Q5 | workshop/content prep cho item thứ 2? | **THEIRS — đã trả lời: swap `workshop.id` trong project.json lúc publish v2** (v1 không re-upload). Artifact: zul2 own changelog entry trong `workshop/changelog.txt` (v2.0.0 đầu file); project.json publishing wiring là việc lúc upload |
| Q6 | Attribution walk ceiling (base spec: 5 examined frames) | **RATIFIED: 12** — run 5 debug đặt caller ở examined 6 (sawHook=true, basename=nil), nên cap 5 bị silent unattribute mỗi print; 12 giữ hard bound (~24 Java calls worst case, opt-in mode) và phủ nested print wrappers |

Precondition cho planning: verify `incompatible=` enforcement direction + `OnGameBoot` timing qua $V
(hoặc ask-expert round) — cần user cấp path/permission.
