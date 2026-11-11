# Design: Print Hook — chặn `print` toàn cục → file log (ZUL v1.3.0)

> **TRẠNG THÁI: FINAL — mọi câu hỏi đã đóng (builder check 7/7), chờ user approve để sang
> writing-plans.** Worktree `<worktree>`,
> branch `feat/print-hook`, base ece44c0. Doc này thay cho draft
> `docs/PRINT_HOOK_DESIGN.md` (đã xoá).

## 1. Intent & why

Các mod spam `print()` ("print evil") gây lag trên MP server (mỗi print = 1 Java call qua
stdout proxy → console.txt) và làm console.txt thành đống khó tra. ZUL sẽ hook global
`print`, đưa output vào **file log thay vì console**, tách file theo mod nguồn khi xác định
được, với nguyên tắc **không bao giờ mất log**: mọi failure degrade về lớp dưới, không drop,
không throw vào code của mod gọi print.

## 2. Goals / Non-goals / Anti-goals

**Goals**
- Unified sink luôn hoạt động (default on): mọi `print` → 1 file log thay vì console.
- Per-mod attribution (opt-in): file riêng per mod, dùng mod ID.
- Chi phí per-print ở Unified mode ≤ chi phí vanilla print.
- Lever giảm lag mạnh: `GlobalLogLevel ≥ WARN` → print bị drop hẳn (tận dụng gate có sẵn).
- Chạy đủ SP + MP client + dedicated server (file `shared/`).

**Non-goals**
- Không chặn `DebugLog`/Java-side logging (bypass hoàn toàn).
- Không chặn mod cache `local print = print` trước khi ZUL load (load order — user quyết).
- Không thay đổi `ZUL.logImpl`/public API của ZUL.
- Không làm UI xem log; không quản lý log multi-session (file session-scoped là by design).

**Anti-goals (vi phạm = thất bại dù kỹ thuật chạy được)**
- Throw lỗi vào code của mod gọi print.
- Mutate global state của game khi chạy hot path (điểm từng gần giết Mechanism A — xem §4).
- Chi phí per-print vượt vanilla khi attribution không được opt-in.

## 3. Constraints

- Kahlua2 Lua 5.1: không `debug.*`, không `_G`, không `os.*`/`io.*`; `select`/`table.wipe` OK.
- AGENTS.md là authority: StyLua 100 col / 4-space / LF; filename `snake_case.lua`; localize
  stdlib/Java globals; counter riêng không `#t`; event idempotent; không chạy build/lint/watch
  khi user không yêu cầu; không test framework → verification in-game qua `pnpm watch`.
- API phải tra Umbrella (`.libraries/library`) trước khi dùng.

## 4. Engine facts đã verify (decompiled source, 3 round ask-expert)

