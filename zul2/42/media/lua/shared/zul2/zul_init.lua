-- @author eScape <https://github.com/escapepz/ZUL>

local ZUL = require("zul")

local LevelNames = {
    [10] = "TRACE",
    [20] = "DEBUG",
    [30] = "INFO",
    [40] = "WARN",
    [50] = "ERROR",
    [60] = "FATAL",
}

-- The sandbox options count the levels and the modes from 1: the refresh line names
-- those indexes, the values the user chose.
local LevelIndexes = {
    [10] = "1",
    [20] = "2",
    [30] = "3",
    [40] = "4",
    [50] = "5",
    [60] = "6",
}

local ModeIndexes = {
    off = "1",
    unified = "2",
    permod = "3",
}

-- The settings as ZUL held them after the last read that found them loaded.
local lastSnapshot

--- The names of a mod list (includeMods or excludeMods) sorted and joined by commas: the
--- same names give the same string whatever the order of the table. The keys are strings
--- by construction (loadSandboxOptions stores them lower-cased); tostring turns anything
--- else into a string as well, so the sort cannot raise. Never raises: what is not a table
--- gives an empty string.
--- @param mods table<string, boolean>?
--- @return string
local function joinedNames(mods)
    if type(mods) ~= "table" then
        return ""
    end

    local names = {}
    local count = 0
    for name in pairs(mods) do
        count = count + 1
        names[count] = tostring(name)
    end
    table.sort(names)
    return table.concat(names, ",")
end

--- The four settings ZUL keeps, as strings: the sandbox indexes of the level and of the
--- print hook mode, and the two mod lists (loadSandboxOptions stores them lower-cased).
--- Never raises: every field is a string, also while the settings are not loaded.
--- @param sandbox table ZUL.sandboxOptions
--- @return table level, mode, include, exclude
local function snapshot(sandbox)
    local level = sandbox.globalLogLevel
    local mode = sandbox.printHookMode
    return {
        level = level and LevelIndexes[level] or "",
        mode = mode and ModeIndexes[mode] or "",
        include = joinedNames(sandbox.includeMods),
        exclude = joinedNames(sandbox.excludeMods),
    }
end

--- True when two snapshots hold the same four settings. A missing snapshot never matches:
--- another mod can load the settings through ZUL.loadSandboxOptions before a read of this
--- file finds them, and ZUL has not reported them yet.
--- @param a table? the snapshot before the read
--- @param b table the snapshot after it
--- @return boolean
local function sameSnapshot(a, b)
    return a ~= nil
        and a.level == b.level
        and a.mode == b.mode
        and a.include == b.include
        and a.exclude == b.exclude
end

local function initializeZUL(force)
    local before = lastSnapshot
    local sandbox = ZUL.sandboxOptions
    local wasLoaded = sandbox.loaded

    ZUL.loadSandboxOptions(force)

    local current = snapshot(sandbox)
    local isLoaded = sandbox.loaded
    local logger = ZUL.new("ZUL")
    logger:setLevel("TRACE")

    ---@diagnostic disable-next-line: unnecessary-if
    if not wasLoaded and isLoaded then
        ZUL._initLogged = true
        logger:info("ZUL Framework initialized with sandbox settings")
        local level = sandbox.globalLogLevel or ZUL.defaultLevel
        logger:debug("Global Level: " .. level .. " (" .. (LevelNames[level] or level) .. ")")

        local includeCount = 0
        for _ in pairs(sandbox.includeMods) do
            includeCount = includeCount + 1
        end
        if includeCount > 0 then
            logger:debug("Filtering enabled for " .. includeCount .. " mods")
        end
    elseif wasLoaded and isLoaded and force then
        if not sameSnapshot(before, current) then
            logger:trace(
                "ZUL sandbox settings refreshed: GlobalLogLevel="
                    .. current.level
                    .. " PrintHookMode="
                    .. current.mode
                    .. " IncludeMods="
                    .. current.include
                    .. " ExcludeMods="
                    .. current.exclude
            )
        end

        ---@diagnostic disable-next-line: unnecessary-if
    elseif not isLoaded then
        logger:trace("ZUL searching for SandboxVars...")
    end

    if sandbox.loaded then
        lastSnapshot = current
    end
end

Events.OnGameBoot.Add(function()
    -- A server has the sandbox of the session before this event: a dedicated one, or the
    -- server process a co-op host starts. A client and single-player get it later, so there
    -- the first read is OnInitGlobalModData.
    if isServer() then
        initializeZUL()
    end
end)
Events.OnInitGlobalModData.Add(function()
    initializeZUL(true)
end)
-- Final entry check for Client and Server environments.
-- On the Server, OnGameStart will never fire (silent).
Events.OnGameStart.Add(function()
    initializeZUL(true)
end)
-- On the Client, OnServerStarted will never fire (silent).
Events.OnServerStarted.Add(function()
    initializeZUL(true)
end)
