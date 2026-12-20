-- zul_sandbox_spec.lua — zul2/zul.lua: loadSandboxOptions state machine and
-- shouldApplySandboxSettings filtering.

-- Re-captured in before_each: mod mode wipes the contract-require cache per
-- test, so a file-top capture would go stale after the first reset.
local ZUL

local function resetZUL()
    ZUL.sandboxOptions.globalLogLevel = nil
    ZUL.sandboxOptions.printHookMode = nil
    ZUL.sandboxOptions.includeMods = {}
    ZUL.sandboxOptions.excludeMods = {}
    ZUL.sandboxOptions.loaded = false
    ZUL.modLevels = {}
    ZUL._initLogged = false
end

describe("zul sandbox options", function()
    before_each(function()
        ZUL = require("zul")
        print = __print_capture
        resetZUL()
        _G.SandboxVars = {}
        table.wipe(_pz_logs)
    end)

    describe("loadSandboxOptions", function()
        it("stays unloaded without the ZUL namespace", function()
            ZUL.loadSandboxOptions()
            expect(ZUL.sandboxOptions.loaded).toBe(false)
            expect(ZUL.sandboxOptions.globalLogLevel).toBeNil()
        end)

        it("stays unloaded when GlobalLogLevel is missing", function()
            -- early-boot shape: the namespace exists but the store is empty
            SandboxVars.ZUL = {}
            ZUL.loadSandboxOptions()
            expect(ZUL.sandboxOptions.loaded).toBe(false)
        end)

        it("maps enum levels 1-6 onto ZUL.Level with INFO fallback", function()
            SandboxVars.ZUL = { GlobalLogLevel = 1 }
            ZUL.loadSandboxOptions()
            expect(ZUL.sandboxOptions.globalLogLevel).toBe(10)

            SandboxVars.ZUL = { GlobalLogLevel = 4 }
            ZUL.loadSandboxOptions(true)
            expect(ZUL.sandboxOptions.globalLogLevel).toBe(40)

            SandboxVars.ZUL = { GlobalLogLevel = 6 }
            ZUL.loadSandboxOptions(true)
            expect(ZUL.sandboxOptions.globalLogLevel).toBe(60)

            SandboxVars.ZUL = { GlobalLogLevel = 9 }
            ZUL.loadSandboxOptions(true)
            expect(ZUL.sandboxOptions.globalLogLevel).toBe(30)
        end)

        it("maps PrintHookMode 1/2/3 and falls back to unified", function()
            SandboxVars.ZUL = { GlobalLogLevel = 2, PrintHookMode = 1 }
            ZUL.loadSandboxOptions()
            expect(ZUL.sandboxOptions.printHookMode).toBe("off")

            SandboxVars.ZUL = { GlobalLogLevel = 2, PrintHookMode = 3 }
            ZUL.loadSandboxOptions(true)
            expect(ZUL.sandboxOptions.printHookMode).toBe("permod")

            SandboxVars.ZUL = { GlobalLogLevel = 2, PrintHookMode = 99 }
            ZUL.loadSandboxOptions(true)
            expect(ZUL.sandboxOptions.printHookMode).toBe("unified")

            SandboxVars.ZUL = { GlobalLogLevel = 2 }
            ZUL.loadSandboxOptions(true)
            expect(ZUL.sandboxOptions.printHookMode).toBe("unified")
        end)

        it("parses include/exclude CSVs with trim and lowercase keys", function()
            SandboxVars.ZUL = {
                GlobalLogLevel = 2,
                IncludeMods = " ModA , mod B ,,",
                ExcludeMods = "NoisyMod,  ,other ",
            }
            ZUL.loadSandboxOptions()

            expect(ZUL.sandboxOptions.includeMods["moda"]).toBe(true)
            expect(ZUL.sandboxOptions.includeMods["mod b"]).toBe(true)
            expect(ZUL.sandboxOptions.excludeMods["noisymod"]).toBe(true)
            expect(ZUL.sandboxOptions.excludeMods["other"]).toBe(true)
        end)

        it("treats empty include/exclude strings as no lists", function()
            SandboxVars.ZUL = { GlobalLogLevel = 2, IncludeMods = "", ExcludeMods = "" }
            ZUL.loadSandboxOptions()

            expect(next(ZUL.sandboxOptions.includeMods)).toBeNil()
            expect(next(ZUL.sandboxOptions.excludeMods)).toBeNil()
        end)

        it("caches the load until force reloads it", function()
            SandboxVars.ZUL = { GlobalLogLevel = 4 }
            ZUL.loadSandboxOptions()
            expect(ZUL.sandboxOptions.globalLogLevel).toBe(40)

            SandboxVars.ZUL = { GlobalLogLevel = 6 }
            ZUL.loadSandboxOptions()
            expect(ZUL.sandboxOptions.globalLogLevel).toBe(40)

            ZUL.loadSandboxOptions(true)
            expect(ZUL.sandboxOptions.globalLogLevel).toBe(60)
            expect(ZUL.sandboxOptions.loaded).toBe(true)
        end)
    end)

    describe("shouldApplySandboxSettings", function()
        it("is nil-safe and never applies to ZUL itself", function()
            expect(ZUL.shouldApplySandboxSettings(nil)).toBe(false)
            expect(ZUL.shouldApplySandboxSettings("zul")).toBe(false)
            expect(ZUL.shouldApplySandboxSettings("ZUL")).toBe(false)
        end)

        it("applies to every mod when no include list exists", function()
            expect(ZUL.shouldApplySandboxSettings("AnyMod")).toBe(true)
        end)

        it("rejects excluded mods", function()
            ZUL.sandboxOptions.excludeMods["bad"] = true
            expect(ZUL.shouldApplySandboxSettings("BAD")).toBe(false)
        end)

        it("allows only include-list members when the list exists", function()
            ZUL.sandboxOptions.includeMods["good"] = true
            expect(ZUL.shouldApplySandboxSettings("good")).toBe(true)
            expect(ZUL.shouldApplySandboxSettings("other")).toBe(false)
        end)

        it("lets exclude win over include", function()
            ZUL.sandboxOptions.includeMods["both"] = true
            ZUL.sandboxOptions.excludeMods["both"] = true
            expect(ZUL.shouldApplySandboxSettings("both")).toBe(false)
        end)
    end)

    describe("effective level resolution", function()
        it("uses the sandbox global level for allowed mods", function()
            ZUL.sandboxOptions.globalLogLevel = 50
            expect(ZUL.getEffectiveLevel("AnyMod")).toBe(50)
        end)

        it("keeps the default level for ZUL itself and excluded mods", function()
            ZUL.sandboxOptions.globalLogLevel = 50
            ZUL.sandboxOptions.excludeMods["skipme"] = true
            expect(ZUL.getEffectiveLevel("ZUL")).toBe(30)
            expect(ZUL.getEffectiveLevel("skipme")).toBe(30)
        end)

        it("prefers the per-mod override over the sandbox level", function()
            ZUL.sandboxOptions.globalLogLevel = 50
            ZUL.setLevel("mymod", "TRACE")
            expect(ZUL.getEffectiveLevel("mymod")).toBe(10)
        end)

        it("matches a level set under another case of the mod name", function()
            -- At Global TRACE the default level hides nothing: only the level of the mod can.
            ZUL.sandboxOptions.globalLogLevel = 10
            local logger = ZUL.new("NoisyMod")
            ZUL.setLevel("noisymod", "ERROR")

            logger:trace("spam")
            logger:error("kept")

            expect(#_pz_logs).toBe(1)
            expect(_pz_logs[1].category).toBe("NoisyMod")
            expect(_pz_logs[1].message:find("[ERROR] kept", 1, true)).toBeTruthy()
        end)

        it("matches a level set under another case of the mod name, the other way", function()
            ZUL.sandboxOptions.globalLogLevel = 10
            local logger = ZUL.new("noisymod")
            ZUL.setLevel("NoisyMod", "ERROR")

            logger:trace("spam")
            logger:error("kept")

            expect(#_pz_logs).toBe(1)
            -- the keys of the public table are the lower-case names
            expect(ZUL.modLevels["noisymod"]).toBe(50)
            expect(ZUL.modLevels["NoisyMod"]).toBeNil()
        end)

        it("does not lower-case a name that is not a string", function()
            ZUL.sandboxOptions.globalLogLevel = 10
            -- a missing name gets the default level, as before
            expect(ZUL.getEffectiveLevel(nil)).toBe(30)
            -- a number is a key as it is, as before
            ZUL.setLevel(7, "ERROR")
            expect(ZUL.getEffectiveLevel(7)).toBe(50)
        end)
    end)
end)
