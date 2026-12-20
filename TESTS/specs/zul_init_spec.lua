-- zul_init_spec.lua — zul2/zul_init.lua: boot event registration and the
-- initializeZUL state transitions driven through the mock Events dispatchers.

-- Re-captured in before_each: mod mode wipes the contract-require cache and
-- clears Events per test, so a file-top require would go stale after the
-- first reset and leave later tests with an empty Events table.
local ZUL

local function resetSandboxState()
    ZUL.sandboxOptions.globalLogLevel = nil
    ZUL.sandboxOptions.printHookMode = nil
    ZUL.sandboxOptions.includeMods = {}
    ZUL.sandboxOptions.excludeMods = {}
    ZUL.sandboxOptions.loaded = false
    ZUL.modLevels = {}
    ZUL._initLogged = false
end

local function findLog(fragment)
    for _, entry in ipairs(_pz_logs) do
        if entry.category == "ZUL" and entry.message:find(fragment, 1, true) then
            return entry
        end
    end
    return nil
end

describe("zul init", function()
    before_each(function()
        -- Re-capture ZUL first so zul_init's internal require("zul") sees the
        -- same fresh instance, then re-execute zul_init from the wiped cache
        -- to re-register its boot handlers exactly once for this test.
        ZUL = require("zul")
        require("zul2/zul_init")
        resetSandboxState()
        _G.SandboxVars = {}
        table.wipe(_pz_logs)
        table.wipe(__console)
    end)

    after_each(function()
        resetSandboxState()
        _G.SandboxVars = {}
        table.wipe(_pz_logs)
        table.wipe(__console)
    end)

    it("registers the settings chain on four events", function()
        expect(Events.OnGameBoot._count() == 1).toBe(true)
        expect(Events.OnInitGlobalModData._count() == 1).toBe(true)
        expect(Events.OnInitWorld._count() == 0).toBe(true)
        expect(Events.OnGameStart._count() == 1).toBe(true)
        expect(Events.OnServerStarted._count() == 1).toBe(true)
    end)

    it("reads at OnGameBoot on a server only", function()
        SandboxVars.ZUL = { GlobalLogLevel = 3, PrintHookMode = 2 }
        local early = isServer()

        Events.OnGameBoot._fire()

        expect(ZUL.sandboxOptions.loaded).toBe(early)
        expect(ZUL._initLogged).toBe(early)
        expect(findLog("initialized with sandbox settings") ~= nil).toBe(early)
    end)

    it("initializes at OnInitGlobalModData when sandbox vars exist", function()
        SandboxVars.ZUL = { GlobalLogLevel = 2, PrintHookMode = 3, IncludeMods = "Alpha, Beta" }

        Events.OnInitGlobalModData._fire()

        expect(ZUL.sandboxOptions.loaded).toBe(true)
        expect(ZUL.sandboxOptions.globalLogLevel).toBe(20)
        expect(ZUL.sandboxOptions.printHookMode).toBe("permod")
        expect(ZUL.sandboxOptions.includeMods["alpha"]).toBe(true)
        expect(ZUL.sandboxOptions.includeMods["beta"]).toBe(true)
        expect(ZUL._initLogged).toBe(true)
        expect(findLog("initialized with sandbox settings") ~= nil).toBe(true)
        expect(findLog("Global Level: 20 (DEBUG)") ~= nil).toBe(true)
        expect(findLog("Filtering enabled for 2 mods") ~= nil).toBe(true)
    end)

    it("stays unloaded and logs only the search line without sandbox vars", function()
        Events.OnInitGlobalModData._fire()

        expect(ZUL.sandboxOptions.loaded).toBe(false)
        expect(ZUL._initLogged).toBe(false)
        expect(findLog("searching for SandboxVars") ~= nil).toBe(true)
        expect(#_pz_logs).toBe(1)
    end)

    it("waits when the ZUL block has no GlobalLogLevel yet", function()
        SandboxVars.ZUL = { PrintHookMode = 2 }

        Events.OnGameBoot._fire()
        Events.OnInitGlobalModData._fire()

        expect(ZUL.sandboxOptions.loaded).toBe(false)
        expect(findLog("initialized with sandbox settings") == nil).toBe(true)
        expect(ZUL.sandboxOptions.printHookMode).toBe(nil)

        SandboxVars.ZUL.GlobalLogLevel = 3
        Events.OnGameStart._fire()

        expect(ZUL.sandboxOptions.loaded).toBe(true)
    end)

    it("initializes only once across repeated events", function()
        SandboxVars.ZUL = { GlobalLogLevel = 3 }
        Events.OnInitGlobalModData._fire()
        Events.OnGameStart._fire()

        local count = 0
        for _, entry in ipairs(_pz_logs) do
            if entry.message:find("initialized with sandbox settings", 1, true) then
                count = count + 1
            end
        end
        expect(count).toBe(1)
    end)

    it("a forced refresh with the same values logs nothing", function()
        SandboxVars.ZUL = { GlobalLogLevel = 3 }
        Events.OnInitGlobalModData._fire()
        table.wipe(_pz_logs)

        Events.OnGameStart._fire()

        expect(#_pz_logs).toBe(0)
    end)

    it("a forced refresh with one changed value logs one line that names the value", function()
        SandboxVars.ZUL = { GlobalLogLevel = 3 }
        Events.OnInitGlobalModData._fire()
        table.wipe(_pz_logs)
        SandboxVars.ZUL.GlobalLogLevel = 4

        Events.OnGameStart._fire()

        -- The whole refresh line, from its first word to its last character.
        local line =
            "ZUL sandbox settings refreshed: GlobalLogLevel=4 PrintHookMode=2 IncludeMods= ExcludeMods="
        expect(#_pz_logs).toBe(1)
        expect(_pz_logs[1].message:sub(-#line) == line).toBe(true)
    end)

    it("a change in the exclude list alone triggers the line", function()
        SandboxVars.ZUL = { GlobalLogLevel = 3 }
        Events.OnInitGlobalModData._fire()
        table.wipe(_pz_logs)
        -- In the reverse of the order of the line, so the line shows the sort.
        SandboxVars.ZUL.ExcludeMods = "zul_test, ZUL_Shared"

        Events.OnGameStart._fire()

        local line =
            "ZUL sandbox settings refreshed: GlobalLogLevel=3 PrintHookMode=2 IncludeMods= ExcludeMods=zul_shared,zul_test"
        expect(#_pz_logs).toBe(1)
        expect(_pz_logs[1].message:sub(-#line) == line).toBe(true)
    end)

    it("a refresh that only changes the case of a name logs nothing", function()
        SandboxVars.ZUL = { GlobalLogLevel = 3, ExcludeMods = "ZUL_Shared" }
        Events.OnInitGlobalModData._fire()
        table.wipe(_pz_logs)
        SandboxVars.ZUL.ExcludeMods = "zul_shared"

        Events.OnGameStart._fire()

        expect(#_pz_logs).toBe(0)
    end)

    it("a forced refresh without a snapshot of an earlier read logs the line once", function()
        -- Another mod loaded the settings through the public loader before a read of
        -- zul_init found them: ZUL holds them, and zul_init has no snapshot to compare with.
        SandboxVars.ZUL = { GlobalLogLevel = 3 }
        ZUL.loadSandboxOptions(true)
        table.wipe(_pz_logs)

        Events.OnInitGlobalModData._fire()

        -- The settings are reported once: a session is never left without the line.
        local line =
            "ZUL sandbox settings refreshed: GlobalLogLevel=3 PrintHookMode=2 IncludeMods= ExcludeMods="
        expect(#_pz_logs).toBe(1)
        expect(_pz_logs[1].message:sub(-#line) == line).toBe(true)

        -- The read above left a snapshot: the same values again write nothing.
        table.wipe(_pz_logs)

        Events.OnGameStart._fire()

        expect(#_pz_logs).toBe(0)
    end)

    it("prints pass through until the first read, also when SandboxVars holds a mode", function()
        _G.SandboxVars = { ZUL = { GlobalLogLevel = 3, PrintHookMode = 2 } }
        local early = isServer()
        print = __print_capture
        require("zul2/zul_print_hook")

        Events.OnGameBoot._fire()
        Events.OnInitWorld._fire()
        table.wipe(_pz_logs)
        table.wipe(__console)
        print("probe before the read")
        Events.OnSave._fire()

        if early then
            expect(#__console).toBe(0)
            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].category).toBe("ZUL_Prints")
        else
            expect(#__console).toBe(1)
            expect(__console[1]:find("probe before the read", 1, true)).toBeTruthy()
            expect(#_pz_logs).toBe(0)
            expect(ZUL.sandboxOptions.printHookMode).toBe(nil)
            expect(ZUL.getEffectiveLevel("AnyMod")).toBe(30)
        end

        Events.OnInitGlobalModData._fire()
        table.wipe(_pz_logs)
        table.wipe(__console)
        print("probe after the read")
        Events.OnSave._fire()
        print = __print_capture

        expect(#__console).toBe(0)
        expect(#_pz_logs).toBe(1)
        expect(_pz_logs[1].category).toBe("ZUL_Prints")
        expect(_pz_logs[1].message:find("probe after the read", 1, true)).toBeTruthy()
    end)
end)
