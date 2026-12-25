-- zul_print_hook_spec.lua — zul2/zul_print_hook.lua: install identity, mode
-- dispatch, the global level gate, the identity mismatch, buffering/flush/rotation,
-- a failing writeLog, per-mod attribution (Mechanism B) and the boot conflict check.
--
-- Mod mode (reset_per_test): the runner wipes the contract-require cache and
-- clears all Events listeners before EVERY test, so module state is fresh per
-- test — buffers, the attribution latch, the degrade notice and the
-- basename/sink caches never carry over. Nothing re-executes automatically:
-- before_each restores the pristine console-capture print BEFORE re-requiring
-- the hook (it captures print at require time), so each test's fresh module
-- wraps print exactly once (chain depth 1) around the capture.

-- Re-captured in before_each: mod mode wipes the contract-require cache per
-- test, so a file-top capture would go stale after the first reset.
local ZUL

-- The hook reads the clock through an upvalue it captures at load, like print
-- (zul_print_hook.lua:16): every test hands it a frozen clock, and a test that
-- needs a time moves clockNow. The clock of the kit comes back after the test.
local clockNow = 0
local kitClock = getTimestampMs

local function frozenClock()
    return clockNow
end

local function setSandbox(mode, globalLevel)
    ZUL.sandboxOptions.printHookMode = mode
    ZUL.sandboxOptions.globalLogLevel = globalLevel
end

local function resetHookState()
    ZUL.sandboxOptions.globalLogLevel = nil
    ZUL.sandboxOptions.printHookMode = nil
    ZUL.sandboxOptions.includeMods = {}
    ZUL.sandboxOptions.excludeMods = {}
    ZUL.sandboxOptions.loaded = false
    ZUL.modLevels = {}
    __zul_frames.stack = {}
    __zul_frames.top = 0
    __zul_frames.fail_get = false
    __zul_files.activated = {}
    __zul_files.readers = { ["zul2|media/lua/shared/zul2/zul.lua"] = { zulFakeReader = true } }
    _G.__zul_writeLog_fail = false
end

-- Arms the Phase 0 probe the way the real hook needs it: a hook-owned stack
-- with the caller 6 examined frames deep (verification run 5) and the map leg
-- holding both the zul2 self-reader and the caller's mod file.
local function armAttribution()
    __zul_frames.top = 7
    __zul_frames.stack = {
        [0] = { filename = "media/lua/shared/never_reached.lua" },
        [1] = {
            filename = "C:/Program Files (x86)/Steam/steamapps/common/ProjectZomboid/media/lua/client/mymod/init.lua",
        },
        [2] = { filename = "media/lua/shared/zul2/zul_print_hook.lua" },
        [3] = { filename = "media/lua/shared/zul2/zul_print_hook.lua" },
        [4] = { filename = "media/lua/shared/zul2/zul_print_hook.lua" },
        [5] = { filename = "media/lua/shared/zul2/zul_print_hook.lua" },
        [6] = { filename = "media/lua/shared/zul2/zul_print_hook.lua" },
    }
    __zul_files.activated = { "mymod" }
    __zul_files.readers["mymod|media/lua/client/init.lua"] = { zulFakeReader = true }
    Events.OnGameBoot._fire()
    table.wipe(_pz_logs)
    table.wipe(__console)
end

local function countConsole(fragment)
    local found = 0
    for _, line in ipairs(__console) do
        if line:find(fragment, 1, true) then
            found = found + 1
        end
    end
    return found
end

