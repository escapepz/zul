-- @author eScape <https://github.com/escapepz/ZUL>

local ZUL = require("zul")
local logger = ZUL.new("ZUL_Server")
local check = require("zul_test/check")

local function runServerTests()
    if not isServer() then
        return
    end

    logger:info("--- Running Server ZUL Tests (Config: Untracked) ---")

    logger:trace("Server TRACE - Should be SILENT")
    logger:debug("Server DEBUG - Should be SILENT")

    logger:info("Server INFO - Should be VISIBLE")

    logger:info("Mod Status", {
        modName = "ZUL_Server",
        effectiveLevel = logger:getEffectiveLevel(),
        isIncluded = ZUL.shouldApplySandboxSettings("ZUL_Server"),
        globalLevel = ZUL.sandboxOptions.globalLogLevel,
    })

    check.that(
        "S_SERVER",
        logger:getEffectiveLevel() == check.expectedLevel("ZUL_Server"),
        "effectiveLevel=" .. tostring(logger:getEffectiveLevel())
    )
end

check.addScenario("OnServerStarted", runServerTests)
