-- @author eScape <https://github.com/escapepz/ZUL>

-- media/lua/client/performance/print_benchmark.lua
-- Goal: measure the per-call cost of the ZUL v2 global print hook (shared/zul2/
-- zul_print_hook.lua) against the captured vanilla print, in-game on Kahlua2 (ZUL_V2_DESIGN
-- section 5.5). Trigger from the console: ZUL_StartPrintBenchmark() - same global-entry
-- pattern as ZUL_StartBenchmark / ZUL_StartStress in this mod.
--
-- The four cases, with the hook's ACTUAL branch order (hookedPrint in zul_print_hook.lua) so
-- the numbers are read honestly:
--   hookedPrint order: (1) identity check (ZUL._VERSION == "2.0.0"), (2) getMode() - nil
--   settings -> "off" boot passthrough, (3) mode "off" -> vanillaPrint BEFORE any formatting,
--   (4) formatArgs runs for BOTH unified and permod BEFORE the level gate, (5) permod (only
--   when the callframe/map probes passed): the attribution attempt (callframe walk + cached
--   basename->modID resolve) runs BEFORE the gate, and an attributed-and-excluded mod
--   passthroughs to vanillaPrint bypassing the gate, (6) gate: INFO >= (globalLogLevel or
--   defaultLevel) - a failing gate DROPS the line (no buffer, no write) AFTER format (+ the
--   attribution attempt in permod), (7) pass -> appendLine into the sink, flushSink every 100
--   buffered lines (one writeLog call per 100 lines).
--   baseline: ZUL._vanillaPrint(line) direct loop - no hook, pure console write.
--   unified : mode pinned "unified", level nil (gate passes) - identity + mode + format +
--             gate pass + unified buffer append + flushSink every 100 lines.
--   permod  : mode pinned "permod", level nil - the unified path PLUS the attribution ATTEMPT
--             before the gate. Measured is the ATTEMPT cost: whether the mod id resolves (to
--             a per-mod sink file) or attribution degrades to unified is environment-dependent
--             (dev setup mod ids / probe results differ) - the attempt is paid per print
--             either way.
--   drop    : mode pinned "permod" + globalLogLevel WARN (design 5.5 drop path). Format AND
--             the attribution attempt still run before the gate; the drop saves only the
--             buffer append + flush. If the permod probes are unavailable it degrades to the
--             unified drop path (format + gate drop).
-- The warm-up also populates the hook's steady-state caches (sink buffer record, basename
-- cache), so the measured loop reflects warmed-up cost, not first-print setup.
--
-- State safety: only ZUL's own Lua-side cache fields (ZUL.sandboxOptions.printHookMode /
-- .globalLogLevel, zul.lua) are mutated - never the engine-synced SandboxVars. Each case runs
-- in pcall and BOTH originals are restored after the case on every path (error or not),
-- BEFORE any result line is printed. Known real side effects of measuring through the live
-- hook: sinks flood and rotate (intended, useful to observe), and a failed attribution walk
-- latches attributionBroken for the rest of the session (the hook's own designed behavior).

-- ZUL._vanillaPrint / ZUL._printHookInstalled are hook-install markers, not declared fields
-- of the zul.lua module table (same access pattern as zul_print_hook.lua).
---@diagnostic disable: undefined-field

local hasZUL, ZUL = pcall(require, "zul")
---@diagnostic disable-next-line: impossible-if, unnecessary-if
if
    not hasZUL
    or type(ZUL) ~= "table"
    or not ZUL.Level
    or not ZUL.sandboxOptions
    or not ZUL._vanillaPrint
    or not ZUL._printHookInstalled
then
    print("[zul_test_perf] ZUL print hook not found or not installed! Skipping print benchmark.")
    return
end

-- Localized stdlib/Java globals. print is deliberately NOT localized: cases 2-4 must call
-- whatever the global print currently is (the hook), resolved at case start.
local format, floor, tostring = string.format, math.floor, tostring
local getTimestampMs = getTimestampMs

local PREFIX = "[zul_test_perf]"
local WARMUP_ITERATIONS = 1000 -- unmeasured, per design 5.5
local TARGET_CASE_MS = 500 -- adaptive target per case so totals are meaningful
local MIN_ITERATIONS = 10000 -- design 5.5 floor (10^4)
local MAX_ITERATIONS = 1000000 -- ceiling for very cheap paths (drop) so ~500 ms still holds

--- Timed loop: one small counter-tagged line per iteration (same shape within a case, so no
--- string-cache illusion) handed to the case printer. Line construction is identical in all
--- four cases, so the baseline-vs-hooked delta isolates the hook overhead.
---@param tag string
---@param printer fun(line: string)
---@param iterations number
---@return number elapsedMs
local function runLoop(tag, printer, iterations)
    local started = getTimestampMs()
    for i = 1, iterations do
        printer(format("%s case=%s i=%d", PREFIX, tag, i))
    end
    return getTimestampMs() - started
end

--- Warm-up first (unmeasured, design 5.5), then adapt: the warm-up elapsed doubles as
--- calibration (never reported) and the measured iteration count targets ~TARGET_CASE_MS,
--- clamped to the design floor (10^4) and a 10^6 ceiling for very cheap paths. The estimate
--- comes from the same case body that is measured, so it tracks within a small factor.
---@param tag string
---@param printer fun(line: string)
---@return number iterations
---@return number elapsedMs
local function measureCase(tag, printer)
    local warmMs = runLoop(tag, printer, WARMUP_ITERATIONS)
    local perCallMs = warmMs / WARMUP_ITERATIONS
    if perCallMs <= 0 then
        perCallMs = 0.001 -- sub-ms warm-up: getTimestampMs resolution guard
    end
    local iterations = floor(TARGET_CASE_MS / perCallMs)
    if iterations < MIN_ITERATIONS then
        iterations = MIN_ITERATIONS
    elseif iterations > MAX_ITERATIONS then
        iterations = MAX_ITERATIONS
    end
    return iterations, runLoop(tag, printer, iterations)
end

--- One result line: tag, measured lines, total ms, us/line (design 5.5 output shape).
---@param tag string
---@param iterations number
---@param elapsedMs number
---@param note string
local function report(tag, iterations, elapsedMs, note)
    local usPerLine = elapsedMs * 1000 / iterations
    print(
        format(
            "%s %s: lines=%d totalMs=%.0f usPerLine=%.2f | %s",
            PREFIX,
            tag,
            iterations,
            elapsedMs,
            usPerLine,
            note
        )
    )
end

--- Run one case body in pcall, then restore BOTH benchmarked sandbox-cache fields on every
--- path (error or not) BEFORE any reporting - finally-style guarantee, so a case can never
--- leak its pinned mode/level into the next case, the report lines, or the session. Only
--- ZUL's own Lua-side cache (zul.lua ZUL.sandboxOptions) is touched, never SandboxVars.
---@param name string
---@param body fun(): number, number returns iterations, elapsedMs
---@param note string
---@return number iterations
---@return number elapsedMs
local function runCase(name, body, note)
    local opts = ZUL.sandboxOptions
    local origMode = opts.printHookMode
    local origLevel = opts.globalLogLevel
    local ok, iterations, elapsedMs = pcall(body)
    opts.printHookMode = origMode
    opts.globalLogLevel = origLevel
    if not ok then
        print(PREFIX .. " case '" .. name .. "' ERROR (state restored): " .. tostring(iterations))
        return 0, 0
    end
    report(name, iterations, elapsedMs, note)
    return iterations, elapsedMs
end

--- All four cases in design 5.5 order. Every case is pcall'd AND state-restored inside
--- runCase; this outer pcall is the last-resort guard so nothing ever throws into the
--- console caller.
local function runAllCases()
    local opts = ZUL.sandboxOptions
    print(PREFIX .. " print hook benchmark start (4 cases, in-game)")
    print(
        format(
            "%s warm-up %d unmeasured per case, then adaptive iterations targeting ~%d ms measured",
            PREFIX,
            WARMUP_ITERATIONS,
            TARGET_CASE_MS
        )
    )
    print(
        PREFIX
            .. " report lines run through the hook too: with unified/permod they land in the ZUL"
            .. " sink file (flush <= 2s), with mode off they reach console.txt"
    )
    print(
        PREFIX
            .. " permod cases measure the ATTRIBUTION ATTEMPT cost - mod id resolution (per-mod"
            .. " sink) is environment-dependent; the attempt is paid either way"
    )
    print(
        format(
            "%s originals: printHookMode=%s globalLogLevel=%s",
            PREFIX,
            tostring(opts.printHookMode),
            tostring(opts.globalLogLevel)
        )
    )

    local baseIt, baseMs = runCase("baseline", function()
        local vanillaPrint = ZUL._vanillaPrint
        return measureCase("baseline", vanillaPrint)
    end, "direct ZUL._vanillaPrint - no hook, pure console write")

    local uniIt, uniMs = runCase("unified", function()
        -- Pin mode "unified" + level nil so the gate PASSES (INFO >= defaultLevel)
        -- regardless of the user's real level: the buffered path is what gets measured.
        -- print is read at case start; nothing can rewrap it mid-run (this synchronous
        -- loop holds the main thread).
        ZUL.sandboxOptions.printHookMode = "unified"
        ZUL.sandboxOptions.globalLogLevel = nil
        return measureCase("unified", print)
    end, "hooked: identity+mode+format, gate pass, unified buffer, flushSink every 100 lines")

    local perIt, perMs = runCase("permod", function()
        ZUL.sandboxOptions.printHookMode = "permod"
        ZUL.sandboxOptions.globalLogLevel = nil
        return measureCase("permod", print)
    end, "hooked: unified path + attribution ATTEMPT before the gate (resolution env-dependent)")

    local dropIt, dropMs = runCase("drop", function()
        -- Design 5.5 drop case: permod + GlobalLogLevel=WARN. In permod the attribution
        -- attempt runs BEFORE the gate, so this measures format + attribution + gate drop
        -- (the gate saves only append + flush). With the permod probes unavailable it
        -- degrades to the unified drop path (format + gate drop).
        ZUL.sandboxOptions.printHookMode = "permod"
        ZUL.sandboxOptions.globalLogLevel = ZUL.Level.WARN
        return measureCase("drop", print)
    end, "hooked permod + WARN: format+attribution run, gate DROPS all (no buffer/write)")

    -- Delta summary in us/line: positive delta = slower than vanilla print.
    if baseIt > 0 and uniIt > 0 and perIt > 0 and dropIt > 0 then
        local baseUs = baseMs * 1000 / baseIt
        print(
            format(
                "%s usPerLine summary: baseline %.2f | unified %.2f | permod %.2f | drop %.2f",
                PREFIX,
                baseUs,
                uniMs * 1000 / uniIt,
                perMs * 1000 / perIt,
                dropMs * 1000 / dropIt
            )
        )
        print(
            format(
                "%s delta vs baseline (us/line): unified %.2f, permod %.2f, drop %.2f",
                PREFIX,
                uniMs * 1000 / uniIt - baseUs,
                perMs * 1000 / perIt - baseUs,
                dropMs * 1000 / dropIt - baseUs
            )
        )
    end
    print(PREFIX .. " print hook benchmark finished - mode/level originals restored per case")
end

-- Global entry (console: ZUL_StartPrintBenchmark()), mirroring how ZUL_StartBenchmark /
-- ZUL_StartStress are exposed in this mod: plain globals assigned at file level, behind the
-- ZUL availability guard. performance_menu.lua wiring is not touched by this file.
ZUL_StartPrintBenchmark = function()
    local ok, err = pcall(runAllCases)
    if not ok then
        print(PREFIX .. " benchmark aborted (state restored per case): " .. tostring(err))
    end
end
