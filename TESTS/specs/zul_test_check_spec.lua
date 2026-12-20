-- zul_test_check_spec.lua — zul_test/42/media/lua/shared/zul_test/check.lua:
-- the registry, the core checks and the verdict of the zul_test suite. The
-- checker is not on the require path of the mod under test, so it is loaded by
-- its path, the way run.lua finds the testkit.

local ROOT = debug.getinfo(1, "S").source:sub(2):gsub("\\", "/"):match("^(.*)/TESTS/specs/")
local CHECK = ROOT .. "/zul_test/42/media/lua/shared/zul_test/check.lua"
local SIDE = isServer() and "server" or (isClient() and "client" or "sp")
-- The event that ends the suite on this side: OnServerStarted on a server, where
-- OnGameStart never fires; OnGameStart everywhere else.
local FINISH_EVENT = isServer() and "OnServerStarted" or "OnGameStart"

local ZUL

local function loadCheck(withSettings)
    ZUL = require("zul")
    print = __print_capture
    require("zul2/zul_print_hook")
    if withSettings ~= false then
        ZUL.loadSandboxOptions(true)
    end
    return assert(loadfile(CHECK))()
end

local function consoleLine(fragment)
    for _, line in ipairs(__console) do
        if line:find(fragment, 1, true) then
            return line
        end
    end
    return nil
end

-- The number of captured console lines that hold the fragment.
local function consoleCount(fragment)
    local count = 0
    for _, line in ipairs(__console) do
        if line:find(fragment, 1, true) then
            count = count + 1
        end
    end
    return count
end

local function threePassingScenarios(check, event)
    check.addScenario(event or "OnGameStart", function()
        check.that("S1", true, "one")
        check.that("S2", true, "two")
        check.that("S3", true, "three")
    end)
end

