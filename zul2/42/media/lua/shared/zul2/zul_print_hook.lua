-- @author eScape <https://github.com/escapepz/ZUL>

-- media/lua/shared/zul2/zul_print_hook.lua
-- Global print interception -> buffered file logs (ZUL print hook, docs/PRINT_HOOK_DESIGN.md).
-- Modes (sandbox ZUL.PrintHookMode; nil = settings not loaded yet -> boot passthrough "off"):
--   off     = every print passes through vanillaPrint untouched
--   unified = every print buffers into the "ZUL_Prints" sink, flushed to file by writeLog
--   permod  = per-mod attribution via callframe walk; degrades to unified on any failure
-- Contract: never throws into the caller, never calls print itself; all output goes through
-- per-sink buffers flushed via writeLog, degrading to vanillaPrint on flush failure. Sinks
-- rotate size-aware below the engine's >10000KB recreate (ZUL_V2_DESIGN section 5.2): 8MB
-- threshold, base -> base_2..base_10, the last file kept forever past the cap.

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
-- Callframe / mod-mapping globals used by PerMod attribution (PRINT_HOOK_DESIGN section 6.4)
local getCurrentCoroutine, getCallframeTop = getCurrentCoroutine, getCallframeTop
local getCoroutineCallframeStack = getCoroutineCallframeStack
local getFilenameOfCallframe = getFilenameOfCallframe
local getActivatedMods, getModFileReader = getActivatedMods, getModFileReader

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

-- ===== pure core (no Java globals — testkit-specifiable) =====
-- Helpers in this section take their inputs as parameters and never call a Java global:
-- structural prep for the deferred v2 testkit (ZUL_V2_DESIGN section 4). Their private
-- state (scratch, buffers, sinkNameCache) lives directly above them.

-- Reused format scratch: private, wiped before use, never stored or sent
local scratch = {}
---@class ZulSinkBuffer rotation state for one sink, keyed by its BASE name
---@field base string sink BASE name ("ZUL_Prints" or "<modID>_prints") - the buffers map key
---@field seq integer current rotation seq (1 = the plain base name, N = "base_N")
---@field name string CURRENT sink file name (cached; recomputed only when seq advances)
---@field n integer buffered line count
---@field lines string[] pending lines, indexed 1..n
---@field bytes number running on-disk size approximation (lines + per-flush padding)
-- Per-sink buffers, reused in place via wipe after flush
local buffers = {}
-- Per-mod sink name cache (consumed by sinkNameFor below)
local sinkNameCache = {}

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

--- Append one formatted line to a sink's buffer (counter append, never #t). Buffers are
--- keyed by sink BASE name and each record carries its rotation state, so the hot path
--- neither allocates nor builds a sink name: the CURRENT file name lives cached on the
--- record (buf.name) and is recomputed by sinkNameOf only when a rotation advances seq.
--- This is the single resolution point for "which buffer gets this line" - the unified
--- and per-mod callers both pass their BASE and share everything below it.
---@param base string
---@param line string
---@return ZulSinkBuffer buf
local function appendLine(base, line)
    local buf = buffers[base]
    if not buf then
        buf = { base = base, seq = 1, name = base, n = 0, lines = {}, bytes = 0 }
        buffers[base] = buf
    end
    buf.n = buf.n + 1
    buf.lines[buf.n] = line
    buf.bytes = buf.bytes + #line + 1
    return buf
end

--- Current sink FILE name from a buffer's rotation state: the plain base at seq 1,
--- "base_seq" from seq 2 on (ZUL_V2_DESIGN section 5.2; a numeric suffix passes
--- FileName.sanitize untouched). Only called at rotation time - the result is cached on
--- buf.name so appends and ordinary flushes never build the string.
---@param buf ZulSinkBuffer
---@return string
local function sinkNameOf(buf)
    if buf.seq == 1 then
        return buf.base
    end
    return buf.base .. "_" .. buf.seq
end

