-- @author eScape <https://github.com/escapepz/ZUL>

local ZUL = require("zul")
local logger = ZUL.new("ZUL_Shared")
local check = require("zul_test/check")

local function runSharedTests()
    logger:info("--- Running Shared ZUL Tests (Config: Excluded) ---")

    logger:trace("Shared TRACE - Should be SILENT")
    logger:debug("Shared DEBUG - Should be SILENT")

    logger:info("Shared INFO - Should be VISIBLE")
    logger:warn("Shared WARN - Should be VISIBLE")

    logger:info("Mod Status", {
        modName = "ZUL_Shared",
        effectiveLevel = logger:getEffectiveLevel(),
        isIncluded = ZUL.shouldApplySandboxSettings("ZUL_Shared"),
        globalLevel = ZUL.sandboxOptions.globalLogLevel,
    })

    check.that(
        "S_SHARED",
        logger:getEffectiveLevel() == check.expectedLevel("ZUL_Shared"),
        "effectiveLevel=" .. tostring(logger:getEffectiveLevel())
    )
end

check.addScenario("OnInitGlobalModData", runSharedTests)
