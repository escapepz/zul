-- Gate 2 only: boot chain driven directly through ZUL's public API on the
-- real VM (real globals, real load order). Java-side triggerEvent dispatch
-- is a known Gate 2 gap: LuaManager.thread stays bound to the <clinit>
-- thread, so every event is queued and never runs (see TESTING.md,
-- "Gate 2 known gaps"). Real-dispatch assertions land after the testkit
-- fix lands.

local ZUL = require("zul")

describe("gate2 boot chain via direct API", function()
    before_each(function()
        _G.SandboxVars = { ZUL = { GlobalLogLevel = 2, PrintHookMode = 2 } }
        ZUL.sandboxOptions.loaded = false
    end)

    after_each(function()
        _G.SandboxVars = {}
        ZUL.sandboxOptions.printHookMode = "off"
    end)

    it("loadSandboxOptions populates settings on the real VM", function()
        ZUL.loadSandboxOptions()
        expect(ZUL.sandboxOptions.loaded).toBe(true)
        expect(ZUL.sandboxOptions.globalLogLevel).toBe(ZUL.Level.DEBUG)
        expect(ZUL.sandboxOptions.printHookMode).toBe("unified")
    end)

    it("maps PrintHookMode 1/2/3 and falls back to unified on the real VM", function()
        _G.SandboxVars = { ZUL = { GlobalLogLevel = 2, PrintHookMode = 3 } }
        ZUL.loadSandboxOptions(true)
        expect(ZUL.sandboxOptions.printHookMode).toBe("permod")

        _G.SandboxVars = { ZUL = { GlobalLogLevel = 2, PrintHookMode = 1 } }
        ZUL.loadSandboxOptions(true)
        expect(ZUL.sandboxOptions.printHookMode).toBe("off")

        _G.SandboxVars = { ZUL = { GlobalLogLevel = 2, PrintHookMode = 99 } }
        ZUL.loadSandboxOptions(true)
        expect(ZUL.sandboxOptions.printHookMode).toBe("unified")
        expect(ZUL.sandboxOptions.loaded).toBe(true)
    end)

    it("stays unloaded when SandboxVars has no ZUL namespace", function()
        _G.SandboxVars = {}
        ZUL.loadSandboxOptions(true)
        expect(ZUL.sandboxOptions.loaded).toBeFalsy()
    end)
end)