--- Derive the file basename from a getFilenameOfCallframe return value. VERIFICATION FIX
--- (in-game run 2, 2026-11-12): the API returns closure.prototype.filename, which is
--- FuncState.currentfullFile - a "/"-separated path like "media/lua/shared/x.lua" - NOT the
--- basename chunkname (that lives in prototype.file = FuncState.currentFile). Both the
--- sawHook comparison and the map-leg probe must use the basename derived here.
---@param path string?
---@return string?
local function basenameOf(path)
    if not path then
        return nil
    end
    return path:match("([^/\\]+)$") or path
end

--- Per-mod sink BASE cache: modID -> normalized "<safe>_prints", or false when the id
--- cannot yield a usable file name. VERIFICATION HARDENING: Java-side FileName.sanitize
--- already escapes the write (F5), but normalizing here keeps the file name predictable —
--- ASCII-only (no unicode/logger-charset questions), bounded length (well below Windows
--- MAX_PATH for <cache>/Logs/<ts>_<name>.txt), and identical across sessions. Two ids that
--- normalize to the same key share one file (mixed lines, no loss) — accepted, documented.
---@param modID string
---@return string|false
local function sinkNameFor(modID)
    local cached = sinkNameCache[modID]
    if cached ~= nil then
        return cached
    end
    local safe = modID:gsub("[^%w%-]", "_")
    if #safe > 48 then
        safe = safe:sub(1, 48)
    end
    local name = safe ~= "" and (safe .. "_prints") or false
    sinkNameCache[modID] = name
    return name
end
-- ===== end pure core =====

