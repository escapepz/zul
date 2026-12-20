-- media/lua/client/performance/my_benchmark.lua
-- Goal: Measure how much log data ZUL produces per second and identify safe upper bounds.

local hasZUL, ZUL = pcall(require, "zul")
---@diagnostic disable-next-line: impossible-if, unnecessary-if
if not hasZUL or type(ZUL) ~= "table" or not ZUL.new or not ZUL.Level then
    print("ZUL not found or invalid! Skipping benchmark.")
    return
end

local format = string.format
local getTimestampMs = getTimestampMs

-- The lines of one benchmark. They are logged in one loop, and the loop is timed as a whole:
-- the number is what ZUL takes for a line. Logged a hundred at a time on each game tick, as
-- before, the benchmark measured the frame rate, since its lines a second were at most 100
-- times that, whatever ZUL cost. The time comes from getTimestampMs(): os.time() moves in
-- steps of one second.
local BENCH_LINES = 5000

local function runBenchmark()
    local logger = ZUL.new("ZUL_Bench")
    logger:setLevel(ZUL.Level.DEBUG)
    -- cache newrandom
    local myRandom = newrandom()

    print("ZUL Benchmark: Started (" .. BENCH_LINES .. " lines in one loop)")
    local started = getTimestampMs()
    for i = 1, BENCH_LINES do
        logger:debug("Bench", {
            index = i,
            value = myRandom:random(),
        })
    end
    local elapsedMs = getTimestampMs() - started

    -- The clock moves in steps of one millisecond. A rate made from a loop that took none
    -- would be made up, so there is none then.
    local linesPerSecond = elapsedMs > 0 and BENCH_LINES * 1000 / elapsedMs or nil

    logger:info("BenchmarkResult", {
        lines = BENCH_LINES,
        ms = elapsedMs,
        linesPerSecond = linesPerSecond,
    })

    -- Note: print() is used intentionally here to provide immediate feedback in the console.
    -- This is part of the benchmark tool reporting and not standard mod logic.
    print("------------------------------------------")
    print("ZUL Benchmark Results:")
    print(format("Total Lines: %d", BENCH_LINES))
    print(format("Elapsed Time: %.0f ms", elapsedMs))
    if linesPerSecond then
        print(format("Lines Per Second: %.2f", linesPerSecond))
    else
        print("Lines Per Second: none, the loop took less than 1 ms")
    end
    print("------------------------------------------")
end

ZUL_StartBenchmark = function()
    runBenchmark()
end
