-- @author eScape <https://github.com/escapepz/ZUL>

---@class ZulModule
---@field _vanillaPrint? function
---@field _printHookInstalled? boolean
local ZUL = {}

ZUL._VERSION = "2.0.0"

ZUL.Level = {
    TRACE = 10,
    DEBUG = 20,
    INFO = 30,
    WARN = 40,
    ERROR = 50,
    FATAL = 60,
    NONE = 100,
}

local LevelNames = {
    [10] = "TRACE",
    [20] = "DEBUG",
    [30] = "INFO",
    [40] = "WARN",
    [50] = "ERROR",
    [60] = "FATAL",
}

-- The levels set with ZUL.setLevel, by lower-case name: a mod name ignores case there.
ZUL.modLevels = {}
ZUL.defaultLevel = ZUL.Level.INFO

ZUL.sandboxOptions = {
    globalLogLevel = nil,
    printHookMode = nil,
    includeMods = {},
    excludeMods = {},
    loaded = false,
}
ZUL._initLogged = false

--- Default logging implementation (can be redefined by external mods)
--- @param modName string Name of the mod
--- @param fullMessage string Pre-formatted log message
function ZUL.logImpl(modName, fullMessage)
    writeLog(modName, fullMessage)
end

--- Resolve a level name (string) to its numeric value
--- @param level string | number
--- @return number
function ZUL.resolveLevel(level)
    if type(level) == "number" then
        return level
    end
    if type(level) == "string" then
        return ZUL.Level[level:upper()] or ZUL.Level.INFO
    end
    return ZUL.Level.INFO
end

---@class ZulSandboxVars
---@field GlobalLogLevel integer?
---@field PrintHookMode integer?
---@field IncludeMods string?
---@field ExcludeMods string?

---@class SandboxVars
---@field ZUL ZulSandboxVars?

--- Load sandbox options and apply settings
--- @param force boolean? If true, re-load even if already loaded (useful for server sync)
function ZUL.loadSandboxOptions(force)
    ---@diagnostic disable-next-line: unnecessary-if
    if ZUL.sandboxOptions.loaded and not force then
        return
    end

    local sandboxVars = SandboxVars
    if not sandboxVars or not sandboxVars.ZUL then
        return
    end

    -- SandboxOptions.toLua (42.23.0) writes every registered option into its group, and a key
    -- the sandbox file lacks keeps its default (SandboxOptions.fromTable): a group that is
    -- missing, or a key that is, is not a case the engine makes as far as read.
    local globalLevel = sandboxVars.ZUL.GlobalLogLevel
    if globalLevel == nil then
        return
    end

    local levelMap = {
        [1] = ZUL.Level.TRACE,
        [2] = ZUL.Level.DEBUG,
        [3] = ZUL.Level.INFO,
        [4] = ZUL.Level.WARN,
        [5] = ZUL.Level.ERROR,
        [6] = ZUL.Level.FATAL,
    }
    ZUL.sandboxOptions.globalLogLevel = levelMap[globalLevel] or ZUL.Level.INFO

    local printHookModeMap = {
        [1] = "off",
        [2] = "unified",
        [3] = "permod",
    }
    local printHookMode = sandboxVars.ZUL.PrintHookMode
    ZUL.sandboxOptions.printHookMode = printHookModeMap[printHookMode] or "unified"

    -- Names are only ever added: a forced read keeps a name that left a list, so such a
    -- name is gone only when the Lua state is built again: the next world, or a restart of
    -- the game (README, "Initialization Lifecycle").
    local includeMods = sandboxVars.ZUL.IncludeMods or ""
    if includeMods and includeMods ~= "" then
        for modName in string.gmatch(includeMods, "([^,]+)") do
            local trimmed = modName:match("^%s*(.-)%s*$")
            if trimmed ~= "" then
                ZUL.sandboxOptions.includeMods[trimmed:lower()] = true
            end
        end
    end

    local excludeMods = sandboxVars.ZUL.ExcludeMods or ""
    if excludeMods and excludeMods ~= "" then
        for modName in string.gmatch(excludeMods, "([^,]+)") do
            local trimmed = modName:match("^%s*(.-)%s*$")
            if trimmed ~= "" then
                ZUL.sandboxOptions.excludeMods[trimmed:lower()] = true
            end
        end
    end

    ZUL.sandboxOptions.loaded = true
end

--- Check if a mod should use ZUL sandbox settings
--- @param modName string? nil-safe: returns false when no mod name is given
--- @return boolean
function ZUL.shouldApplySandboxSettings(modName)
    if not modName then
        return false
    end
    local lowerName = modName:lower()

    if lowerName == "zul" then
        return false
    end

    if ZUL.sandboxOptions.excludeMods[lowerName] then
        return false
    end

    local hasIncludeList = false
    for _ in pairs(ZUL.sandboxOptions.includeMods) do
        hasIncludeList = true
        break
    end

    if not hasIncludeList then
        return true
    end

    return ZUL.sandboxOptions.includeMods[lowerName] == true
end

--- Set the log level for a specific mod
--- The name ignores case, as the sandbox lists do: the keys of ZUL.modLevels are lower case.
--- A name that is not a string is the key as it is.
--- @param modName string
--- @param level string | number (from ZUL.Level)
function ZUL.setLevel(modName, level)
    local key = type(modName) == "string" and modName:lower() or modName
    ZUL.modLevels[key] = ZUL.resolveLevel(level)
