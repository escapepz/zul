-- Gate 2 only: print hook smoke on the real VM. Flush behavior is asserted
-- in the Gate 1 suite; here we only prove the hook survives real dispatch
-- without erroring and that no real sink flush happens (OnSave and
-- OnTickEvenPaused are never fired).

local ZUL = require("zul")

describe("gate2 print hook smoke", function()
    before_each(function()
        _G.SandboxVars = { ZUL = { GlobalLogLevel = 2, PrintHookMode = 2 } }
        ZUL.loadSandboxOptions(true)
    end)

    after_each(function()
        _G.SandboxVars = {}
        ZUL.sandboxOptions.printHookMode = "off"
    end)

    after_all(function()
        print = ZUL._vanillaPrint
    end)

    it("stays installed with unified settings loaded", function()
        expect(ZUL._printHookInstalled).toBe(true)
        expect(ZUL.sandboxOptions.printHookMode).toBe("unified")
        expect(print == ZUL._vanillaPrint).toBeFalsy()
    end)

    it("hooked print accepts any argument shape without error", function()
        expect(pcall(print, "gate2 smoke line", 1, true)).toBe(true)
        expect(pcall(print)).toBe(true)
        expect(pcall(print, { nested = "table arg" })).toBe(true)
    end)

    it("identity check does not degrade to vanilla console", function()
        expect(pcall(print, "after identity probe")).toBe(true)
        expect(type(ZUL._vanillaPrint)).toBe("function")
    end)
end)