describe("zul_test check", function()
    before_each(function()
        _G.SandboxVars = {
            ZUL = { GlobalLogLevel = 3, PrintHookMode = 2, IncludeMods = "", ExcludeMods = "" },
        }
        table.wipe(_pz_logs)
        table.wipe(__console)
    end)

    after_each(function()
        print = __print_capture
        _G.SandboxVars = {}
        table.wipe(_pz_logs)
        table.wipe(__console)
    end)

    it("records a passing check and prints its line", function()
        local check = loadCheck()

        check.that("T00", 2 + 2 == 4, "two plus two")

        expect(consoleLine("[ZUL_TEST] PASS T00 two plus two")).toBeTruthy()
    end)

    it("ends with FAIL when a scenario check fails", function()
        local check = loadCheck()
        check.addScenario("OnGameStart", function()
            check.that("T00", false, "broken")
        end)

        Events.OnGameStart._fire()

        expect(consoleLine("[ZUL_TEST] FAIL T00 broken")).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] VERDICT FAIL")).toBeTruthy()
    end)

    it("ends with SKIP when require returns no module for zul", function()
        local realRequire = require
        require = function()
            return nil
        end
        local chunk = assert(loadfile(CHECK))
        local ok, check = pcall(chunk)
        require = realRequire

        expect(ok).toBe(true)
        expect(type(check.addScenario)).toBe("function")
        expect(consoleLine("[ZUL_TEST] VERDICT SKIP")).toBeTruthy()
    end)

    it("ends with PASS when the core checks and three scenario checks pass", function()
        local check = loadCheck()
        threePassingScenarios(check, FINISH_EVENT)

        Events[FINISH_EVENT]._fire()

        expect(consoleLine("[ZUL_TEST] SUMMARY side=" .. SIDE .. " passed=18 failed=0")).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] VERDICT PASS")).toBeTruthy()
        expect(
            consoleLine(
                "[ZUL_TEST] RAW side="
                    .. SIDE
                    .. ' GlobalLogLevel=3 PrintHookMode=2 IncludeMods="" ExcludeMods="" loaded=true hook=unified'
            )
        ).toBeTruthy()
    end)

    it("ends the suite once when both finish events fire after OnInitGlobalModData", function()
        local check = loadCheck()
        threePassingScenarios(check, FINISH_EVENT)
        -- A scenario of the bucket that runs before the end, on every side.
        check.addScenario("OnInitGlobalModData", function()
            check.that("S0", true, "zero")
        end)
        -- The finish event of this side ends the suite. The other one fires after it: it
        -- does so on no side of the engine, and must change nothing.
        local other = FINISH_EVENT == "OnGameStart" and "OnServerStarted" or "OnGameStart"

        Events.OnInitGlobalModData._fire()
        Events[FINISH_EVENT]._fire()
        Events[other]._fire()

        expect(consoleLine("[ZUL_TEST] PASS S0 zero")).toBeTruthy()
        expect(consoleCount("[ZUL_TEST] SUMMARY ")).toBe(1)
        expect(consoleCount("[ZUL_TEST] VERDICT ")).toBe(1)
        expect(consoleLine("[ZUL_TEST] VERDICT PASS")).toBeTruthy()
    end)

    it("ends with FAIL when fewer than 18 checks passed", function()
        local check = loadCheck()
        check.addScenario("OnGameStart", function()
            check.that("S1", true, "one")
            check.that("S2", true, "two")
        end)

        Events.OnGameStart._fire()

        expect(consoleLine("[ZUL_TEST] SUMMARY side=" .. SIDE .. " passed=17 failed=0")).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] VERDICT FAIL")).toBeTruthy()
    end)

    it("counts a scenario that throws as a failed check", function()
        local check = loadCheck()
        check.addScenario("OnGameStart", function()
            error("scenario exploded", 0)
        end)

        Events.OnGameStart._fire()

        expect(consoleLine("[ZUL_TEST] FAIL scenario OnGameStart#1 scenario exploded")).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] VERDICT FAIL")).toBeTruthy()
    end)

    it("counts a core check that throws as a failed check and still prints the verdict", function()
        local check = loadCheck()
        ZUL.serialize = function()
            error("core exploded", 0)
        end

        Events.OnGameStart._fire()

        expect(consoleLine("[ZUL_TEST] FAIL C06 core exploded")).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] SUMMARY side=" .. SIDE .. " passed=14 failed=1")).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] VERDICT FAIL")).toBeTruthy()
    end)

    it("catches a broken framework: the framework exemption", function()
        local check = loadCheck()
        ZUL.shouldApplySandboxSettings = function()
            return true
        end
        threePassingScenarios(check)

        Events.OnGameStart._fire()

        expect(consoleLine("[ZUL_TEST] FAIL C08")).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] VERDICT FAIL")).toBeTruthy()
    end)

    it("ends with FAIL when the sandbox was never loaded", function()
        _G.SandboxVars = {}
        local check = loadCheck(false)
        threePassingScenarios(check, FINISH_EVENT)

        Events[FINISH_EVENT]._fire()

        expect(
            consoleLine(
                "[ZUL_TEST] RAW side="
                    .. SIDE
                    .. ' GlobalLogLevel=nil PrintHookMode=nil IncludeMods="" ExcludeMods="" loaded=false hook=off'
            )
        ).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] VERDICT FAIL")).toBeTruthy()
    end)

    it("expectedLevel models the lists, with spaces and mixed case", function()
        local check = loadCheck()
        _G.SandboxVars.ZUL.GlobalLogLevel = 1
        _G.SandboxVars.ZUL.IncludeMods = " OtherMod , ZUL_Shared "
        _G.SandboxVars.ZUL.ExcludeMods = "zul_shared"

        expect(check.expectedLevel("ZUL_Shared")).toBe(30)
        expect(check.expectedLevel("zul_shared")).toBe(30)
        expect(check.expectedLevel("OtherMod")).toBe(10)
        expect(check.expectedLevel("NeverListed")).toBe(30)

        -- a level of its own is found under the lower-case key, whatever the case asked in
        ZUL.setLevel("NoisyMod", "ERROR")
        expect(check.expectedLevel("noisymod")).toBe(50)
        expect(check.expectedLevel("NOISYMOD")).toBe(50)
    end)

    it("C09 holds when a list names the framework and its logger has a level of its own", function()
        _G.SandboxVars.ZUL.ExcludeMods = "zul"
        local check = loadCheck()
        -- The framework's own logger has a level in a session (initializeZUL sets TRACE):
        -- it wins over the sandbox, the rule C07 pins.
        ZUL.setLevel("ZUL", "TRACE")

        Events[FINISH_EVENT]._fire()

        expect(consoleLine("[ZUL_TEST] PASS C09")).toBeTruthy()
        expect(consoleLine("[ZUL_TEST] FAIL C09")).toBeNil()
    end)
end)
