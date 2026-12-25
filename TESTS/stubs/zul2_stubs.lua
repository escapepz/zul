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

_G._pz_logs = _G._pz_logs or {}
_G.__zul_writeLog_fail = false
_G.writeLog = function(category, message)
    if _G.__zul_writeLog_fail then
        error("writeLog unavailable", 2)
    end
    table.insert(_G._pz_logs, { category = category, message = message })
end

_G.SandboxVars = {}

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

for _, name in ipairs({ "OnTickEvenPaused", "OnSave", "OnInitWorld", "OnServerStarted" }) do
    LuaEventManager.AddEvent(name)
end
