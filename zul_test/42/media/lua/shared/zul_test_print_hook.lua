-- @author eScape <https://github.com/escapepz/ZUL>

-- zul_test_print_hook.lua
-- Scenario: Global print hook capture (load-time, runtime, bypass demo, format fidelity)
-- Expected: Every [zul_test] line is captured by ZUL's print hook and flushed by its
-- OnTickEvenPaused flusher (~every 2s) into the sink's writeLog log file: the unified
-- "ZUL_Prints" sink, or the per-mod "zul_test_prints" sink in permod mode. With
-- PrintHookMode off, or with ZUL absent (hook never installs), the same lines go to the
-- console log instead.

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

-- (a) Load-time capture: runs during shared/ file load, before any event fires.
print("[zul_test] load-time print (global print during shared/ file load)")

-- (c) Bypass demo call: capturedPrint holds whatever the snapshot above took; with the
-- intended load order that IS the hook, so this line lands in the sink like the rest.
capturedPrint("[zul_test] bypass demo via captured local print (captured after hook install)")

-- (b) + (d) Runtime capture and format fidelity, registered like zul_test_shared.lua.
local function runPrintHookTests()
    -- Status so a human can interpret the results ("off" mode = passthrough to console).
    local hookInstalled = ZUL._printHookInstalled == true
    local mode = ZUL.sandboxOptions.printHookMode or "unified"
    print("[zul_test] === print hook scenario start ===")
    print("[zul_test] hookInstalled=" .. tostring(hookInstalled) .. ", mode=" .. tostring(mode))

    -- (b) Runtime capture: print from inside an event handler.
    print("[zul_test] runtime print inside OnInitGlobalModData handler")

    -- (d) Format fidelity: exact vanilla print arg shapes through the hook. Each raw
    -- vector is bracketed by a labeled line (an empty or "nil" line cannot carry the
    -- [zul_test] prefix itself).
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

Events.OnInitGlobalModData.Add(runPrintHookTests)