| # | Fact | Nguồn |
|---|---|---|
| F1 | `debug` lib không tồn tại (`LuaManager.java:96-115,1095`) | [src] |
| F2 | **Chunkname vs prototype fields** (CORRECTED in-game run 2, 2026-11-12): `getFilenameOfCallframe` trả `prototype.filename` = `FuncState.currentfullFile` = **FULL PATH** dạng `"media/lua/shared/x.lua"` (separator `/`), KHÔNG phải basename — basename nằm ở `prototype.file` = `currentFile` (:1352); chunkname basename chỉ là arg truyền vào `loadis` (:1369); null khi Java frame (:6285-6288). Bằng chứng: run 2 `callframeOk=false, mapLegOk=true` khi so sánh thẳng với basename; `toString2` verbatim làm `filename:replace("/", File.separator)` + check `contains("\mods\")` — chỉ hợp lệ nếu filename là path. Mọi so sánh/probe phải derive basename (helper `basenameOf` trong hook) | [src verbatim + in-game] |
| F3 | Callframe APIs KHÔNG gate `Core.debug`, chạy production: `getCurrentCoroutine` (:3711-3714), `getCallframeTop` (:6512), `getCoroutineCallframeStack(c,n)` (:6537-6540) | [src] |
| F4 | Thread caveat: `getCurrentCoroutine` hardcode `LuaManager.thread` (:3713) → cần self-validate | [src] |
| F5 | `writeLog(name, logs)` = per-name file: `<cache>/Logs/[ts]_<sanitized-name>.txt`, PrintStream **flush mỗi call**, không ra console.txt, format `[dd-MM-yy HH:mm:ss.SSS] <logs> .` (multi-line đi nguyên xi 1 record), cap 10000 KB recreate mất cũ, `FileName.sanitize` lo ký tự (`LuaManager.java:7744-7747`, `LoggerManager/ZLogger`) | [src] |
| F6 | `getFileWriter` whitelist `{ini,cfg,txt,log,json}`, tự mkdirs parent, PrintWriter không autoFlush, **không có flush() cho Lua** → không dùng | [src] |
| F7 | **`LuaClosure.toString2` (nằm dưới `getLuaStackTrace`) MUTATE `PauseBuggedModList`** (`LuaClosure.java:41-69`): mỗi frame mod → `rawset(mod.getName(), true)` → vanilla pause-screen gắn cờ bugged mod. Tag = `Mod.getName()` = display name từ `mod.info` (translation-able, ≠ ID). Hai format khác nhau: ` | MOD: <name>` (toString2) vs `(MOD:<name>)` (StackTraceElement) | [src, verbatim] |
| F8 | `loadstring` không expose cho Lua — probe `type(loadstring)` trước khi gọi | [src] |
| F9 | `Events.OnSave` tồn tại; `getTimestampMs`, `select` safe | [stub/src] |

## 5. Approaches (đã laid out, user đã chọn)

Ba cách xây attribution, sàn chung là unified sink (mọi cách đều rơi về unified khi fail):

| Cách | Cơ chế | Ưu | Nhược |
|---|---|---|---|
| **A. Parse `MOD:` từ `getLuaStackTrace`** | trace string per print | code ngắn, "native mod tag" | đắt (full-stack string mỗi print); format từng là [inference] |
| **B. Callframe walk + lazy map** | `getCurrentCoroutine` + `getCallframeTop` + walk ≤5 frame + `getFilenameOfCallframe` → basename → map qua `getModFileReader` probe | rẻ (~2-6 Java calls, không build string), verified production-safe, tự validate thread | basename collision → ambiguous → unified; ~80 dòng map code |
| **C. Hybrid probe A→B** | runtime probe chọn A, fail thì B | "A rẻ code" nếu format ổn | 2 code paths + 2 failure surfaces |

**Quá trình quyết định (ghi nguyên vẹn):** user ban đầu chọn C (hybrid) và yêu cầu kiểm tra
tính an toàn của A. Round 3 decompile được jar kahlua và **VETO A**: (1) `toString2` mutate
`PauseBuggedModList` — per-print sẽ gắn cờ bugged cho mọi mod hay print (anti-goal §2);
(2) tag là display name ≠ mod ID → collision + translation drift, không validate được ngược;
(3) hai format khác nhau theo code path. User xác nhận flip về **B-only**.

**Đã chọn: B-only.** A bị loại hoàn toàn (kể cả làm fallback — cùng side effect per-print).

## 6. The how — phần đã quyết định

### 6.1 Modes (sandbox option — user đã chọn enum)

`ZUL.PrintHookMode` enum: `1=Disabled, 2=Unified (default), 3=PerMod`. Fallback-to-unified là
bắt buộc (kiến trúc, không phải option).

| Mode | Hành vi |
|---|---|
| 1 | print → `vanillaPrint` (như vanilla) |
| 2 | mọi print → buffer → `writeLog("ZUL_Prints", chunk)` — không gọi attribution |
| 3 | B walk → modID → `writeLog(modID, chunk)`; B fail/ambiguous/broken → unified sink |

### 6.2 Install & anti-recursion

