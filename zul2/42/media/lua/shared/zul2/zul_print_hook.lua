-- @author eScape <https://github.com/escapepz/ZUL>

-- ZLogger.checkSizeUnsafe (42.23.0) closes a logger file above 10000 KB and opens it again
-- at the same path, so every sink rotates before it grows that far.

local ZUL = require("zul")
if not ZUL then
    return
end

local select, tostring, type = select, tostring, type
local pairs, pcall = pairs, pcall
local concat, wipe = table.concat, table.wipe
local getTimestampMs = getTimestampMs
local writeLog = writeLog
local getCurrentCoroutine, getCallframeTop = getCurrentCoroutine, getCallframeTop
local getCoroutineCallframeStack = getCoroutineCallframeStack
local getFilenameOfCallframe = getFilenameOfCallframe
local getActivatedMods, getModFileReader = getActivatedMods, getModFileReader

local vanillaPrint = print
local firstInstall = not ZUL._printHookInstalled
if firstInstall then
    ZUL._vanillaPrint = print
    ZUL._printHookInstalled = true
else
    vanillaPrint = ZUL._vanillaPrint
end

local scratch = {}
local buffers = {}
local sinkNameCache = {}

local function formatArgs(...)
    local count = select("#", ...)
    wipe(scratch)
    for i = 1, count do
        scratch[i] = tostring((select(i, ...)))
    end
    return concat(scratch, "\t")
end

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

local function sinkNameOf(buf)
    if buf.seq == 1 then
        return buf.base
    end
    return buf.base .. "_" .. buf.seq
end

local function basenameOf(path)
    if not path then
        return nil
    end
    return path:match("([^/\\]+)$") or path
end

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

local FLUSH_MAX_LINES = 100
local FLUSH_INTERVAL_MS = 2000
local HOOK_CHUNKNAME = "zul_print_hook.lua"
local UNIFIED_SINK_BASE = "ZUL_Prints"
-- ZLogger.checkSizeUnsafe (42.23.0) closes a logger file above 10000 KB and opens it again
-- at the same path: ROTATE_BYTES stays below it.
local ROTATE_BYTES = 8000000
local MAX_ROTATIONS = 10
local ROTATE_MARKER = "--- rotated: size limit ---"
local FLUSH_PAD_BYTES = 32
-- Observed in game (verification run 5, 2026-11-12): on a hooked print the caller is the
-- 6th frame examined (sawHook true at 5, no basename).
local ATTRIBUTION_MAX_FRAMES = 12
local SUB_FOLDERS = { "shared", "client", "server" }

local nextFlushMs = 0
local attributionBroken = false
local brokenLatchWarned = false
local basenameCache = {}
local callframeOk = false
local mapLegOk = false
local probeInfo = { loadstring = "nil", debug = "nil" }
local degradeNoticeSent = false
local identityWarned = false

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

local function globalLevelGatePass()
    return ZUL.Level.INFO >= (ZUL.sandboxOptions.globalLogLevel or ZUL.defaultLevel)
end

local function flushSink(buf)
    if buf.n == 0 then
        return
    end
    local rotated = false
    if buf.bytes >= ROTATE_BYTES then
        rotated = true
        buf.n = buf.n + 1
        buf.lines[buf.n] = ROTATE_MARKER
        buf.bytes = buf.bytes + #ROTATE_MARKER + 1
    end
    local chunk = concat(buf.lines, "\n")
    local ok = pcall(writeLog, buf.name, chunk)
    if not ok then
        vanillaPrint(chunk)
    end
    wipe(buf.lines)
    buf.n = 0
    if rotated then
        buf.bytes = 0
        if buf.seq < MAX_ROTATIONS then
            buf.seq = buf.seq + 1
            buf.name = sinkNameOf(buf)
        end
    else
        buf.bytes = buf.bytes + FLUSH_PAD_BYTES
    end
end

local function flushAll()
    for _, buf in pairs(buffers) do
        flushSink(buf)
    end
end

local function resolveBasename(basename)
    local cached = basenameCache[basename]
    if cached ~= nil then
        return cached
    end
    if not mapLegOk then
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
                break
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

---@return string? modID
local function attributeCaller()
    if not callframeOk or attributionBroken then
        return nil
    end
    local ok, modID = pcall(attributeWalk)
    if not ok then
        latchAttributionBroken()
        return nil
    end
    return modID
end

---@vararg any
local function hookedPrint(...)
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
    -- A usable attribution needs the line before the gate (a mod ZUL does not manage gets it on
    -- the console); without one Per Mod is the unified path, and everywhere else a closed gate
    -- ends the print before a line is built.
    local permod = mode == "permod" and callframeOk and mapLegOk and not attributionBroken
    if not permod and not globalLevelGatePass() then
        return
    end
    local ok, line = pcall(formatArgs, ...)
    if not ok then
        return vanillaPrint(...)
    end
    local base = UNIFIED_SINK_BASE
    if permod then
        local modID = attributeCaller()
        if modID and not ZUL.shouldApplySandboxSettings(modID) then
            return vanillaPrint(line)
        end
        base = modID and sinkNameFor(modID) or UNIFIED_SINK_BASE
    end
    if not globalLevelGatePass() then
        return
    end
    local buf = appendLine(base, line)
    if buf.n >= FLUSH_MAX_LINES then
        flushSink(buf)
    end
end

if firstInstall then
    print = hookedPrint
end

local function flusher()
    local now = getTimestampMs()
    if now < nextFlushMs then
        return
    end
    nextFlushMs = now + FLUSH_INTERVAL_MS
    flushAll()
end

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

if firstInstall then
    Events.OnTickEvenPaused.Add(flusher)
    Events.OnSave.Add(flushAll)
    -- IngameState.enter (42.23.0) is the only place that fires OnGameStart, and a server
    -- never enters it; GameServer (42.23.0, :1543) is the only place that fires
    -- OnServerStarted. The probe is refreshed on both.
    Events.OnGameBoot.Add(probeEnvironment)
    Events.OnInitGlobalModData.Add(probeEnvironment)
    Events.OnInitWorld.Add(probeEnvironment)
    Events.OnGameStart.Add(probeEnvironment)
    Events.OnServerStarted.Add(probeEnvironment)
end

local bootChecksRegistered = false
local conflictWarned = false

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
