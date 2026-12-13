-- @author eScape <https://github.com/escapepz/ZUL>

-- BYPASS DEMO capture (documented hook limitation): `local print = print` snapshots
-- whatever `print` holds at the moment this line executes, so a capture taken BEFORE
-- ZUL's hook installs bypasses the hook forever. Which print is captured depends on load
-- order: mods load in mod-list order and each mod's shared/ files sort
-- case-insensitively, so with the intended test setup (ZUL active, listed before
-- zul_test) zul_print_hook.lua has already replaced print when this file loads and this
-- local captures the HOOKED print, not vanilla. The demo call below therefore still goes
-- through the hook here; a true bypass only happens in a file that loads BEFORE ZUL
-- installs its hook. (Captured under a distinct name so the scenario's other prints
-- always exercise the global hooked print path.)
local capturedPrint = print

-- pcall-require pattern (as zul_test_guardrails): the scenario must not crash when ZUL
-- is absent. A failed require does not throw in PZ - it logs and returns nil - so
-- shape-check the result instead of trusting the pcall status alone.
local hasZUL, ZUL = pcall(require, "zul")
if not hasZUL or type(ZUL) ~= "table" then
    print("[zul_test] ZUL not found or invalid - scenario skipped, prints stay vanilla")
    return
end
local check = require("zul_test/check")

print("[zul_test] load-time print (global print during shared/ file load)")

capturedPrint("[zul_test] bypass demo via captured local print (captured after hook install)")

local function runPrintHookTests()
    local hookInstalled = ZUL._printHookInstalled == true
    local mode = ZUL.sandboxOptions.printHookMode or "unified"
    print("[zul_test] === print hook scenario start ===")
    print("[zul_test] hookInstalled=" .. tostring(hookInstalled) .. ", mode=" .. tostring(mode))
    local hook = ZUL.sandboxOptions.printHookMode
    check.that(
        "S_HOOK",
        hook == "off" or hook == "unified" or hook == "permod",
        "hook=" .. tostring(hook)
    )

    print("[zul_test] runtime print inside OnInitGlobalModData handler")

    print("[zul_test] fidelity 1/4: print() - next line is empty")
    print()
    print("[zul_test] fidelity 2/4: print(nil) - next line is 'nil'")
    print(nil)
    print("[zul_test] fidelity 3/4: print({a = 1}) - next line is raw table tostring")
    print({ a = 1 })
    print("[zul_test] fidelity 4/4: multi-arg - next line is tab-joined")
    print("[zul_test] a", "b", "c")

    print("[zul_test] === print hook scenario end ===")
end

local function printProbes()
    print("[zul_test] probe-after-start")
    print("[zul_test] probe-tab-a", "probe-tab-b")
end

check.addScenario("OnGameBoot", function()
    print("[zul_test] probe-at-boot")
end)
check.addScenario("OnInitGlobalModData", runPrintHookTests)
check.addScenario("OnServerStarted", printProbes)
check.addScenario("OnGameStart", printProbes)