end

--- Get the current log level for a mod
--- The name ignores case, as in setLevel.
--- @param modName string
--- @return number
function ZUL.getEffectiveLevel(modName)
    local key = type(modName) == "string" and modName:lower() or modName
    if ZUL.modLevels[key] then
        return ZUL.modLevels[key]
    end

    ---@diagnostic disable-next-line: unnecessary-if
    if ZUL.shouldApplySandboxSettings(modName) and ZUL.sandboxOptions.globalLogLevel then
        return ZUL.sandboxOptions.globalLogLevel
    end

    return ZUL.defaultLevel
end

--- Check if logging is enabled for a given mod and level
--- @param modName string Name of the mod
--- @param level number Level to check
--- @return boolean: true if logging should proceed, false to skip
function ZUL.isLoggingEnabled(modName, level)
    level = level or ZUL.Level.INFO
    return level >= ZUL.getEffectiveLevel(modName)
end

local function getSide()
    if isServer() then
        return "[SERVER]"
    elseif isClient() then
        return "[CLIENT]"
    elseif not isMultiplayer() then
        return "[SINGLE_PLAYER]"
    else
        return "[UNKNOWN]"
    end
end

--- Serialize a value to string. A table prints as "{key=value, ...}", one level deep:
--- a nested table inside it prints as "{...}".
--- @param val any
--- @return string
function ZUL.serialize(val)
    if type(val) ~= "table" then
        return tostring(val)
    end

    local parts = {}
    for k, v in pairs(val) do
        local kStr = type(k) == "string" and k or "[" .. tostring(k) .. "]"
        local vStr
        if type(v) == "table" then
            vStr = "{...}"
        else
            vStr = tostring(v)
        end
        table.insert(parts, kStr .. "=" .. vStr)
    end
    return "{" .. table.concat(parts, ", ") .. "}"
end

local function _log(level, modName, message, context, details, usePrint)
    if not ZUL.isLoggingEnabled(modName, level) then
        return
    end

    local side = getSide()
    local levelName = LevelNames[level] or "LOG"
    local fullMessage

    if type(message) == "table" then
        fullMessage = string.format("%s [%s] %s", side, levelName, ZUL.serialize(message))
    elseif details then
        fullMessage = string.format(
            "%s [%s] [%s:%s] %s",
            side,
            levelName,
            message,
            context,
            ZUL.serialize(details)
        )
    elseif context then
        if type(context) == "table" then
            fullMessage =
                string.format("%s [%s] %s - %s", side, levelName, message, ZUL.serialize(context))
        else
            fullMessage =
                string.format("%s [%s] %s %s", side, levelName, message, tostring(context))
        end
    else
        fullMessage = string.format("%s [%s] %s", side, levelName, tostring(message))
    end

    if usePrint then
        (ZUL._vanillaPrint or print)(fullMessage)
    else
        ZUL.logImpl(modName, fullMessage)
    end
end

function ZUL.trace(modName, message, context, details)
    _log(ZUL.Level.TRACE, modName, message, context, details, false)
end

function ZUL.debug(modName, message, context, details)
    _log(ZUL.Level.DEBUG, modName, message, context, details, false)
end

function ZUL.info(modName, message, context, details)
    _log(ZUL.Level.INFO, modName, message, context, details, false)
end

function ZUL.warn(modName, message, context, details)
    _log(ZUL.Level.WARN, modName, message, context, details, false)
end

function ZUL.error(modName, message, context, details)
    _log(ZUL.Level.ERROR, modName, message, context, details, false)
end

function ZUL.fatal(modName, message, context, details)
    _log(ZUL.Level.FATAL, modName, message, context, details, false)
end

--- The call of v1, kept so that mods written for ZUL 1 work unchanged: level INFO, fixed;
--- written through print (ZUL._vanillaPrint once the hook is installed), not through ZUL.logImpl.
function ZUL.log(modName, message, context, details)
    _log(ZUL.Level.INFO, modName, message, context, details, true)
end

--- Create a child logger for a specific mod
--- @param modName string
--- @return table
function ZUL.new(modName)
    local child = {}

    function child:trace(msg, ctx, det)
        ZUL.trace(modName, msg, ctx, det)
    end

    function child:debug(msg, ctx, det)
        ZUL.debug(modName, msg, ctx, det)
    end

    function child:info(msg, ctx, det)
        ZUL.info(modName, msg, ctx, det)
    end

    function child:warn(msg, ctx, det)
        ZUL.warn(modName, msg, ctx, det)
    end

    function child:error(msg, ctx, det)
        ZUL.error(modName, msg, ctx, det)
    end

    function child:fatal(msg, ctx, det)
        ZUL.fatal(modName, msg, ctx, det)
    end

    function child:log(msg, ctx, det)
        ZUL.log(modName, msg, ctx, det)
    end

    function child:setLevel(level)
        ZUL.setLevel(modName, level)
    end

    function child:getEffectiveLevel()
        return ZUL.getEffectiveLevel(modName)
    end

    function child:isLoggingEnabled(level)
        return ZUL.isLoggingEnabled(modName, level)
    end

    return child
end

return ZUL
