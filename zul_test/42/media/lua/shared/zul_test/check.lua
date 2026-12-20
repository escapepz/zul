-- @author eScape <https://github.com/escapepz/ZUL>

-- zul_test/check.lua
-- The registry, the core checks and the verdict of the zul_test suite. The
-- scenario files put their functions in the buckets of four events through this
-- module, and the module alone registers the handlers of those events: the
-- first two events run their bucket; OnGameStart runs its bucket and finishes
-- the suite; OnServerStarted does the same. Each side has one of the two: a
-- dedicated server, and the server process a co-op host starts, end at
-- OnServerStarted; a client and single-player end at OnGameStart. So every
-- scenario of that side has run before the verdict.
--
-- The engine runs this file at load like every file under shared/, and a later
-- require("zul_test/check") returns the table of that run. So the file does
-- nothing at load except the ZUL check and the four registrations.
--
-- The suite is not told the configuration. It reads the raw SandboxVars.ZUL
-- values, echoes them in the RAW line, and checks that ZUL behaves as its
-- documented rules predict for those values.

local hasZUL, ZUL = pcall(require, "zul")

-- Every line of the suite goes through here: the vanilla print that the hook
-- of ZUL has saved, else the global print. So the lines reach the console in
-- every mode and at every level.
local function emit(line)
    local vanillaPrint = type(ZUL) == "table" and ZUL._vanillaPrint or nil
    if type(vanillaPrint) == "function" then
        vanillaPrint(line)
    else
        print(line)
    end
end

if not hasZUL or type(ZUL) ~= "table" then
    emit("[ZUL_TEST] VERDICT SKIP")
    local function noop() end
    return {
        addScenario = noop,
        that = noop,
        expectedLevel = function()
            return 30
        end,
        finish = noop,
    }
end

local MIN_PASS = 18

-- The sandbox counts the levels and the modes from 1: the indexes are what the
-- user chose, the values what ZUL holds.
local LEVEL_MAP = {
    [1] = 10,
    [2] = 20,
    [3] = 30,
    [4] = 40,
    [5] = 50,
    [6] = 60,
}
local MODE_MAP = {
    [1] = "off",
    [2] = "unified",
    [3] = "permod",
}

local SIDE_TAGS = { server = "[SERVER]", client = "[CLIENT]", sp = "[SINGLE_PLAYER]" }

local EXPECTED_LEVELS = {
    TRACE = 10,
    DEBUG = 20,
    INFO = 30,
    WARN = 40,
    ERROR = 50,
    FATAL = 60,
    NONE = 100,
}

local PUBLIC_FUNCTIONS = {
    "new",
    "log",
    "trace",
    "debug",
    "info",
    "warn",
    "error",
    "fatal",
    "setLevel",
    "getEffectiveLevel",
    "isLoggingEnabled",
    "shouldApplySandboxSettings",
    "resolveLevel",
    "serialize",
    "loadSandboxOptions",
}

local LOGGER_METHODS = {
    "trace",
    "debug",
    "info",
    "warn",
    "error",
    "fatal",
    "log",
    "setLevel",
    "getEffectiveLevel",
    "isLoggingEnabled",
}

-- Two names that are on no list of the sandbox.
local UNLISTED = { "ZUL_TestNobody", "ZUL_TestNothing" }

local check = {}

local buckets = {
    OnGameBoot = {},
    OnInitGlobalModData = {},
    OnGameStart = {},
    OnServerStarted = {},
}

local passed = 0
local failed = 0
local finished = false

--- The names of a raw mod list, as ZUL stores them: split on commas, trimmed and
--- lower-cased. Anything that is not a string reads as an empty list.
--- @return table names, number count
local function splitNames(raw)
    local names, count = {}, 0
    for name in string.gmatch(type(raw) == "string" and raw or "", "([^,]+)") do
        local trimmed = string.match(name, "^%s*(.-)%s*$")
        if trimmed ~= "" then
            count = count + 1
            names[string.lower(trimmed)] = true
        end
    end
    return names, count
end