- File mới `zul_print_hook.lua` (shared/, sort sau `zul_init.lua` → mọi env chạy, cài hook
  tại top-level = sớm nhất).
- `vanillaPrint = print` capture **1 lần**, guard `ZUL._printHookInstalled`, giữ gốc trên
  `ZUL._vanillaPrint` (hot-reload không double-wrap).
- `print = hookedPrint` gán trực tiếp global (KHÔNG qua `_G`).
- `_log(usePrint=true)` trong `zul.lua` đổi sang `vanillaPrint` để `ZUL.log` giữ nghĩa console.
- Hook body bọc `pcall`; lỗi → passthrough `vanillaPrint` (không throw vào caller).
- Hook KHÔNG BAO GIỜ gọi `print`; mọi ghi đi qua buffer → `writeLog`.

### 6.3 Hot path (Unified & PerMod dùng chung)

- Format như vanilla: `tostring` từng arg, join `"\t"` (`select("#", ...)`).
- Buffer per-sink: map `sinkName → {n, lines...}`, counter riêng (không `#t`), tái dùng table.
- **Flush triggers (builder-check Q6 — call của author):** print path CHỈ check counter
  `n >= 100` (không gọi Java); time check `getTimestampMs() - lastFlushMs >= 2000` nằm
  **độc quyền trong OnTick-flusher** → per-print không tốn thêm Java call nào ngoài vanilla.
- Flusher event: **`Events.OnTickEvenPaused`** (throttle getTimestampMs 2s, early-return khi
  rỗng) thay vì OnTick — phủ cả pause; [builder-check Q3] main-menu/MP-quit-to-desktop vẫn
  có thể mất ≤ buffer cuối (không có sự kiện exit đã verify) — ghi rõ trong README, giới hạn
  được chấp nhận #4.
- **Flush failure policy [builder-check Q7 — call của author]:** `writeLog` gọi trong pcall;
  fail → degrade chunk qua `vanillaPrint` một lần + clear buffer (rate bị giới hạn bởi nhịp
  flusher 2s — không spam console per print, không mất dòng, memory bounded).
- Flush = **1 call `writeLog(<sinkName>, <chunk đa dòng>)`** (F5: per-name file, flush
  Java-side mỗi call — batching đưa N×flush/2s về 1×flush/2s; đây là điểm giảm lag chính).
- **Gate [builder-check Q1 — call của author]:** print gate đọc `globalLogLevel` TRỰC TIẾP
  (`INFO >= (globalLogLevel or defaultLevel)`), **không đi qua `shouldApplySandboxSettings`**
  — nếu không, server có include list sẽ làm lever `GlobalLogLevel ≥ WARN → drop` chết âm thầm
  (vì pseudo-name "ZUL.Prints" không thuộc include list). Include/exclude list chỉ quyết định
  **capture vs passthrough** (qua modID ở §6.4), không quyết định level gate. Gate chạy
  **trước attribution** trong PerMod (drop sớm = rẻ nhất).
- Format quirk chấp nhận (F5): chỉ dòng đầu record có timestamp, có ` .` cuối chunk,
  file session-scoped theo StartupTimeStamp, cap 10MB recreate mất cũ.

### 6.4 Attribution Mechanism B (PerMod mode)

- **Thứ tự xử lý mỗi print (PerMod):** passthrough check (`shouldApplySandboxSettings(modID)`
  — chỉ khi modID đã attribute được) → gate global (§6.3) → attribution → sink.
  Chờ: passthrough cần modID, gate cần trước attribution để drop sớm → thực thi: gate global
  chạy trước (drop mọi print bị level chặn, kể cả của excluded mod? KHÔNG — excluded mod đi
  passthrough vanillaPrint bỏ qua gate) → thứ tự thực: (1) nếu line đã biết thuộc mod
  excluded → passthrough; vì modID chỉ biết sau attribution, thực thi thực tế: gate global
  trước → attribution → nếu excluded → passthrough lại qua vanillaPrint. **Chi tiết order
  này để builder chốt trong khi giữ nguyên semantics: excluded mod không bao giờ bị gate
  drop, mọi print không pass gate không tốn chi phí attribution.**
