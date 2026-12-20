-- Gate 2 only: print hook smoke on the real VM. Flush behavior is asserted
-- in the Gate 1 suite; here we prove that the hook survives real dispatch
-- without erroring, the identity mismatch as far as a spec can see it, and
-- that no real sink flush happens (OnSave and OnTickEvenPaused are never
-- fired).

local ZUL = require("zul")

describe("gate2 print hook smoke", function()
    before_each(function()
        _G.SandboxVars = { ZUL = { GlobalLogLevel = 2, PrintHookMode = 2 } }
        ZUL.loadSandboxOptions(true)
    end)

    after_each(function()
        ZUL._VERSION = "2.0.0"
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

    it("identity mismatch hands every print to the engine's console, gate or no gate", function()
        -- The hook has held the engine's print since it loaded, so a spec cannot read the
        -- console here, nor count the warning (Gate 1 does both). What a spec sees on the
        -- real VM, with the gate closed: a healthy hook ends the print before the argument
        -- is formatted; under the mismatch the argument reaches the engine's print, which
        -- runs the Lua tostring of it.
        local calls = 0
        local function counted()
            calls = calls + 1
            return "probed"
        end
        local probe = setmetatable({}, { __tostring = counted })
        _G.SandboxVars.ZUL.GlobalLogLevel = 4
        ZUL.loadSandboxOptions(true)

        print(probe)
        expect(calls).toBe(0)

        ZUL._VERSION = "1.2.2"
        local ok = pcall(print, probe)
        print(probe)
        ZUL._VERSION = "2.0.0"

        expect(ok).toBe(true)
        expect(calls).toBe(2)
        expect(type(ZUL._vanillaPrint)).toBe("function")
    end)
end)