--- The settings as the sandbox holds them, read at call time. `block` is the raw
--- SandboxVars.ZUL table, nil while the engine has not loaded it. Never raises.
--- @return table block, level, mode, includes, excludes, includeCount
local function rawSettings()
    local sandboxVars = SandboxVars
    local block = type(sandboxVars) == "table" and sandboxVars.ZUL or nil
    if type(block) ~= "table" then
        block = nil
    end
    local includes, includeCount = splitNames(block and block.IncludeMods)
    local excludes = splitNames(block and block.ExcludeMods)
    return {
        block = block,
        level = block and block.GlobalLogLevel or nil,
        mode = block and block.PrintHookMode or nil,
        includeText = block and block.IncludeMods or "",
        excludeText = block and block.ExcludeMods or "",
        includes = includes,
        excludes = excludes,
        includeCount = includeCount,
    }
end

--- True when the rules give a name the global level: it is not excluded, and the
--- include list is empty or holds it. `name` is lower-case.
local function appliesTo(raw, name)
    return not raw.excludes[name] and (raw.includeCount == 0 or raw.includes[name] == true)
end

--- A name the rules give the global level: of the include list, the alphabetically
--- first name that is neither excluded nor "zul"; a probe name when the list is
--- empty. Nil when the list holds no such name. The framework itself is never
--- managed, so "zul" is not a candidate.
--- @return string?
local function managedName(raw)
    local names, count = {}, 0
    for name in pairs(raw.includes) do
        if name ~= "zul" and not raw.excludes[name] then
            count = count + 1
            names[count] = name
        end
    end
    table.sort(names)
    if count > 0 then
        return names[1]
    end
    if raw.includeCount == 0 then
        return "ZUL_TestManaged"
    end
    return nil
end

local function side()
    if isServer() then
        return "server"
    elseif isClient() then
        return "client"
    end
    return "sp"
end

local function rawLine(where)
    local raw = rawSettings()
    return "[ZUL_TEST] RAW side="
        .. where
        .. " GlobalLogLevel="
        .. tostring(raw.level)
        .. " PrintHookMode="
        .. tostring(raw.mode)
        .. ' IncludeMods="'
        .. tostring(raw.includeText)
        .. '" ExcludeMods="'
        .. tostring(raw.excludeText)
        .. '" loaded='
        .. tostring(ZUL.sandboxOptions.loaded == true)
        .. " hook="
        .. tostring(ZUL.sandboxOptions.printHookMode or "off")
end

--- Records one check: prints its line at once and counts it.
--- @param id string
--- @param condition boolean
--- @param detail string?
function check.that(id, condition, detail)
    local line
    if condition then
        passed = passed + 1
        line = "[ZUL_TEST] PASS " .. tostring(id)
    else
        failed = failed + 1
        line = "[ZUL_TEST] FAIL " .. tostring(id)
    end
    if detail then
        line = line .. " " .. tostring(detail)
    end
    emit(line)
end

