-- zul2_stubs.lua — clean-room stubs for the PZ globals that zul2 needs and the
-- testkit core/packs do not provide. Loaded by runner.run via PZSTUBS-style
-- config (tests/run.lua), AFTER core stubs and the java pack, BEFORE specs.
-- Every global here is our own implementation sized to the zul2 call sites;
-- sources are cited per section (zul2/*.lua line refs on v2-dev @ 4d6a3c7).

-- ---- console capture ------------------------------------------------------
-- zul_print_hook.lua:27 captures `print` as vanillaPrint at require time, so
-- the capture must be installed before any spec requires the hook. We forward
-- to the real print so pzspec output stays visible, and record every call.
local realPrint = print
_G.__console = {}
_G.__print_capture = function(...)
    local n = select("#", ...)
    local parts = {}
    for i = 1, n do
        parts[i] = tostring(select(i, ...))
    end
    table.insert(_G.__console, table.concat(parts, "\t"))
    return realPrint(...)
end
_G.print = _G.__print_capture

-- ---- writeLog with fail switch --------------------------------------------
-- Overrides the core stub so specs can simulate sink failure: hookedPrint
-- degrades to vanillaPrint when pcall(writeLog, ...) fails
-- (zul_print_hook.lua:168-171). Same capture contract as core otherwise.
_G._pz_logs = _G._pz_logs or {}
_G.__zul_writeLog_fail = false
_G.writeLog = function(category, message)
    if _G.__zul_writeLog_fail then
        error("writeLog unavailable", 2)
    end
    table.insert(_G._pz_logs, { category = category, message = message })
end

-- ---- SandboxVars ----------------------------------------------------------
-- zul.lua:66 reads the global at loadSandboxOptions call time and early-returns
-- on a missing .ZUL namespace (zul.lua:68). Game pack semantics (SURFACE.md D6):
-- namespace-agnostic store. Kept permanently defined so PZ_STRICT unknown-global
-- reads inside mod code stay legal; specs mutate SandboxVars.ZUL per test.
_G.SandboxVars = {}

-- ---- callframe stack (per-mod attribution, Mechanism B) -------------------
-- zul_print_hook.lua:18-20, 239-273 walks getCoroutineCallframeStack(coro, i)
-- frames from getCallframeTop(coro)-1 down, reading prototype filenames via
-- getFilenameOfCallframe. The walk breaks at the first non-hook basename and
-- requires a hook frame before it (sawHook). The fake stack is a map of frame
-- index -> {filename = string}|nil plus the top; specs configure it per test.
_G.__zul_frames = { stack = {}, top = 0, fail_get = false }
_G.getCurrentCoroutine = function()
    return { zulFakeCoroutine = true }
end
_G.getCallframeTop = function()
    return _G.__zul_frames.top
end
_G.getCoroutineCallframeStack = function(_, i)
    if _G.__zul_frames.fail_get then
        error("callframe stack unavailable", 2)
    end
    return _G.__zul_frames.stack[i]
end
_G.getFilenameOfCallframe = function(frame)
    return frame and frame.filename or nil
end

-- ---- activated mods + file ownership (map leg) ----------------------------
-- zul_print_hook.lua:21, 199-226: resolveBasename probes
-- getModFileReader(modID, "media/lua/<shared|client|server>/<basename>", false)
-- for every activated mod ID from getActivatedMods() (ArrayList: size/get 0-based).
-- readers maps "<modID>|<path>" -> truthy reader; the zul2 self-reader must be
-- present for probeEnvironment's mapLegOk probe (zul_print_hook.lua:379).
_G.__zul_files = {
    activated = {},
    readers = {
        ["zul2|media/lua/shared/zul2/zul.lua"] = { zulFakeReader = true },
    },
}
_G.getActivatedMods = function()
    local list = ArrayList.new()
    for i = 1, #_G.__zul_files.activated do
        list:add(_G.__zul_files.activated[i])
    end
    return list
end
_G.getModFileReader = function(modID, path, create)
    return _G.__zul_files.readers[modID .. "|" .. path] or nil
end

-- ---- events missing from the testkit allowlist -----------------------------
-- zul2 registers OnTickEvenPaused (:398), OnSave (:399), OnInitWorld (:404) and
-- OnServerStarted (:406); all are real PZ events but absent from the testkit's
-- events_list, so under PZ_STRICT=1 reading them errors. AddEvent registers the
-- name into the allowlist (bypassing strict) and creates the dispatcher.
for _, name in ipairs({ "OnTickEvenPaused", "OnSave", "OnInitWorld", "OnServerStarted" }) do
    LuaEventManager.AddEvent(name)
end
