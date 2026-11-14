-- zul_print_hook_spec.lua — zul2/zul_print_hook.lua: install identity, mode
-- dispatch, buffering/flush/rotation, per-mod attribution (Mechanism B) and
-- the boot conflict check.
--
-- Sequencing constraints (module locals, no reset API):
--   * attribution latch and the degrade notice are one-shot per process, so
--     the latch suite must run last among permod suites and the probe suite
--     consumes the notice exactly once;
--   * basenameCache/sinkNameCache persist, so each permod test uses a distinct
--     caller basename.

local ZUL = require("zul")
require("zul2/zul_print_hook")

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
        -- leftover buffers persist across suites (module state, no reset API):
        -- flush them first so the wipes below start from a clean slate
        Events.OnSave._fire()
        resetHookState()
        -- stale SandboxVars from earlier suites make every fire re-run
        -- loadSandboxOptions and overwrite the mode this suite sets
        _G.SandboxVars = {}
        table.wipe(_pz_logs)
        table.wipe(__console)
    end)

    after_each(function()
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

        it("honors the global level gate in permod mode", function()
            armAttribution()
            setSandbox("permod", 50)
            print("gated")

            Events.OnSave._fire()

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

            -- the unified sink may already carry a rotation suffix from an
            -- earlier suite (buffer state persists), so match by prefix
            local function isUnified(entry)
                return entry.category:find("ZUL_Prints", 1, true) == 1
            end

            local warnCount = 0
            local unifiedLines = {}
            for _, entry in ipairs(_pz_logs) do
                if isUnified(entry) then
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
                    isUnified(entry)
                    and entry.message:find("per-mod attribution broken mid-session", 1, true)
                then
                    warnCount = warnCount + 1
                end
            end
            expect(warnCount).toBe(1)
            local seenY, seenZ = false, false
            for _, entry in ipairs(_pz_logs) do
                if isUnified(entry) then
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
end)