--- Puts a scenario function in the bucket of one of the four events.
--- @param event string
--- @param fn function
function check.addScenario(event, fn)
    local bucket = buckets[event]
    bucket[#bucket + 1] = fn
end

--- The level the rules give a mod: a per-mod level when one is set (ZUL.setLevel),
--- else the global level when the name applies, else INFO, the default of the framework.
--- @param modName string
--- @return number
function check.expectedLevel(modName)
    -- A per-mod level wins over the sandbox: the rule that C07 pins.
    if ZUL.modLevels[string.lower(modName)] then
        return ZUL.modLevels[string.lower(modName)]
    end
    local raw = rawSettings()
    if appliesTo(raw, string.lower(modName)) then
        return LEVEL_MAP[raw.level] or 30
    end
    return 30
end

-- A bucket runs its functions in order. A function that throws is a failed check.
local function runBucket(event)
    local bucket = buckets[event]
    for i = 1, #bucket do
        local ok, err = pcall(bucket[i])
        if not ok then
            check.that("scenario " .. event .. "#" .. i, false, tostring(err))
        end
    end
end

-- Runs one function of ZUL over cases of { label, input, expected }: false and
-- the first value that differs, else true and a detail that names every value.
local function compareAll(method, cases)
    local parts = {}
    for i = 1, #cases do
        local case = cases[i]
        local got = ZUL[method](case[2])
        if got ~= case[3] then
            return false, case[1] .. "=" .. tostring(got) .. " expected=" .. tostring(case[3])
        end
        parts[i] = case[1] .. "=" .. tostring(got)
    end
    return true, table.concat(parts, " ")
end

-- The module of require("zul") is the module of require("zul2/zul"), and it is
-- the one this checker holds.
local function coreC01()
    local viaShim = require("zul")
    local direct = require("zul2/zul")
    local holds = type(viaShim) == "table" and viaShim == direct and direct == ZUL
    local detail = "same=" .. tostring(viaShim == direct) .. " checked=" .. tostring(direct == ZUL)
    return holds, detail
end

local function coreC02()
    return ZUL._VERSION == "2.0.0", "version=" .. tostring(ZUL._VERSION)
end

-- The levels are the seven of the spec and nothing more; the public functions exist.
local function coreC03()
    local level = ZUL.Level
    local levelCount = 0
    for _ in pairs(level) do
        levelCount = levelCount + 1
    end
    for name, value in pairs(EXPECTED_LEVELS) do
        if level[name] ~= value then
            return false, "Level." .. name .. "=" .. tostring(level[name]) .. " expected=" .. value
        end
    end
    for i = 1, #PUBLIC_FUNCTIONS do
        local name = PUBLIC_FUNCTIONS[i]
        if type(ZUL[name]) ~= "function" then
            return false, name .. "=" .. type(ZUL[name])
        end
    end
    return levelCount == 7, "levels=" .. levelCount .. " functions=" .. #PUBLIC_FUNCTIONS
end

-- A child logger has its ten methods.
local function coreC04()
    local logger = ZUL.new("ZUL_Test")
    for i = 1, #LOGGER_METHODS do
        local name = LOGGER_METHODS[i]
        if type(logger[name]) ~= "function" then
            return false, name .. "=" .. type(logger[name])
        end
    end
    return true, "methods=" .. #LOGGER_METHODS
end

local function coreC05()
    local cases = {
        { "debug", "debug", 20 },
        { "WARN", "WARN", 40 },
        { "25", 25, 25 },
        { "nope", "nope", 30 },
        { "nil", nil, 30 },
    }
    return compareAll("resolveLevel", cases)
end

local function coreC06()
    local cases = {
        { "scalar", 42, "42" },
        { "table", { a = 1 }, "{a=1}" },
        { "nested", { nested = { 1 } }, "{nested={...}}" },
    }
    return compareAll("serialize", cases)
end

-- A per-mod level wins over the sandbox: the probe stays at WARN at Global TRACE.
local function coreC07()
    local probe = "ZUL_TestOverride"
    local globalLevel = ZUL.sandboxOptions.globalLogLevel
    local ok, effective = pcall(function()
        ZUL.sandboxOptions.globalLogLevel = ZUL.Level.TRACE
        ZUL.setLevel(probe, "WARN")
        return ZUL.getEffectiveLevel(probe)
    end)
    -- The override is removed and the global level put back, whatever happened.
    ZUL.modLevels[string.lower(probe)] = nil
    ZUL.sandboxOptions.globalLogLevel = globalLevel
    local removed = ZUL.modLevels[string.lower(probe)] == nil
    local holds = ok and effective == 40 and removed
    local detail = "global=10 got=" .. tostring(effective) .. " removed=" .. tostring(removed)
    return holds, detail
end

-- The framework is never managed: by name and without a name.
local function coreC08()
    local framework = ZUL.shouldApplySandboxSettings("zul")
    local unnamed = ZUL.shouldApplySandboxSettings(nil)
    local holds = framework == false and unnamed == false
    local detail = "zul=" .. tostring(framework) .. " nil=" .. tostring(unnamed)
    return holds, detail
end

-- The framework answers for the lists as the rules say, for every listed name
-- and for two names that are on no list, in lower-case and in upper-case.
local function coreC09()
    local raw = rawSettings()
    local globalLevel = LEVEL_MAP[raw.level] or 30
    local names, count = {}, 0
    local function add(name)
        count = count + 1
        names[count] = name
    end
    for name in pairs(raw.includes) do
        add(name)
    end
    for name in pairs(raw.excludes) do
        add(name)
    end
    add(UNLISTED[1])
    add(UNLISTED[2])
    for i = 1, count do
        local name = names[i]
        -- The framework itself is never managed, whatever the lists say.
        local applies = name ~= "zul" and appliesTo(raw, name)
        local spellings = { name, string.upper(name) }
        for j = 1, 2 do
            local spelling = spellings[j]
            local expected = ZUL.modLevels[string.lower(spelling)]
                or (applies and globalLevel or 30)
            local got = ZUL.shouldApplySandboxSettings(spelling)
            local level = ZUL.getEffectiveLevel(spelling)
            if got ~= applies or level ~= expected then
                local detail = "name="
                    .. spelling
                    .. " applies="
                    .. tostring(got)
                    .. " level="
                    .. tostring(level)
                    .. " expected applies="
                    .. tostring(applies)
                    .. " level="
                    .. expected
                return false, detail
            end
        end
    end
    return true, "names=" .. count .. " spellings=2 level=" .. globalLevel
end

-- The parsed state is the raw values: the level map, the mode map, loaded.
local function coreC10()
    local raw = rawSettings()
    local parsedLevel = ZUL.sandboxOptions.globalLogLevel
    local parsedMode = ZUL.sandboxOptions.printHookMode
    local loaded = ZUL.sandboxOptions.loaded
    local holds = parsedLevel == (LEVEL_MAP[raw.level] or 30)
        and parsedMode == (MODE_MAP[raw.mode] or "unified")
        and loaded == true
    local detail = "parsed="
        .. tostring(parsedLevel)
        .. " raw="
        .. tostring(raw.level)
        .. " hook="
        .. tostring(parsedMode)
        .. " mode="
        .. tostring(raw.mode)
        .. " loaded="
        .. tostring(loaded)
    return holds, detail
end

-- Logging is on at the effective level of a name and off one step below it.
local function coreC11()
    local managed = managedName(rawSettings())
    local names = { UNLISTED[1] }
    if managed then
        names[2] = managed
    end
    local parts, count = {}, 0
    for i = 1, #names do
        local name = names[i]
        local effective = check.expectedLevel(name)
        local atLevel = ZUL.isLoggingEnabled(name, effective)
        local below = ZUL.isLoggingEnabled(name, effective - 10)
        if atLevel ~= true or below ~= false then
            local detail = "name="
                .. name
                .. " level="
                .. effective
                .. " at="
                .. tostring(atLevel)
                .. " below="
                .. tostring(below)
            return false, detail
        end
        count = count + 1
        parts[count] = name .. "=" .. effective
    end
    return true, table.concat(parts, " ")
end

-- A forced reload follows a changed GlobalLogLevel, and the state is restored.
local function coreC12()
    local vars = rawSettings().block
    if not vars then
        return false, "SandboxVars.ZUL is missing"
    end
    local before = ZUL.sandboxOptions.globalLogLevel
    local original = vars.GlobalLogLevel
    local other = original == 6 and 5 or 6
    local followed, parsed = pcall(function()
        vars.GlobalLogLevel = other
        ZUL.loadSandboxOptions(true)
        return ZUL.sandboxOptions.globalLogLevel
    end)
    local restored, back = pcall(function()
        vars.GlobalLogLevel = original
        ZUL.loadSandboxOptions(true)
        return ZUL.sandboxOptions.globalLogLevel
    end)
    local holds = followed and restored and parsed == LEVEL_MAP[other] and back == before
    local detail = "other="
        .. other
        .. " parsed="
        .. tostring(parsed)
        .. " before="
        .. tostring(before)
        .. " back="
        .. tostring(back)
    return holds, detail
end

-- The line a logger hands to the sink is "[<SIDE>] [INFO] <message>".
local function coreC13()
    local original = ZUL.logImpl
    local previous = ZUL.modLevels["zul_test"]
    local capturedMod, capturedLine
    -- The wrapper keeps the line, so the probe writes no log file.
    ZUL.logImpl = function(modName, fullMessage)
        capturedMod, capturedLine = modName, fullMessage
    end
    local ok, err = pcall(function()
        -- A level of its own lets INFO pass the gate at every global level.
        ZUL.setLevel("ZUL_Test", "TRACE")
        ZUL.new("ZUL_Test"):info("fmt probe")
    end)
    ZUL.logImpl = original
    ZUL.modLevels["zul_test"] = previous
    local expected = SIDE_TAGS[side()] .. " [INFO] fmt probe"
    local holds = ok and capturedMod == "ZUL_Test" and capturedLine == expected
    local detail = "mod="
        .. tostring(capturedMod)
        .. " line="
        .. tostring(capturedLine)
        .. (ok and "" or (" error=" .. tostring(err)))
    return holds, detail
end

-- ZUL.log follows the level gate: at Global WARN a managed name writes nothing
-- and an excluded name writes the line.
local function coreC14()
    local raw = rawSettings()
    local vars = raw.block
    if not vars then
        return false, "SandboxVars.ZUL is missing"
    end
    local managed = managedName(raw)
    local originalLevel, originalExclude = vars.GlobalLogLevel, vars.ExcludeMods
    local originalPrint = ZUL._vanillaPrint
    local written, writtenCount = {}, 0
    -- The wrapper keeps every line, so the probe prints nothing.
    local function keep(line)
        writtenCount = writtenCount + 1
        written[writtenCount] = line
    end
    local managedWrites
    local ok, err = pcall(function()
        vars.GlobalLogLevel = 4
        vars.ExcludeMods = "ZUL_TestExcluded"
        ZUL.loadSandboxOptions(true)
        ZUL._vanillaPrint = keep
        if managed then
            ZUL.log(managed, "gate probe")
        end
        managedWrites = writtenCount
        ZUL.log("ZUL_TestExcluded", "gate probe")
    end)
    -- Both values are put back and the settings reloaded, whatever happened above.
    ZUL._vanillaPrint = originalPrint
    vars.GlobalLogLevel = originalLevel
    vars.ExcludeMods = originalExclude
    local reloaded, reloadErr = pcall(function()
        ZUL.loadSandboxOptions(true)
    end)
    -- The loader never removes a name from a list: the probe stays excluded for the
    -- session unless it is taken out here.
    ZUL.sandboxOptions.excludeMods.zul_testexcluded = nil
    local expected = SIDE_TAGS[side()] .. " [INFO] gate probe"
    local notes = ok and "" or (" error=" .. tostring(err))
    if not reloaded then
        notes = notes .. " reload=" .. tostring(reloadErr)
    end
    local holds = ok
        and reloaded
        and (managed == nil or managedWrites == 0)
        and writtenCount == 1
        and written[1] == expected
    local detail = "managed="
        .. tostring(managed)
        .. " writes="
        .. tostring(managedWrites)
        .. " excluded="
        .. writtenCount
        .. notes
    return holds, detail
end

-- The hook is installed, and print is no longer the vanilla print.
local function coreC15()
    local installed = ZUL._printHookInstalled
    local vanillaPrint = ZUL._vanillaPrint
    local holds = installed == true and type(vanillaPrint) == "function" and print ~= vanillaPrint
    local detail = "installed="
        .. tostring(installed)
        .. " vanilla="
        .. type(vanillaPrint)
        .. " hooked="
        .. tostring(print ~= vanillaPrint)
    return holds, detail
end

-- The fifteen core checks, in the order of the spec. A check returns false and
-- a detail that names the values it compared, or true and a detail; a throw is
-- a failed check too.
local CORE = {
    { "C01", coreC01 },
    { "C02", coreC02 },
    { "C03", coreC03 },
    { "C04", coreC04 },
    { "C05", coreC05 },
    { "C06", coreC06 },
    { "C07", coreC07 },
    { "C08", coreC08 },
    { "C09", coreC09 },
    { "C10", coreC10 },
    { "C11", coreC11 },
    { "C12", coreC12 },
    { "C13", coreC13 },
    { "C14", coreC14 },
    { "C15", coreC15 },
}

--- Ends the suite: the RAW line, the core checks, the summary and the verdict.
--- Runs once: the first call ends the suite.
function check.finish()
    if finished then
        return
    end
    finished = true
    local where = side()
    local built, raw = pcall(rawLine, where)
    if not built then
        raw = "[ZUL_TEST] RAW side=" .. where .. " unreadable: " .. tostring(raw)
    end
    emit(raw)
    for i = 1, #CORE do
        local id, coreCheck = CORE[i][1], CORE[i][2]
        local ok, verdict, detail = pcall(coreCheck)
        check.that(id, ok and verdict, ok and detail or tostring(verdict))
    end
    emit("[ZUL_TEST] SUMMARY side=" .. where .. " passed=" .. passed .. " failed=" .. failed)
    if failed == 0 and passed >= MIN_PASS then
        emit("[ZUL_TEST] VERDICT PASS")
    else
        emit("[ZUL_TEST] VERDICT FAIL")
    end
end

Events.OnGameBoot.Add(function()
    runBucket("OnGameBoot")
end)
Events.OnInitGlobalModData.Add(function()
    runBucket("OnInitGlobalModData")
end)
Events.OnGameStart.Add(function()
    runBucket("OnGameStart")
    check.finish()
end)
Events.OnServerStarted.Add(function()
    runBucket("OnServerStarted")
    -- Finishes unless this process is also a client. No process of the engine is both (a
    -- co-op host starts its server as a second process); the guard costs nothing and keeps
    -- the suite right if one ever is.
    if not isClient() then
        check.finish()
    end
end)

return check