-- Constants
local FLUSH_MAX_LINES = 100
local FLUSH_INTERVAL_MS = 2000
local HOOK_CHUNKNAME = "zul_print_hook.lua"
-- UNIFIED_SINK_BASE is the BASE name of the unified sink; its CURRENT file name is the
-- plain base at seq 1 and "base_seq" after each rotation. The rotation seq is state on
-- the unified BUFFER record itself (appendLine/sinkNameOf) - deliberately no separate
-- unifiedSeq global, so unified and per-mod sinks share one identical mechanism.
local UNIFIED_SINK_BASE = "ZUL_Prints"
-- Size-aware rotation (ZUL_V2_DESIGN section 5.2, expert hardening round 4): the engine's
-- ZLogger recreates (wipes) a logger file above 10000 KB, so ZUL rotates proactively. The
-- 8MB threshold leaves headroom to that 10.24MB cap even with one full flush cycle of
-- overshoot; MAX_ROTATIONS bounds the open PrintStreams per sink name (descriptor
-- exhaustion on long dedicated runs) - past it the final file is kept forever and the
-- engine recreate applies to it (accepted limitation). buf.bytes is a RUNNING
-- approximation of the current sink file's on-disk size: appendLine feeds it
-- (#line + 1 per line) and FLUSH_PAD_BYTES covers the logger's per writeLog-call overhead
-- (timestamp prefix + " ." + "\r\n" ~26-30B). #str counts UTF-16 units while the disk
-- stores UTF-8 - per expert analysis the padding plus the lowered threshold already
-- compensate; do not add more.
local ROTATE_BYTES = 8000000
local MAX_ROTATIONS = 10
local ROTATE_MARKER = "--- rotated: size limit ---"
local FLUSH_PAD_BYTES = 32
-- PerMod attribution (PRINT_HOOK_DESIGN section 6.4)
-- Cap = EXAMINED frames (hook + Java frames included). VERIFICATION RUN 5 (2026-11-12):
-- the real print stack puts the caller at examined 6 (walk debug: sawHook=true,
-- examined=5, basename=nil) - one frame deeper than modeled, so 5 silently unattributed
-- every print. 12 keeps a hard bound (~24 Java calls worst case, opt-in mode) while
-- covering nested print wrappers.
local ATTRIBUTION_MAX_FRAMES = 12
local SUB_FOLDERS = { "shared", "client", "server" }

-- State: attribution/probe state (pure-core helper state lives in the section above)
local nextFlushMs = 0
-- PerMod attribution state (PRINT_HOOK_DESIGN section 6.4): basenameCache maps
-- basename -> modID|false (false = resolved: no attribution; absent key = not probed yet)
local attributionBroken = false
-- One-shot guard for the latch WARN (spec 5.4): the buffered notice fires on the latch
-- transition only; the flag guards re-entry even though the latch itself never resets.
local brokenLatchWarned = false
local basenameCache = {}
-- Phase 0 probe results (probeInfo informational; callframeOk/mapLegOk gate the PerMod path)
local callframeOk = false
local mapLegOk = false
local probeInfo = { loadstring = "nil", debug = "nil" }
-- PerMod degrade notice (spec 6.4/6.5: degrade must not be silent): one-shot per session;
-- the flag governs, not the probe count, so a later refresh with the flags still false
-- cannot repeat it. Emitted via vanillaPrint - never print.
local degradeNoticeSent = false
-- Identity bootstrap (ZUL_V2_DESIGN section 3, layer 2): one-shot per session; the flag
-- governs the WARN only - the mismatch passthrough applies to every print while it lasts.
local identityWarned = false

--- Resolve the active print hook mode. nil = settings not loaded yet -> boot passthrough:
--- returns "off" so every pre-settings print (load time, main menu) goes through
--- vanillaPrint untouched and NOTHING is buffered, in any mode (ZUL_V2_DESIGN section 5.1;
--- previously nil mapped to "unified" and captured boot prints). After the settings load the
--- explicit values work as before; a real "off" shares this single code path.
---@return string mode
local function getMode()
    local mode = ZUL.sandboxOptions.printHookMode
    if mode == nil then
        return "off"
    end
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

--- Flush one sink's buffer as a single multi-line writeLog call, with size-aware rotation
--- (ZUL_V2_DESIGN section 5.2). buf.bytes approximates the CURRENT sink file's on-disk
--- size, so it is NOT reset by ordinary flushes - it accumulates across them (lines plus
--- the per-call padding) and only a rotation restarts it at 0 for the new empty file.
--- Rotation: BEFORE writing, at bytes >= ROTATE_BYTES the boundary marker is appended as
--- the LAST line, the whole chunk (marker included) is flushed to the CURRENT sink name,
--- and only then the seq advances: seq < MAX_ROTATIONS renames to base_seq; seq >=
--- MAX_ROTATIONS keeps the same sink forever (the engine recreate applies to it; bytes
--- still restarts, so the marker fires once per full cycle, not per flush). writeLog runs
--- in pcall; on failure the chunk degrades to vanillaPrint once and the lines are dropped
--- either way (PRINT_HOOK_DESIGN section 6.3/Q7) - the byte accounting stays conservative
--- (the failed call still pays the pad: over-counting only rotates earlier).
---@param buf ZulSinkBuffer
local function flushSink(buf)
    if buf.n == 0 then
        return
    end
    local rotated = false
    if buf.bytes >= ROTATE_BYTES then
        rotated = true
        buf.n = buf.n + 1
        buf.lines[buf.n] = ROTATE_MARKER
        -- (counted for accounting completeness; reset follows)
        buf.bytes = buf.bytes + #ROTATE_MARKER + 1
    end
    local chunk = concat(buf.lines, "\n")
    local ok = pcall(writeLog, buf.name, chunk)
    -- rotation below is unconditional on failure: the abandoned file ends marker-less by design
    if not ok then
        vanillaPrint(chunk)
    end
    wipe(buf.lines)
    buf.n = 0
    if rotated then
        -- The just-written call belongs to the abandoned file, so the counter starts clean
        -- on the current one. Past the cap the name stays - each full cycle appends one
        -- boundary marker to the final file, which the engine recreates above its cap.
        buf.bytes = 0
        if buf.seq < MAX_ROTATIONS then
            buf.seq = buf.seq + 1
            buf.name = sinkNameOf(buf)
        end
    else
        buf.bytes = buf.bytes + FLUSH_PAD_BYTES
    end
end

--- Flush every sink buffer. pairs(buffers) runs ONLY here (flusher/OnSave) - never per
--- print. Keys are stable BASE names, so rotated sinks stay in the map and keep flushing
--- to their current file (buf.name).
local function flushAll()
    for _, buf in pairs(buffers) do
        flushSink(buf)
    end
end

--- Resolve a Lua chunk basename to its owning activated mod: probe
--- getModFileReader(modID, "media/lua/<sub>/<basename>", false) for each <sub> in
--- SUB_FOLDERS and count owner mods across getActivatedMods() (leading "\" stripped, B42).
--- Exactly one owner wins; zero or several owners resolve to false. The cache holds string
--- ids and false ("resolved: no attribution") - an absent key (nil) means not probed yet,
--- so cache hits never re-probe. Existence probe only: the reader is nil-checked, never
--- read or closed. A dead map leg (mapLegOk false) short-circuits to false without caching.
---@param basename string
---@return string|false modID
local function resolveBasename(basename)
    local cached = basenameCache[basename]
    if cached ~= nil then
        return cached
    end
    if not mapLegOk then
        -- Map leg dead (Q2): every probe would fail - no attribution; left uncached so a
        -- later successful probe refresh can still resolve basenames.
        return false
    end
    local owner = false
    local owners = 0
    local mods = getActivatedMods()
    local count = mods:size()
    for i = 0, count - 1 do
        local modID = mods:get(i)
        if type(modID) == "string" then
            modID = modID:gsub("^\\", "")
            for s = 1, #SUB_FOLDERS do
                local path = "media/lua/" .. SUB_FOLDERS[s] .. "/" .. basename
                if getModFileReader(modID, path, false) ~= nil then
                    owners = owners + 1
                    owner = modID
                    break
                end
            end
            if owners >= 2 then
                break -- ambiguous already, stop probing
            end
        end
    end
    if owners == 1 then
        basenameCache[basename] = owner
        return owner
    end
    basenameCache[basename] = false
    return false
end

--- Latch PerMod attribution broken for the rest of the session and emit the ONE-SHOT latch
--- WARN through the unified sink itself (spec 5.4, deferred minor #5): an admin in PerMod
--- mode must not see prints fall to unified silently, so the notice is a buffered line in
--- the SAME file the prints went to (it participates in rotation accounting like any line)
--- rather than a console print - the probe-time degrade notice in probeEnvironment already
--- covers the pre-attribution path. Shared by both latch sites (walk not-sawHook, walk
--- pcall error) and called only on those paths, so the hot per-print path pays nothing.
--- brokenLatchWarned one-shots the notice against re-entry even though the latch itself
--- never resets; appendLine is pure table ops (lazy record + byte count) and cannot throw.
local function latchAttributionBroken()
    attributionBroken = true
    if not brokenLatchWarned then
        brokenLatchWarned = true
        appendLine(
            UNIFIED_SINK_BASE,
            "[ZUL] per-mod attribution broken mid-session - prints routed to unified file"
        )
    end
end

--- Callframe walk for PerMod attribution (PRINT_HOOK_DESIGN section 6.4, Mechanism B).
--- Walks from top-1 downward, hard cap ATTRIBUTION_MAX_FRAMES examined frames: Java frames
--- (nil filename, F2) and this hook's own frames (derived basename == HOOK_CHUNKNAME) are
--- skipped, the first remaining filename's basename is the caller's file. Hook frames mark
--- sawHook for the F4 self-validation: a basename may only be trusted once the walk passed
--- through this hook; a walk that never saw it means the stack does not belong to a hooked
--- print (thread mismatch) and latches attributionBroken. All hook/Java frames within the
--- cap -> nil. Must run inside attributeCaller's pcall - never called directly.
---@return string? modID
local function attributeWalk()
    local coro = getCurrentCoroutine()
    local top = getCallframeTop(coro)
    local sawHook = false
    local basename
    local i = top - 1
    local examined = 0
    while i >= 0 and examined < ATTRIBUTION_MAX_FRAMES do
        examined = examined + 1
        local frame = getCoroutineCallframeStack(coro, i)
        local fname = frame and getFilenameOfCallframe(frame) or nil
        if fname then
            local base = basenameOf(fname)
            if base and base:lower() == HOOK_CHUNKNAME then
                sawHook = true
            else
                basename = base or fname
                break
            end
        end
        i = i - 1
    end
    if not sawHook then
        latchAttributionBroken()
        return nil
    end
    if not basename then
        return nil
    end
    local modID = resolveBasename(basename)
    if modID == false then
        return nil
    end
    return modID
end

--- Attribute the current print to the mod owning the calling Lua file. Returns the mod id,
--- or nil when unattributed (no unique owner, ambiguous basename, dead map leg) or when the
--- callframe machinery is unavailable (callframeOk false) or latched broken
--- (attributionBroken - no re-walk this session). Any walk error latches attributionBroken
--- so PerMod degrades to unified instead of throwing into the caller.
---@return string? modID
local function attributeCaller()
    if not callframeOk or attributionBroken then
        return nil
    end
    local ok, modID = pcall(attributeWalk)
    if not ok then
        -- appendLine cannot throw (pure table ops), so the latch WARN is safe on an error path
        latchAttributionBroken()
        return nil
    end
    return modID
end

--- Global print replacement (PRINT_HOOK_DESIGN section 6.3). Counter-only flush check here;
--- the 2s timestamp check lives exclusively in the OnTickEvenPaused flusher (Q6).
--- Order: identity gate (ZUL_V2_DESIGN section 3, layer 2) first, then the mode
--- passthrough, then PerMod attribute -> passthrough-check -> gate -> sink (section 6.4
--- builder ruling); an attributed excluded mod is NEVER gate-dropped, unattributed lines run
--- the gate into the unified sink. Unified order: gate -> sink.
---@vararg any
local function hookedPrint(...)
    -- Identity bootstrap FIRST, before any work and before the mode branch (ZUL_V2_DESIGN
    -- section 3, layer 2). A mismatch module (shim shadowed by v1 in forced dual-install)
    -- may not even have a printHookMode field, so its mode would stay nil/"off" forever and
    -- a gate below the off-return could never fire; a foreign module may lack sandboxOptions
    -- entirely, which getMode would index. Only the _VERSION marker is read here. The flag
    -- governs the WARN; while the mismatch lasts EVERY print goes to the console via
    -- vanillaPrint and NOTHING is buffered (the v1 module lacks the v2 plumbing).
    if ZUL._VERSION ~= "2.0.0" then
        if not identityWarned then
            identityWarned = true
            vanillaPrint(
                '[ZUL] identity mismatch: require("zul") resolved to a non-v2 module - prints routed to console via vanilla behavior'
            )
        end
        return vanillaPrint(...)
    end
    local mode = getMode()
    if mode == "off" then
        return vanillaPrint(...)
    end
    local ok, line = pcall(formatArgs, ...)
    if not ok then
        return vanillaPrint(...)
    end
    if mode == "permod" and callframeOk and mapLegOk then
        local modID = attributeCaller()
        if modID and not ZUL.shouldApplySandboxSettings(modID) then
            return vanillaPrint(line) -- excluded/include-miss -> passthrough, bypasses the gate
        end
        if not printGatePass() then
            return
        end
        local named = modID and sinkNameFor(modID) or false
        local base = named ~= false and named or UNIFIED_SINK_BASE
        local buf = appendLine(base, line)
        if buf.n >= FLUSH_MAX_LINES then
            flushSink(buf)
        end
        return
    end
    if not printGatePass() then
        return
    end
    local buf = appendLine(UNIFIED_SINK_BASE, line)
    if buf.n >= FLUSH_MAX_LINES then
        flushSink(buf)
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

--- In-world callframe probe (F3/F4): walk the top 3 callframes from getCallframeTop and
--- require at least one Lua frame whose derived basename (prototype.filename is a full
--- path - see basenameOf) equals HOOK_CHUNKNAME (the probe's own frames qualify). Any
--- mismatch or error -> false, so attribution stays off this session. The first non-nil
--- filename seen is recorded in probeInfo.sampleFrame so the degrade notice can show what
--- the walk actually received.
--- pcall-wrapped by probeEnvironment - never called directly.
---@return boolean
local function probeCallframe()
    if type(getCurrentCoroutine) ~= "function" then
        return false
    end
    local coro = getCurrentCoroutine()
    if coro == nil then
        return false
    end
    local top = getCallframeTop(coro)
    local last = top - 3
    if last < 0 then
        last = 0
    end
    for i = top - 1, last, -1 do
        local frame = getCoroutineCallframeStack(coro, i)
        local fname = frame and getFilenameOfCallframe(frame) or nil
        if fname then
            if not probeInfo.sampleFrame then
                probeInfo.sampleFrame = fname
            end
            local base = basenameOf(fname)
            if base and base:lower() == HOOK_CHUNKNAME then
                return true
            end
        end
    end
    return false
end

--- Phase 0 environment probe (F8: typeof only, never call loadstring/debug). Refreshed on
--- the same 5-event chain as initializeZUL. callframeOk: in-world callframe walk probe.
--- mapLegOk (Q2): getModFileReader must resolve "zul2"/"media/lua/shared/zul2/zul.lua" or
--- the map leg is dead -> PerMod degrades to unified (not silently). Both pcall-wrapped.
local function probeEnvironment()
    probeInfo.loadstring = type(loadstring)
    probeInfo.debug = type(debug)
    local ok, coroOk = pcall(probeCallframe)
    callframeOk = ok and coroOk == true
    local mapOk, mapReader = pcall(getModFileReader, "zul2", "media/lua/shared/zul2/zul.lua", false)
    mapLegOk = mapOk and mapReader ~= nil
    probeInfo.callframeOk = callframeOk
    probeInfo.mapLegOk = mapLegOk
    if not degradeNoticeSent and getMode() == "permod" and (not callframeOk or not mapLegOk) then
        degradeNoticeSent = true
        vanillaPrint(
            "[ZUL] Print hook: per-mod attribution unavailable (callframeOk="
                .. tostring(callframeOk)
                .. ", mapLegOk="
                .. tostring(mapLegOk)
                .. ", sample="
                .. tostring(probeInfo.sampleFrame)
                .. ") - prints routed to unified file"
        )
    end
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

-- ===== boot checks (ZUL_V2_DESIGN section 5.3, 10-Q2) =====
-- Registered OUTSIDE the firstInstall guard on purpose (10-Q2: the WARN must fire in every
-- mod-list order): in a forced dual-install order [v1, v2] this file runs with firstInstall
-- false (the stale v1 hook already flagged the shared module), yet print is owned by the
-- stale v1 hook and the conflict must still be reported. A dedicated plain-local flag keeps
-- the registration one-per-session.
local bootChecksRegistered = false
local conflictWarned = false

--- Conflict check at OnGameBoot (after every shared file has loaded): when the global print
--- is no longer this file's hook, another mod wrapped print after ZUL - the chain is
--- preserved (never un-wrapped, no takeover re-wrap), but ZUL's sink may not see all prints.
--- WARN once, never silently (section 5.3). A wrapper installed BEFORE ZUL stays undetectable.
local function bootConflictCheck()
    if conflictWarned then
        return
    end
    if print ~= hookedPrint then
        conflictWarned = true
        vanillaPrint(
            "[ZUL] print() was wrapped by another mod after ZUL - chain preserved, ZUL sink may not see all prints"
        )
    end
end

if not bootChecksRegistered then
    bootChecksRegistered = true
    Events.OnGameBoot.Add(bootConflictCheck)
end
