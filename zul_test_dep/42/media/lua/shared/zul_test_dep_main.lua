-- @author eScape <https://github.com/escapepz/ZUL>

-- zul_test_dep_main.lua
-- Scenario: a mod that depends on ZUL and prints from its own file.
-- Expected: require("zul") works, its logger writes <session>_ZUL_Dep.txt, and
-- in Per Mod mode its prints go to <session>_zul_test_dep_prints.txt.

local ZUL = require("zul")
local logger = ZUL.new("ZUL_Dep")

print("[zul_test_dep] load-time print")

local function runDependentMod()
    print("[zul_test_dep] print-after-start")

    logger:trace("Dep TRACE - Visible only when Global is TRACE")
    logger:debug("Dep DEBUG - Visible only when Global is DEBUG or TRACE")

    logger:info("Dep INFO - Should be VISIBLE")
    logger:warn("Dep WARN - Should be VISIBLE")
end

Events.OnInitGlobalModData.Add(runDependentMod)
