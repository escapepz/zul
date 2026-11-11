-- @author eScape <https://github.com/escapepz/ZUL>

-- media/lua/shared/zul_print_hook.lua
-- Global print interception -> buffered file logs (ZUL print hook, docs/PRINT_HOOK_DESIGN.md).
-- Modes (sandbox ZUL.PrintHookMode, nil before settings load -> "unified"):
--   off     = every print passes through vanillaPrint untouched
--   unified = every print buffers into the "ZUL_Prints" sink, flushed to file by writeLog
--   permod  = per-mod attribution (Task 3); degrades to unified on any failure
-- Contract: never throws into the caller, never calls print itself; all output goes through
-- per-sink buffers flushed via writeLog, degrading to vanillaPrint on flush failure.

local ZUL = require("zul")
if not ZUL then
    -- zul.lua failed to load; leave print fully vanilla instead of half-installing.
    return
end

-- Localized stdlib/Java globals (stable for the whole session)
local select, tostring, type = select, tostring, type
local pairs, pcall = pairs, pcall
local concat, wipe = table.concat, table.wipe
local getTimestampMs = getTimestampMs
local writeLog = writeLog

-- Capture guard: take vanilla print exactly once; a hot reload must not double-wrap.
-- firstInstall snapshots the guard flag so the install step and every event registration
-- below share the same condition (the guard sets the flag immediately, so re-reading it
-- later in this file would always be false).
local vanillaPrint = print
---@diagnostic disable-next-line: undefined-field
local firstInstall = not ZUL._printHookInstalled
if firstInstall then
    ---@diagnostic disable-next-line: undefined-field
    ZUL._vanillaPrint = print
    ---@diagnostic disable-next-line: undefined-field
    ZUL._printHookInstalled = true
else
    ---@diagnostic disable-next-line: undefined-field
    vanillaPrint = ZUL._vanillaPrint
end

-- Constants
local FLUSH_MAX_LINES = 100
local FLUSH_INTERVAL_MS = 2000
local HOOK_CHUNKNAME = "zul_print_hook.lua"

-- State: per-sink buffers (sinkName -> { n, lines }), reused in place via wipe after flush
local buffers = {}
local lastFlushMs = 0 -- reserved for flush bookkeeping (Task 3); the flusher uses nextFlushMs
local nextFlushMs = 0
-- Task 3 (PerMod attribution) consumes these locals in this same file
local attributionBroken = false
local basenameCache = {}
-- Phase 0 probe results (informational; Task 3 consumes callframeOk for the callframe walk)
local callframeOk = false
local probeInfo = { loadstring = "nil", debug = "nil" }

-- Reused format scratch: private, wiped before use, never stored or sent
local scratch = {}

--- Format print arguments vanilla-compatible: tostring each arg, join with tabs.
--- Reuses the private scratch table so a print allocates nothing but the line string.
---@vararg any
---@return string
local function formatArgs(...)
    local count = select("#", ...)
    wipe(scratch)
    for i = 1, count do
        scratch[i] = tostring((select(i, ...)))
    end
    return concat(scratch, "\t")
end

--- Resolve the active print hook mode; nil before sandbox settings load means "unified".
---@return string mode
local function getMode()
    local mode = ZUL.sandboxOptions.printHookMode
    if mode == "off" or mode == "permod" then
        return mode
    end
    return "unified"
end

--- Capture gate for intercepted prints: reads globalLogLevel DIRECTLY (bypasses
--- shouldApplySandboxSettings so an include list cannot kill the lever silently,
--- PRINT_HOOK_DESIGN section 6.3/Q1). Prints pass unless the global level is stricter
--- than INFO.
---@return boolean
local function printGatePass()
    return ZUL.Level.INFO >= (ZUL.sandboxOptions.globalLogLevel or ZUL.defaultLevel)
end

--- Append one formatted line to a sink's buffer (counter append, never #t).
---@param sinkName string
---@param line string
local function appendLine(sinkName, line)
    local buf = buffers[sinkName]
    if not buf then
        buf = { n = 0, lines = {} }
        buffers[sinkName] = buf
    end
    buf.n = buf.n + 1
    buf.lines[buf.n] = line
