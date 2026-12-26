# ZUL Performance Examples

This directory contains tools for benchmarking and stress-testing the ZUL logging framework to ensure it meets the performance requirements of your mod.

## Files

- **[my_benchmark.lua](./my_benchmark.lua)**: A quantitative benchmark that measures how many log lines ZUL can process per second.
- **[my_client_stress_test.lua](./my_client_stress_test.lua)**: A stress test designed to be run in-game to observe the impact of heavy logging on FPS and game stability.
- **[performance_menu.lua](./performance_menu.lua)**: The context menu that starts the benchmark and the stress test.
- **[print_benchmark.lua](./print_benchmark.lua)**: A benchmark of the print hook, started from the Lua console with `ZUL_StartPrintBenchmark()`.

## How to Test

### Running the Benchmark

The benchmark script generates 5,000 log entries and calculates the **Lines Per Second (LPS)**.

1. In the game, open the context menu of the world: ZUL Performance Tests, then Run quantitative benchmark (5,000 logs). From the Lua console: `ZUL_StartBenchmark()`.
2. Check the console/log for the final results table.
3. **Guideline**: there is none yet. The benchmark times one synchronous loop of 5,000 `DEBUG` lines with `getTimestampMs()` (`my_benchmark.lua`, `BENCH_LINES`); no reference figure was measured with it.

### Running the Stress Test

The stress test spams 200 `TRACE` logs every single game tick.

1. In a single-player or local server environment, start it in the game: open the context menu of the world, ZUL Performance Tests, then Start heavy stress test (200 TRACE/tick). From the Lua console: `ZUL_StartStress()`.
2. Monitor your FPS. The drop should be linear and predictable.
3. The test stops by itself after 500 ticks. `ZUL_StopStress()` in the Lua console stops it sooner.

## Key Observations

- **FPS Stability**: Ensure there are no significant "hitches" or freezes during heavy logging.
- **Disk I/O**: Watch for log file growth and ensure the OS handles the write pressure gracefully.
- **GC Pressure**: Frequent logging of complex objects can trigger the Java Garbage Collector. Use these tools to find a safe balance.
