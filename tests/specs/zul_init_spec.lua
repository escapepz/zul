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

    it("registers the boot chain on the five entry events", function()
        expect(Events.OnGameBoot._count() == 1).toBe(true)
        expect(Events.OnInitGlobalModData._count() == 1).toBe(true)
        expect(Events.OnInitWorld._count() == 1).toBe(true)
        expect(Events.OnGameStart._count() == 1).toBe(true)
    end)

    it("initializes on OnGameBoot when sandbox vars exist", function()
        SandboxVars.ZUL = { GlobalLogLevel = 2, PrintHookMode = 3, IncludeMods = "Alpha, Beta" }

        Events.OnGameBoot._fire()

        expect(ZUL.sandboxOptions.loaded).toBe(true)
        expect(ZUL.sandboxOptions.globalLogLevel).toBe(20)
        expect(ZUL.sandboxOptions.printHookMode).toBe("permod")
        expect(ZUL.sandboxOptions.includeMods["alpha"]).toBe(true)
        expect(ZUL.sandboxOptions.includeMods["beta"]).toBe(true)
        expect(ZUL._initLogged).toBe(true)
        expect(findLog("initialized with sandbox settings") ~= nil).toBe(true)
        expect(findLog("Global Level: 20") ~= nil).toBe(true)
        expect(findLog("Filtering enabled for 2 mods") ~= nil).toBe(true)
    end)

    it("stays unloaded and silent-initialized without sandbox vars", function()
        Events.OnGameBoot._fire()

        expect(ZUL.sandboxOptions.loaded).toBe(false)
        expect(ZUL._initLogged).toBe(false)
        expect(findLog("searching for SandboxVars") ~= nil).toBe(true)
    end)

    it("initializes only once across repeated boots", function()
        SandboxVars.ZUL = { GlobalLogLevel = 3 }
        Events.OnGameBoot._fire()
        Events.OnGameBoot._fire()

        local count = 0
        for _, entry in ipairs(_pz_logs) do
            if entry.message:find("initialized with sandbox settings", 1, true) then
                count = count + 1
            end
        end
        expect(count).toBe(1)
    end)

    it("refreshes with force on server-sync style events", function()
        SandboxVars.ZUL = { GlobalLogLevel = 3 }
        Events.OnGameBoot._fire()
        table.wipe(_pz_logs)

        Events.OnInitGlobalModData._fire()

        expect(findLog("refreshed (Server Sync)") ~= nil).toBe(true)
    end)
end)
