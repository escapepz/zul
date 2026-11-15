-- zul/TESTS/run.lua — one-file pz_lua_testkit integration shim.
-- Resolves the testkit the way the reference shim does: node_modules first
-- (installed via `pnpm add -D pz_lua_testkit`), then clone/cache/sibling
-- candidates; declares zul2's RECIPE; runs it; maps the result to exit codes.
-- The Lua 5.1 interpreter is LOCAL ONLY (never committed) — see TESTING.md,
-- section "Requirements".
--
-- Usage (from the repo root):
--   TESTS\vendor\lua5.1\lua5.1.exe TESTS\run.lua [--strict] [sp|client|server]

local ROOT = debug.getinfo(1, "S").source:sub(2):gsub("\\", "/"):match("^(.*)/TESTS/") or "."

local function find_testkit()
    local candidates = {
        ROOT .. "/node_modules/pz_lua_testkit",
        ROOT .. "/.pz_testkit/v0.1.0",
        ROOT .. "/../pz_lua_testkit",
        ROOT .. "/<testkit path>",
    }
    local env = os.getenv("PZ_TESTKIT")
    if env and env ~= "" then
        table.insert(candidates, 1, env)
    end
    for _, root in ipairs(candidates) do
        if root and root ~= "" then
            local dir = root:gsub("\\", "/"):gsub("/+$", "")
            local f = io.open(dir .. "/src/gate1/runner.lua", "r")
            if f then
                f:close()
                return dir
            end
        end
    end
    return nil
end

local kit = find_testkit()
if not kit then
    io.stderr:write(
        "pz_lua_testkit not found — pnpm add -D pz_lua_testkit, "
            .. "or set PZ_TESTKIT to its checkout\n"
    )
    os.exit(2)
end

-- zul2 is a nested mod dir, so specs are passed explicitly (the mod loader's
-- default TESTS lookup would target zul2/TESTS, which we deliberately do not
-- use — keeps the mod dir clean for workshop packaging).
local RECIPE = {
    mod = ROOT .. "/zul2",
    stub_packs = { "java" },
    stubs = { ROOT .. "/TESTS/stubs" },
    specs = { ROOT .. "/TESTS/specs" },
    reset_per_test = true,
}

-- ctx matrix (stub core reads the context once at load) + strict sweep.
local ctx, strict = nil, nil
for _, a in ipairs(arg) do
    if a == "--strict" then
        strict = true
    elseif a == "sp" or a == "client" or a == "server" then
        ctx = a
    end
end
if ctx then
    RECIPE.ctx = ctx
end
if strict then
    RECIPE.strict = true
end

-- exact-total pin: fails when a spec is lost or the wrong suite runs.
local EXPECTED_TOTAL = 53

local res = dofile(kit .. "/src/gate1/runner.lua").run(RECIPE)
if EXPECTED_TOTAL and res.total ~= EXPECTED_TOTAL then
    io.stderr:write(
        "run.lua: total=" .. res.total .. " but EXPECTED_TOTAL=" .. EXPECTED_TOTAL .. "\n"
    )
    os.exit(1)
end
io.write(("ZUL gate1: total=%d passed=%d failed=%d\n"):format(res.total, res.passed, res.failed))
os.exit((res.total == 0 and 2) or (res.ok and 0 or 1))
