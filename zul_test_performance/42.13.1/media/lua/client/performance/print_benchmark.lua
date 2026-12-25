-- @author eScape <https://github.com/escapepz/ZUL>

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
local WARMUP_ITERATIONS = 1000
local TARGET_CASE_MS = 500
local MIN_ITERATIONS = 10000
local MAX_ITERATIONS = 1000000

local function runLoop(tag, printer, iterations)
    local started = getTimestampMs()
    for i = 1, iterations do
        printer(format("%s case=%s i=%d", PREFIX, tag, i))
    end
    return getTimestampMs() - started
end

local function measureCase(tag, printer)
    local warmMs = runLoop(tag, printer, WARMUP_ITERATIONS)
    local perCallMs = warmMs / WARMUP_ITERATIONS
    if perCallMs <= 0 then
        perCallMs = 0.001
    end
    local iterations = floor(TARGET_CASE_MS / perCallMs)
    if iterations < MIN_ITERATIONS then
        iterations = MIN_ITERATIONS
    elseif iterations > MAX_ITERATIONS then
        iterations = MAX_ITERATIONS
    end
    return iterations, runLoop(tag, printer, iterations)
end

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
        ZUL.sandboxOptions.printHookMode = "permod"
        ZUL.sandboxOptions.globalLogLevel = ZUL.Level.WARN
        return measureCase("drop", print)
    end, "hooked permod + WARN: gate DROPS all; line built first while Per Mod can attribute")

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

ZUL_StartPrintBenchmark = function()
    local ok, err = pcall(runAllCases)
    if not ok then
        print(PREFIX .. " benchmark aborted (state restored per case): " .. tostring(err))
    end
end
