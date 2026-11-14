-- zul_core_spec.lua — zul2/zul.lua: version marker, level resolution, log
-- formatting, sink routing (logImpl vs print) and child loggers.

local ZUL = require("zul")

-- NOTE: testkit mock() with no impl loops on the missing _impl key
-- (self-referential __index) — always pass a function until it is fixed.
local origLogImpl = ZUL.logImpl
local function mockImpl()
    return mock(function() end)
end

local function resetZUL()
    ZUL.sandboxOptions.globalLogLevel = nil
    ZUL.sandboxOptions.printHookMode = nil
    ZUL.sandboxOptions.includeMods = {}
    ZUL.sandboxOptions.excludeMods = {}
    ZUL.sandboxOptions.loaded = false
    ZUL.modLevels = {}
    ZUL._initLogged = false
end

-- zul.lua:185-195 picks the side token from the context predicates; the token
-- depends on PZ_CTX of this run, so derive the expectation from the stubs.
local function sideToken()
    if isServer() then
        return "[SERVER]"
    end
    if isClient() then
        return "[CLIENT]"
    end
    if not isMultiplayer() then
        return "[SINGLE_PLAYER]"
    end
    return "[UNKNOWN]"
end

describe("zul core", function()
    before_each(function()
        resetZUL()
        table.wipe(_pz_logs)
        table.wipe(__console)
    end)

    after_each(function()
        ZUL.logImpl = origLogImpl
        table.wipe(_pz_logs)
        table.wipe(__console)
    end)

    describe("version and levels", function()
        it("exposes the v2 identity marker", function()
            expect(ZUL._VERSION).toBe("2.0.0")
        end)

        it("defines the numeric level table", function()
            expect(ZUL.Level.TRACE).toBe(10)
            expect(ZUL.Level.DEBUG).toBe(20)
            expect(ZUL.Level.INFO).toBe(30)
            expect(ZUL.Level.WARN).toBe(40)
            expect(ZUL.Level.ERROR).toBe(50)
            expect(ZUL.Level.FATAL).toBe(60)
            expect(ZUL.Level.NONE).toBe(100)
        end)

        it("resolveLevel passes numbers through", function()
            expect(ZUL.resolveLevel(50)).toBe(50)
            expect(ZUL.resolveLevel(12.5)).toBe(12.5)
        end)

        it("resolveLevel resolves names case-insensitively", function()
            expect(ZUL.resolveLevel("trace")).toBe(10)
            expect(ZUL.resolveLevel("DEBUG")).toBe(20)
            expect(ZUL.resolveLevel("Fatal")).toBe(60)
        end)

        it("resolveLevel falls back to INFO for unknown input", function()
            expect(ZUL.resolveLevel("nope")).toBe(30)
            expect(ZUL.resolveLevel(nil)).toBe(30)
            expect(ZUL.resolveLevel({})).toBe(30)
        end)
    end)

    describe("log formatting and sink routing", function()
        it("routes level methods through logImpl with side, level and message", function()
            local impl = mockImpl()
            ZUL.logImpl = impl
            ZUL.info("mymod", "hello world")

            expect(impl.calls[1][1]).toBe("mymod")
            local msg = impl.calls[1][2]
            expect(msg:find(sideToken(), 1, true)).toBeTruthy()
            expect(msg:find("[INFO]", 1, true)).toBeTruthy()
            expect(msg:find("hello world", 1, true)).toBeTruthy()
        end)

        it("skips logging below the mod's effective level", function()
            local impl = mockImpl()
            ZUL.logImpl = impl
            ZUL.setLevel("mymod", "NONE")
            ZUL.info("mymod", "hidden")

            expect(#impl.calls).toBe(0)
        end)

        it("formats context and details variants", function()
            local impl = mockImpl()
            ZUL.logImpl = impl

            ZUL.warn("mymod", "with ctx", "extra")
            expect(impl.calls[1][2]:find("[WARN]", 1, true)).toBeTruthy()
            expect(impl.calls[1][2]:find("with ctx extra", 1, true)).toBeTruthy()

            ZUL.error("mymod", "category", "ctx", { x = 2 })
            expect(impl.calls[2][2]:find("[ERROR]", 1, true)).toBeTruthy()
            expect(impl.calls[2][2]:find("[category:ctx] {x=2}", 1, true)).toBeTruthy()

            ZUL.info("mymod", "ctx table", { k = "v" })
            expect(impl.calls[3][2]:find("ctx table - {k=v}", 1, true)).toBeTruthy()
        end)

        it("serializes table messages", function()
            local impl = mockImpl()
            ZUL.logImpl = impl
            ZUL.warn("mymod", { a = 1 })

            expect(impl.calls[1][2]:find("{a=1}", 1, true)).toBeTruthy()
        end)

        it("routes ZUL.log through print instead of logImpl", function()
            local impl = mockImpl()
            ZUL.logImpl = impl
            ZUL.log("mymod", "via print")

            expect(#impl.calls).toBe(0)
            local found = false
            for _, line in ipairs(__console) do
                if line:find("[INFO]", 1, true) and line:find("via print", 1, true) then
                    found = true
                end
            end
            expect(found).toBe(true)
        end)

        it("gates ZUL.log by the mod level like every other method", function()
            ZUL.setLevel("mymod", "FATAL")
            ZUL.log("mymod", "hidden")
            expect(#__console).toBe(0)
        end)
    end)

    describe("isLoggingEnabled", function()
        it("defaults to INFO and compares inclusive", function()
            expect(ZUL.isLoggingEnabled("mymod")).toBe(true)
            expect(ZUL.isLoggingEnabled("mymod", 30)).toBe(true)
            expect(ZUL.isLoggingEnabled("mymod", 29)).toBe(false)
        end)
    end)

    describe("serialize", function()
        it("passes non-tables to tostring", function()
            expect(ZUL.serialize(42)).toBe("42")
            expect(ZUL.serialize("txt")).toBe("txt")
            expect(ZUL.serialize(nil)).toBe("nil")
        end)

        it("renders flat tables and hides nested ones", function()
            expect(ZUL.serialize({ a = 1 })).toBe("{a=1}")
            expect(ZUL.serialize({ t = { 1 } })).toBe("{t={...}}")
        end)

        it("brackets non-string keys", function()
            local out = ZUL.serialize({ [3] = "x" })
            expect(out:find("[3]=x", 1, true)).toBeTruthy()
        end)
    end)

    describe("ZUL.new child logger", function()
        it("binds the mod name and delegates level methods", function()
            local impl = mockImpl()
            ZUL.logImpl = impl
            local child = ZUL.new("childmod")
            child:info("bound message")

            expect(impl.calls[1][1]).toBe("childmod")
            expect(impl.calls[1][2]:find("bound message", 1, true)).toBeTruthy()
        end)

        it("supports setLevel, getEffectiveLevel and isLoggingEnabled", function()
            local child = ZUL.new("childmod")
            child:setLevel("DEBUG")
            expect(child:getEffectiveLevel()).toBe(20)
            expect(child:isLoggingEnabled(10)).toBe(false)
            expect(child:isLoggingEnabled(30)).toBe(true)
        end)
    end)
end)
