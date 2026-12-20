-- Gate 2 only: boot chain on the real VM (real globals, real load order).
-- Since testkit 0.2.1 wires LuaManager.thread, triggerEvent dispatches for
-- real; before that the dispatch suite was impossible (events queued
-- forever). Framework logs are captured by overriding the global writeLog
-- (ZUL.logImpl reads it at call time); the print hook's load-captured
-- writeLog stays untouched because OnSave/OnTickEvenPaused are never fired.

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

local realWriteLog = writeLog
local captured = { n = 0 }

local function captureWriteLog(category, message)
    captured.n = captured.n + 1
    captured[captured.n] = { category = category, message = message }
end

local function capturedInit()
    for i = 1, captured.n do
        if
            captured[i].category == "ZUL"
            and captured[i].message:find("ZUL Framework initialized", 1, true)
        then
            return true
        end
    end
    return false
end

describe("gate2 boot chain via real dispatch", function()
    before_each(function()
        table.wipe(captured)
        captured.n = 0
        _G.writeLog = captureWriteLog
        _G.SandboxVars = { ZUL = { GlobalLogLevel = 2, PrintHookMode = 2 } }
        ZUL.sandboxOptions.loaded = false
        ZUL._initLogged = false
        ZUL.sandboxOptions.printHookMode = nil
        ZUL.sandboxOptions.globalLogLevel = nil
    end)

    after_each(function()
        _G.writeLog = realWriteLog
        _G.SandboxVars = {}
        ZUL.sandboxOptions.printHookMode = "off"
    end)

    it("OnGameBoot and OnInitWorld leave the settings unloaded in SP", function()
        triggerEvent("OnGameBoot")
        triggerEvent("OnInitWorld")
        expect(ZUL.sandboxOptions.loaded).toBe(false)
        expect(ZUL.sandboxOptions.printHookMode).toBe(nil)
        expect(ZUL._initLogged).toBe(false)
        expect(capturedInit()).toBeFalsy()
    end)

    it("OnInitGlobalModData dispatches initializeZUL on the real VM", function()
        triggerEvent("OnInitGlobalModData")
        expect(ZUL.sandboxOptions.loaded).toBe(true)
        expect(ZUL.sandboxOptions.globalLogLevel).toBe(ZUL.Level.DEBUG)
        expect(ZUL._initLogged).toBe(true)
        expect(capturedInit()).toBeTruthy()
    end)
end)