- Walk: `coro = getCurrentCoroutine()` → `top = getCallframeTop(coro)` → duyệt
  `getCoroutineCallframeStack(coro, i)` từ `top-1` giảm dần, **cap 5 frame**: skip frame
  Java (`getFilenameOfCallframe` = nil, F2) + skip frame chunkname của hook → basename đầu tiên.
- **Self-validate (F4):** walk phải gặp ≥1 frame chunkname `"zul_print_hook.lua"`; không →
  `attributionBroken` flag (không thử lại trong session) → unified.
- **Lazy map basename→modID:** cache `basename → modID|false`; miss → duyệt
  `getActivatedMods()` (strip `\` prefix B42) → probe
  `getModFileReader(modID, "media/lua/<shared|client|server>/<basename>", false)`;
  đếm owner: 1 = owner, ≥2 = ambiguous (cache false), 0 = unknown (cache false).
  Chi phí O(#mods × 3) mỗi basename lạ, đúng 1 lần. [builder-check Q2 — call của author]
  Matching include/exclude + check `== "ZUL"` chuẩn hóa **case-insensitive** (phòng lệch
  hoa-thường giữa mod.info và input user); Phase 0 thêm sanity probe `getModFileReader`
  với 1 modID đã biết (nếu trả nil cho mọi mod đã kích hoạt → map leg chết → PerMod tự
  degrade unified, không im lặng).
- **Passthrough:** `shouldApplySandboxSettings(modID) == false` (exclude list / include
  list không chứa / chính ZUL) → `vanillaPrint(...)`. Unattributed/ambiguous → unified qua
  gate `"ZUL.Prints"`-tương đương (gate global trực tiếp).
- **Per-mod sink = `writeLog(sinkNameFor(modID), chunk)`** — F5 cho free: session-scoped,
  cap 10MB. [builder-check Q5 — user chọn] **Sink riêng** tách print thô khỏi file log cấu
  trúc ZUL API (`writeLog(modID)`) của cùng mod — lý do kỹ thuật: file print có thể hit cap
  10MB recreate mà không kéo theo mất log cấu trúc. **Normalize tên file (hardening,
  2026-11-12):** `sinkNameFor` Lua-side giữ `[A-Za-z0-9_-]` (ký tự lạ → `_`), cap 48 ký tự,
  cache per modID — tên file ASCII-predictable bất chấp charset của ZLogger PrintStream;
  Java `FileName.sanitize` vẫn là lưới cuối. Hai modID normalize về cùng key → chung 1 file
  (trộn dòng, không mất log) — chấp nhận.

### 6.5 Phase 0 probes

- `type(loadstring)` / `type(debug)` — informational (F8).
- B probe (in-world, refresh theo **cùng 5-event chain như `initializeZUL`** — OnGameBoot,
  OnInitGlobalModData, OnInitWorld, OnGameStart, OnServerStarted — [builder-check Q4] vì
  OnGameStart không fire trên dedicated server): `getCurrentCoroutine()` non-nil?
  `getCallframeTop` ok? walk có thấy frame hook? Fail → attribution off → unified.
- Map-leg sanity (builder-check Q2): `getModFileReader(modID, "media/lua/shared/zul.lua",
  false)` với chính modID "zul" — nil → leg chết → PerMod degrade unified (không im lặng).

### 6.6 Sandbox option plumbing (Task 1)

- `zul.lua`: `printHookMode = nil` vào `ZUL.sandboxOptions`; `loadSandboxOptions` đọc
  `SandboxVars.ZUL.PrintHookMode` (enum 1-3) → map `[1]="off",[2]="unified",[3]="permod"`
  (pattern `levelMap` hiện có); nil → hook mặc định "unified".
- `sandbox-options.txt` + `translate/en/sandbox.json` + `sandbox_en.txt`: label
  "Print Hook Mode", tooltip 3 giá trị, `Sandbox_ZUL_PrintHookMode_option1..3`.

## 7. Left to the builder

- Bố cục internal của `zul_print_hook.lua` (thứ tự local/upvalue, tên biến nội bộ) — theo
  convention AGENTS.md §9.
- Nội dung cụ thể scenario `zul_test_print_hook.lua` (top-level print, event print,
  `local print` bypass demo, nil/table/đa arg, basename collision giả lập) — theo pattern
  pcall-require của `zul_test_guardrails`.
- Wording README/changelog, điều chỉnh tham số buffer nếu benchmark (`zul_test_performance`)
  cho thấy cần.

## 8. Verification (in-game, user chạy qua `pnpm watch`)

1. SP: `Zomboid\Logs\<ts>_ZUL_Prints.txt` nhận dòng; console.txt bớt print; format đúng.
2. PerMod (KHÔNG `-debug`): print của zul_test → `<ts>_zul_test_prints.txt`; tag fail → unified.
3. Disabled → vanilla; `ZUL.log` vẫn console; hot reload không double-wrap.
4. Dedicated server: file log server-side + flush khi save.
5. Benchmark trước/sau bằng `zul_test_performance` (Unified mode phải ≤ vanilla print).

## 9. Builder check — outcomes

Fresh builder (general-purpose subagent) đọc doc + AGENTS.md + zul.lua/zul_init.lua, trả
7 câu. Phân loại theo quy trình brainstorming:

| Q | Câu hỏi | Phân loại | Resolution |
|---|---|---|---|
| Q1 | Gate `GlobalLogLevel` chết âm thầm khi server dùng include list; per-mod sink có gate không? | Minor — settled (call của author) | §6.3: gate đọc globalLogLevel trực tiếp, bypass `shouldApplySandboxSettings`; gate trước attribution; excluded mod passthrough không bao giờ bị gate |
| Q2 | `getActivatedMods()` trả gì (id vs folder, casing)? `getModFileReader` nhận key đó không? | Minor — settled (call của author + probe) | §6.4/§6.5: strip `\` prefix; matching case-insensitive; sanity probe getModFileReader với "zul" tại Phase 0 — nil → PerMod degrade unified không im lặng |
| Q3 | Flush coverage ngoài in-game unpaused (menu/pause/MP-quit) | Minor — settled (call của author) | §6.3: OnTickEvenPaused flusher; menu/MP-quit mất ≤ buffer cuối — ghi rõ trong README (giới hạn #4) |
| Q4 | Probe re-run trên dedicated server (OnGameStart không fire) | Answered (project fact) | §6.5: 5-event chain như `initializeZUL` |
| Q5 | Per-mod sink trùng file với `ZUL.logImpl` (print thô trộn log cấu trúc) | **THEIRS — đã trả lời** | User chọn sink riêng: `writeLog(modID .. "_prints", chunk)` — tách print khỏi log cấu trúc, bảo vệ log cấu trúc khỏi 10MB recreate của file print |
| Q6 | Ai sở hữu time check 2s (anti-goal per-print cost) | Minor — settled (call của author) | §6.3: print path chỉ check counter; time check độc quyền ở flusher |
| Q7 | Flush failure policy (memory unbounded vs console spam vs drop) | Minor — settled (call của author) | §6.3: pcall writeLog; fail → degrade chunk qua vanillaPrint + clear (rate giới hạn bởi nhịp flusher) |

- **Final-review note (spec trade-off, đã chốt):** §6.4's "excluded mod không bao giờ bị
  gate-drop" và "print bị gate chặn không tốn chi phí attribution" loại trừ nhau —
  passthrough cần modID mà chỉ attribution cung cấp được; plan chọn thứ tự
  attribute → passthrough → gate, giữ nguyên ràng buộc đầu. Hệ quả: PerMod mode khi lever
  được nâng, print bị gate chặn vẫn trả chi phí walk (rẻ: cap 5 frame, cache basename) —
  không buffer, không writeLog.
