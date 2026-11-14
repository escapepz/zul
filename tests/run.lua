-- zul/tests/run.lua — gate1 consumer entry for the pz_lua_testkit runner API.
-- The interpreter is LOCAL ONLY (never committed): copy a Lua 5.1.5 Win64 dist
-- into tests/vendor/lua5.1/ once — see TESTING.md, section "Requirements".
--
-- Usage (from the repo root):
--   tests\vendor\lua5.1\lua5.1.exe tests\run.lua [--strict] [sp|client|server]
--
-- Config keys left unset here fall through the runner's own resolution chain
-- (explicit config -> env -> default), so PZ_CTX / PZ_STRICT still work for
-- ad-hoc runs; this file only fixes what is zul-owned.

local HERE = debug.getinfo(1, "S").source:sub(2):match("^(.*)[/\\]") or "."

local testkit = os.getenv("PZ_TESTKIT") or HERE .. "/<testkit path>"
local runner = nil
do
    local f = io.open(testkit .. "/src/gate1/runner.lua", "r")
    if not f then
        io.stderr:write(
            "pz_lua_testkit not found at "
                .. testkit
                .. "\nset PZ_TESTKIT to the testkit checkout (pinned branch:"
                .. " overnight/phase3, point it at .worktrees/overnight-phase3)\n"
        )
        os.exit(2)
    end
    f:close()
    runner = dofile(testkit .. "/src/gate1/runner.lua")
end

local cfg = {
    mod = HERE .. "/../zul2",
    stub_packs = { "java" },
    stubs = { HERE .. "/stubs" },
    specs = { HERE .. "/specs" },
}
for _, a in ipairs(arg) do
    if a == "--strict" then
        cfg.strict = true
    elseif a == "sp" or a == "client" or a == "server" then
        cfg.ctx = a
    end
end

local result = runner.run(cfg)
-- io.write, not print: in mod mode the last suite leaves print wrapped by the
-- zul2 hook, which would swallow the summary. io.write bypasses global print.
io.write(
    string.format(
        "ZUL gate1: total=%d passed=%d failed=%d\n",
        result.total,
        result.passed,
        result.failed
    )
)
os.exit(result.ok and 0 or 1)