describe("zul print hook", function()
    before_each(function()
        -- Fresh module per test: re-capture ZUL first (fresh instance shared
        -- with the hook's internal require("zul") via the cache), restore the
        -- pristine console-capture print BEFORE the hook re-require, reset
        -- state, then re-require the hook LAST so it wraps the pristine
        -- capture exactly once (chain depth 1 per test).
        ZUL = require("zul")
        print = __print_capture
        clockNow = 0
        getTimestampMs = frozenClock
        resetHookState()
        -- stale SandboxVars from earlier suites make every fire re-run
        -- loadSandboxOptions and overwrite the mode this suite sets
        _G.SandboxVars = {}
        table.wipe(_pz_logs)
        table.wipe(__console)
        require("zul2/zul_print_hook")
    end)

    after_each(function()
        getTimestampMs = kitClock
        Events.OnSave._fire()
        resetHookState()
        table.wipe(_pz_logs)
        table.wipe(__console)
    end)

    describe("install and identity", function()
        it("flags the shared module and captures vanilla print once", function()
            expect(ZUL._printHookInstalled).toBe(true)
            expect(type(ZUL._vanillaPrint)).toBe("function")
        end)

        it("passes prints through unbuffered in default mode (off)", function()
            print("passthrough line")

            expect(#__console).toBe(1)
            expect(__console[1]:find("passthrough line", 1, true)).toBeTruthy()
            Events.OnSave._fire()
            expect(#_pz_logs).toBe(0)
        end)
    end)

    describe("unified buffering and flush", function()
        it("buffers prints and flushes to the unified sink on OnSave", function()
            setSandbox("unified")
            print("alpha")
            print("beta")
            expect(#__console).toBe(0)

            Events.OnSave._fire()

            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].category).toBe("ZUL_Prints")
            expect(_pz_logs[1].message:find("alpha\nbeta", 1, true)).toBeTruthy()
        end)

        it("auto-flushes at 100 buffered lines and keeps the overflow", function()
            setSandbox("unified")
            for i = 1, 101 do
                print("L" .. i)
            end

            expect(#_pz_logs).toBe(1)
            local _, newlines = _pz_logs[1].message:gsub("\n", "")
            expect(newlines).toBe(99)
            expect(_pz_logs[1].message:find("L1\nL2", 1, true)).toBeTruthy()
            expect(_pz_logs[1].message:find("L100", 1, true)).toBeTruthy()

            Events.OnSave._fire()
            expect(#_pz_logs).toBe(2)
            expect(_pz_logs[2].message:find("L101", 1, true)).toBeTruthy()
        end)

        it("writes a buffer at most once per flush interval", function()
            setSandbox("unified")
            clockNow = 100000
            print("first")
            Events.OnTickEvenPaused._fire()
            expect(#_pz_logs).toBe(1)

            -- 1999 ms after the write: still inside the interval of two seconds
            print("second")
            clockNow = clockNow + 1999
            Events.OnTickEvenPaused._fire()
            expect(#_pz_logs).toBe(1)

            -- 2000 ms: the interval is over
            clockNow = clockNow + 1
            Events.OnTickEvenPaused._fire()
            expect(#_pz_logs).toBe(2)
            expect(_pz_logs[2].message).toBe("second")
        end)
    end)

    describe("global level gate", function()
        it("swallows prints below the global sandbox level", function()
            setSandbox("unified", 50)
            print("dropped")

            Events.OnSave._fire()

            expect(#_pz_logs).toBe(0)
            expect(#__console).toBe(0)
        end)

        it("keeps prints at the global sandbox level", function()
            setSandbox("unified", 30)
            print("kept")

            Events.OnSave._fire()

            expect(#_pz_logs).toBe(1)
        end)

        it("does not format a print the gate drops", function()
            local calls = 0
            local function counted()
                calls = calls + 1
                return "probed"
            end
            local probe = setmetatable({}, { __tostring = counted })

            -- an open gate still formats the line: the probe is live
            setSandbox("unified", 30)
            print(probe)
            expect(calls).toBe(1)

            setSandbox("unified", 40)
            print(probe)

            expect(calls).toBe(1)

            Events.OnSave._fire()

            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].message).toBe("probed")
        end)

        it("does not format a print the gate drops in unified mode, attribution usable", function()
            local calls = 0
            local function counted()
                calls = calls + 1
                return "probed"
            end
            local probe = setmetatable({}, { __tostring = counted })
            armAttribution()
            setSandbox("unified", 40)

            print(probe)

            expect(calls).toBe(0)
            expect(#__console).toBe(0)
        end)

        it("captures an unmanaged mod in Unified mode, the attribution usable", function()
            armAttribution()
            ZUL.sandboxOptions.includeMods = { ["othermod"] = true }
            setSandbox("unified", 30)

            print("still captured")
            Events.OnSave._fire()

            expect(#__console).toBe(0)
            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].category).toBe("ZUL_Prints")
            expect(_pz_logs[1].message).toBe("still captured")
        end)

        it("does not format a print the gate drops when Per Mod cannot attribute", function()
            local calls = 0
            local function counted()
                calls = calls + 1
                return "probed"
            end
            local probe = setmetatable({}, { __tostring = counted })
            setSandbox("permod", 40)

            -- before the probe ran
            print(probe)
            expect(calls).toBe(0)

            -- the probe failed on the map leg: the callframe leg holds
            armAttribution()
            __zul_files.readers = {}
            Events.OnGameBoot._fire()
            print(probe)
            expect(calls).toBe(0)

            -- the probe failed on the callframe leg: the map leg holds
            __zul_files.readers["zul2|media/lua/shared/zul2/zul.lua"] = { zulFakeReader = true }
            __zul_frames.stack = {}
            __zul_frames.top = 0
            Events.OnGameBoot._fire()
            print(probe)
            expect(calls).toBe(0)

            -- the attribution broke in the session: Per Mod is the unified path from then on.
            -- The walk runs before the gate whenever Per Mod can attribute: the latch is taken
            -- with the gate open or closed.
            armAttribution()
            ZUL.sandboxOptions.globalLogLevel = nil
            __zul_frames.top = 1
            __zul_frames.stack = { [0] = { filename = "media/lua/client/mymod/init.lua" } }
            print("no hook frame under this print")
            setSandbox("permod", 40)
            print(probe)
            expect(calls).toBe(0)
        end)
    end)

    describe("permod attribution", function()
        it("attributes the caller basename to its owning mod sink", function()
            armAttribution()
            setSandbox("permod")
            print("attributed")

            Events.OnSave._fire()

            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].category).toBe("mymod_prints")
            expect(_pz_logs[1].message:find("attributed", 1, true)).toBeTruthy()
        end)

        it("normalizes mod IDs into safe sink names", function()
            armAttribution()
            setSandbox("permod")
            -- fresh basename: basenameCache["init.lua"] is already resolved
            __zul_frames.stack[1] = { filename = "media/lua/client/otherdir/thing.lua" }
            __zul_files.activated = { "my Mod!2" }
            __zul_files.readers["my Mod!2|media/lua/client/thing.lua"] = { zulFakeReader = true }

            print("named")
            Events.OnSave._fire()

            expect(_pz_logs[1].category).toBe("my_Mod_2_prints")
        end)

        it("routes include/exclude filtered mods to the console", function()
            armAttribution()
            setSandbox("permod")
            ZUL.sandboxOptions.includeMods = { ["othermod"] = true }

            print("filtered out")
            Events.OnSave._fire()

            expect(countConsole("filtered out")).toBe(1)
            expect(#_pz_logs).toBe(0)
        end)

        it("sends the prints of a file name two mods share to the unified sink", function()
            armAttribution()
            setSandbox("permod")
            __zul_files.activated = { "mymod", "othermod" }
            __zul_files.readers["othermod|media/lua/client/init.lua"] = { zulFakeReader = true }

            print("shared name")
            Events.OnSave._fire()

            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].category).toBe("ZUL_Prints")
            expect(_pz_logs[1].message:find("shared name", 1, true)).toBeTruthy()
        end)

        it("honors the global level gate in permod mode", function()
            armAttribution()
            setSandbox("permod", 50)
            print("gated")

            Events.OnSave._fire()

            expect(#_pz_logs).toBe(0)
        end)

        it("keeps the console for a mod ZUL does not manage under a closed gate", function()
            armAttribution()
            setSandbox("permod", 50)
            ZUL.sandboxOptions.includeMods = { ["othermod"] = true }

            print("still on the console")

            expect(countConsole("still on the console")).toBe(1)
            expect(#_pz_logs).toBe(0)
        end)
    end)

    describe("environment probe", function()
        it("warns once when per-mod attribution is unavailable", function()
            setSandbox("permod")
            __zul_files.readers = {}
            Events.OnGameBoot._fire()

            expect(countConsole("per-mod attribution unavailable")).toBe(1)
        end)

        it("degrades permod prints to the unified sink after a failed probe", function()
            setSandbox("permod")
            __zul_files.readers = {}
            Events.OnGameBoot._fire()
            table.wipe(_pz_logs)
            table.wipe(__console)

            print("degraded")
            Events.OnSave._fire()

            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].category).toBe("ZUL_Prints")
            expect(_pz_logs[1].message:find("degraded", 1, true)).toBeTruthy()
        end)
    end)

    describe("flush failure degradation", function()
        it("routes the chunk to the console when writeLog fails", function()
            setSandbox("unified")
            print("boom")
            _G.__zul_writeLog_fail = true

            Events.OnSave._fire()

            expect(countConsole("boom")).toBe(1)
            expect(#_pz_logs).toBe(0)
        end)
    end)

    describe("size-aware rotation", function()
        it("emits the boundary marker and advances the sink past 8MB", function()
            setSandbox("unified")
            print(string.rep("R", 8000000))

            Events.OnSave._fire()

            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].category).toBe("ZUL_Prints")
            expect(_pz_logs[1].message:find("--- rotated: size limit ---", 1, true)).toBeTruthy()

            print("after")
            Events.OnSave._fire()

            expect(#_pz_logs).toBe(2)
            expect(_pz_logs[2].category).toBe("ZUL_Prints_2")
            expect(_pz_logs[2].message).toBe("after")
        end)
    end)

    describe("attribution broken latch", function()
        it("latches on a hook-less stack, warns once and routes unified", function()
            armAttribution()
            setSandbox("permod")
            -- stack without any hook frame: the walk finds a non-hook basename
            -- before seeing the hook -> sawHook false -> latch
            __zul_frames.top = 1
            __zul_frames.stack = { [0] = { filename = "media/lua/client/mymod/init.lua" } }

            print("x")
            Events.OnSave._fire()

            -- buffers are per-test fresh, so the unified sink is always the
            -- exact base category (rotation only happens within one test)
            local warnCount = 0
            local unifiedLines = {}
            for _, entry in ipairs(_pz_logs) do
                if entry.category == "ZUL_Prints" then
                    table.insert(unifiedLines, entry.message)
                    if entry.message:find("per-mod attribution broken mid-session", 1, true) then
                        warnCount = warnCount + 1
                    end
                end
            end
            expect(warnCount).toBe(1)
            expect(#unifiedLines).toBe(1)
            expect(unifiedLines[1]:find("\nx", 1, true)).toBeTruthy()

            -- post-latch: prints keep flowing unified with no duplicate warning
            print("y")
            Events.OnSave._fire()
            __zul_frames.fail_get = true
            print("z")
            Events.OnSave._fire()

            warnCount = 0
            for _, entry in ipairs(_pz_logs) do
                if
                    entry.category == "ZUL_Prints"
                    and entry.message:find("per-mod attribution broken mid-session", 1, true)
                then
                    warnCount = warnCount + 1
                end
            end
            expect(warnCount).toBe(1)
            local seenY, seenZ = false, false
            for _, entry in ipairs(_pz_logs) do
                if entry.category == "ZUL_Prints" then
                    if entry.message == "y" then
                        seenY = true
                    end
                    if entry.message == "z" then
                        seenZ = true
                    end
                end
            end
            expect(seenY).toBe(true)
            expect(seenZ).toBe(true)
        end)
    end)

    describe("boot conflict check", function()
        it("warns once when another mod wraps print after ZUL", function()
            Events.OnGameBoot._fire()
            expect(countConsole("print() was wrapped by another mod")).toBe(0)

            local hooked = print
            print = function() end
            Events.OnGameBoot._fire()
            expect(countConsole("print() was wrapped by another mod")).toBe(1)

            print = hooked
            Events.OnGameBoot._fire()
            expect(countConsole("print() was wrapped by another mod")).toBe(1)
        end)
    end)

    describe("identity mismatch", function()
        it("routes every print to the console with one warning", function()
            setSandbox("unified")
            ZUL._VERSION = "1.2.2"
            print("stray", 7)
            print("again")

            expect(countConsole("identity mismatch")).toBe(1)
            expect(#__console).toBe(3)
            expect(__console[2]).toBe("stray\t7")
            expect(__console[3]).toBe("again")

            Events.OnSave._fire()
            expect(#_pz_logs).toBe(0)
            ZUL._VERSION = "2.0.0"
        end)
    end)
end)