end

--- Flush one sink's buffer as a single multi-line writeLog call. writeLog runs in pcall;
--- on failure the chunk degrades to vanillaPrint once, then the buffer is wiped and the
--- counter reset either way (PRINT_HOOK_DESIGN section 6.3/Q7).
---@param sinkName string
local function flushSink(sinkName)
    local buf = buffers[sinkName]
    if not buf or buf.n == 0 then
        return
    end
    local chunk = concat(buf.lines, "\n")
    local ok = pcall(writeLog, sinkName, chunk)
    if ok then
        wipe(buf.lines)
        buf.n = 0
    else
        vanillaPrint(chunk)
        wipe(buf.lines)
        buf.n = 0
    end
end

--- Flush every sink buffer. pairs(buffers) runs ONLY here (flusher/OnSave) - never per print.
local function flushAll()
    for sinkName in pairs(buffers) do
        flushSink(sinkName)
    end
end

--- Global print replacement (PRINT_HOOK_DESIGN section 6.3). Counter-only flush check here;
--- the 2s timestamp check lives exclusively in the OnTickEvenPaused flusher (Q6).
---@vararg any
local function hookedPrint(...)
    local mode = getMode()
    if mode == "off" then
        return vanillaPrint(...)
    end
    local ok, line = pcall(formatArgs, ...)
    if not ok then
        return vanillaPrint(...)
    end
    if not printGatePass() then
        return
    end
    -- PerMod path được Task 3 chèn vào đây (mặc định: unified sink)
    appendLine("ZUL_Prints", line)
    -- flush theo counter; time check KHÔNG nằm ở đây (Q6)
    if buffers["ZUL_Prints"].n >= FLUSH_MAX_LINES then
        flushSink("ZUL_Prints")
    end
end

-- Install once: firstInstall snapshots the capture guard above; a second load must NOT
-- reassign print (on hot reload the old closure keeps running with its own coherent state).
if firstInstall then
    print = hookedPrint
end

--- Time-based flusher (OnTickEvenPaused): the ONLY place holding the 2s timestamp check (Q6).
local function flusher()
    local now = getTimestampMs()
    if now < nextFlushMs then
        return
    end
    nextFlushMs = now + FLUSH_INTERVAL_MS
    flushAll()
end

--- Callframe availability probe; pcall-wrapped by probeEnvironment (F3/F4). Task 3's
--- callframe walk consumes callframeOk.
---@return boolean
local function probeCallframe()
    return type(getCurrentCoroutine) == "function" and getCurrentCoroutine() ~= nil
end

--- Phase 0 environment probe (F8: typeof only, never call loadstring/debug). Refreshed on
--- the same 5-event chain as initializeZUL; the full in-world walk self-validation against
--- HOOK_CHUNKNAME belongs to Task 3.
local function probeEnvironment()
    probeInfo.loadstring = type(loadstring)
    probeInfo.debug = type(debug)
    local ok, coroOk = pcall(probeCallframe)
    callframeOk = ok and coroOk == true
end

-- Event registration, once (guarded by the same snapshot; duplicates fire twice otherwise).
if firstInstall then
    -- Unified flusher: also covers pause and main menu (OnTickEvenPaused).
    Events.OnTickEvenPaused.Add(flusher)
    -- Durability: flush pending lines before the world saves.
    Events.OnSave.Add(flushAll)
    -- Phase 0 probe refresh chain (same 5 events as initializeZUL: OnGameStart never fires
    -- on a dedicated server, OnServerStarted never fires on clients).
    Events.OnGameBoot.Add(probeEnvironment)
    Events.OnInitGlobalModData.Add(probeEnvironment)
    Events.OnInitWorld.Add(probeEnvironment)
    Events.OnGameStart.Add(probeEnvironment)
    Events.OnServerStarted.Add(probeEnvironment)
end
