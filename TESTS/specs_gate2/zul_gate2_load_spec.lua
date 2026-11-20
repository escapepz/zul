-- Gate 2 only: zul2 auto-executed on the real Kahlua VM via PzKahluaRunner
-- --mod (TESTS/run_gate2.cmd). Never fires OnSave/OnTickEvenPaused, so the
-- print hook's load-captured real writeLog is never flushed to real files.

local ZUL = require("zul")

describe("gate2 mod load parity", function()
    it("runs on the real Kahlua runtime", function()
        expect(PZ_GATE).toBe("gate2")
        expect(isServer()).toBeFalsy()
        expect(isClient()).toBeFalsy()
    end)

    it("records the zul2 B42 dual layout in __PZ_MOD_INFO", function()
        local info = _G.__PZ_MOD_INFO
        expect(type(info)).toBe("table")
        expect(info.ctx == "sp" or info.ctx == "client" or info.ctx == "server").toBeTruthy()
        expect(#info.deps).toBe(0)
        local base = info.base:gsub("\\", "/")
        expect(base:sub(-5)).toBe("/zul2")
        local names = {}
        for i = 1, #info.load_files do
            names[info.load_files[i]:gsub("\\", "/"):match("([^/]+)$")] = true
        end
        expect(names["zul.lua"]).toBeTruthy()
        expect(names["zul_init.lua"]).toBeTruthy()
        expect(names["zul_print_hook.lua"]).toBeTruthy()
    end)

    it("keeps one module identity across the shim and direct require", function()
        expect(require("zul")).toBe(ZUL)
        expect(require("zul2/zul")).toBe(ZUL)
        expect(ZUL._VERSION).toBe("2.0.0")
    end)

    it("auto-exec installed the print hook exactly once", function()
        expect(ZUL._printHookInstalled).toBe(true)
        expect(type(ZUL._vanillaPrint)).toBe("function")
        expect(print == ZUL._vanillaPrint).toBeFalsy()
    end)
end)
