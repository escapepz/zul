# ZUL - Zomboid Unified Logging

[![Version](https://img.shields.io/badge/version-2.0.0-blue.svg)](https://github.com/escapepz/zul)
[![Project Zomboid](https://img.shields.io/badge/Project%20Zomboid-42-orange.svg)](https://projectzomboid.com/)
[![zread](https://img.shields.io/badge/Ask_Zread-_.svg?style=flat&color=00b0aa&labelColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB3aWR0aD0iMTYiIGhlaWdodD0iMTYiIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPHBhdGggZD0iTTQuOTYxNTYgMS42MDAxSDIuMjQxNTZDMS44ODgxIDEuNjAwMSAxLjYwMTU2IDEuODg2NjQgMS42MDE1NiAyLjI0MDFWNC45NjAxQzEuNjAxNTYgNS4zMTM1NiAxLjg4ODEgNS42MDAxIDIuMjQxNTYgNS42MDAxSDQuOTYxNTZDNS4zMTUwMiA1LjYwMDEgNS42MDE1NiA1LjMxMzU2IDUuNjAxNTYgNC45NjAxVjIuMjQwMUM1LjYwMTU2IDEuODg2NjQgNS4zMTUwMiAxLjYwMDEgNC45NjE1NiAxLjYwMDFaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik00Ljk2MTU2IDEwLjM5OTlIMi4yNDE1NkMxLjg4ODEgMTAuMzk5OSAxLjYwMTU2IDEwLjY4NjQgMS42MDE1NiAxMS4wMzk5VjEzLjc1OTlDMS42MDE1NiAxNC4xMTM0IDEuODg4MSAxNC4zOTk5IDIuMjQxNTYgMTQuMzk5OUg0Ljk2MTU2QzUuMzE1MDIgMTQuMzk5OSA1LjYwMTU2IDE0LjExMzQgNS42MDE1NiAxMy43NTk5VjExLjAzOTlDNS42MDE1NiAxMC42ODY0IDUuMzE1MDIgMTAuMzk5OSA0Ljk2MTU2IDEwLjM5OTlaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik0xMy43NTg0IDEuNjAwMUgxMS4wMzg0QzEwLjY4NSAxLjYwMDEgMTAuMzk4NCAxLjg4NjY0IDEwLjM5ODQgMi4yNDAxVjQuOTYwMUMxMC4zOTg0IDUuMzEzNTYgMTAuNjg1IDUuNjAwMSAxMS4wMzg0IDUuNjAwMUgxMy43NTg0QzE0LjExMTkgNS42MDAxIDE0LjM5ODQgNS4zMTM1NiAxNC4zOTg0IDQuOTYwMVYyLjI0MDFDMTQuMzk4NCAxLjg4NjY0IDE0LjExMTkgMS42MDAxIDEzLjc1ODQgMS42MDAxWiIgZmlsbD0iI2ZmZiIvPgo8cGF0aCBkPSJNNCAxMkwxMiA0TDQgMTJaIiBmaWxsPSIjZmZmIi8%2BCjxwYXRoIGQ9Ik00IDEyTDEyIDQiIHN0cm9rZT0iI2ZmZiIgc3Ryb2tlLXdpZHRoPSIxLjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgo8L3N2Zz4K&logoColor=ffffff)](https://zread.ai/escapepz/zul)
[![DeepWiki](https://img.shields.io/badge/DeepWiki-_.svg?style=flat&color=6a0dad&labelColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB3aWR0aD0iMTYiIGhlaWdodD0iMTYiIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiBzdHJva2U9IndoaXRlIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI%2BPHBhdGggZD0iTTEyIDJMMiA3bDEwIDUgMTAtNS0xMC01eiIvPjxwYXRoIGQ9Ik0yIDE3bDEwIDUgMTAtNXBNMiAxMmwxMCA1IDEwLTUiLz48L3N2Zz4%3D&logoColor=ffffff)](https://deepwiki.com/escapepz/zul)

A unified logging framework for Project Zomboid mods with multi-level logging support, child loggers, and configurable sandbox options.

## ZUL 2 (`zul2`) — what changed

**ZUL 2 ships in the same Workshop item as v1, as a second mod id: `zul2`** (repo folder `zul2/`, version 2.0.0; v1 stays available unchanged as `zul`). Its `mod.info` declares `incompatible=zul`, so the mod selector cannot enable both at once — enable zul2, disable v1. **No save migration is needed**: v2 ships a `require("zul")` compatibility shim (`shared/zul.lua` forwarding to the zul2 module), so existing ZUL-dependent mods keep working unchanged.

What v2 changes over the v1 print hook:

- **Print-hook modes unchanged**: v2 keeps the same 3 modes via the `ZUL.PrintHookMode` sandbox option — Disabled / Unified (Default) / Per Mod (per-mode details in the Print Hook section below).
- **Boot passthrough**: prints that happen before sandbox settings load (mod load-time, main menu, and the start of the world on a client and in single-player) now go to the console instead of being captured into the unified file.
- **File rotation**: print sinks rotate size-aware at ~8 MB, capped at 10 files per sink (`<base>` → `<base>_2` ... `<base>_10`; past the cap the last file is kept and the engine recreate applies to it).
- **Identity/conflict WARN**: if `require("zul")` resolves to a non-v2 module (e.g. a v1+v2 dual-install forced via server ini, bypassing `incompatible=`) or another mod wraps `print()` after ZUL, a one-shot WARN is logged instead of failing silently.

Limitations that remain:

- Structured log files (`<ts>_ZUL.txt`, `<ts>_<modID>.txt`) are still subject to the engine's 10 MB recreate — only the print sinks rotate.
- Quitting from the main menu (or an MP client quitting without saving) can still lose the last buffered lines (≤100 per sink).
- A dual-install forced via server ini bypasses `incompatible=` (Java does not enforce it) — the identity WARN is the last layer of protection.
- A print wrapper installed **before** ZUL loads cannot be detected (the conflict WARN only fires for wrappers installed after ZUL); the chain is preserved — ZUL's saved vanilla `print` reference is that wrapper.
- Per-mod print file names are normalized ASCII-safe (characters unsafe on Windows/Unix file systems become `_`, length capped). Checked against the game source, version 42.23.0: the game keeps a mod id as written in `mod.info`, finds the mod by it, and opens the log file from the name ZUL hands it, so such an id breaks neither the attribution nor the file. Not yet exercised in-game with real weird-character mod ids.

Benchmark numbers for zul2 are pending (in-game `ZUL_StartPrintBenchmark()` console runs).

The rest of this document describes ZUL v1, which still ships unchanged (a frozen copy of branch `v1` in `zul/`), with one exception: the sections "Print Hook" and "Initialization Lifecycle" describe ZUL 2 (`zul2`), and three lines outside them name ZUL 2 where a rule is its own (a name ignores case). v1 reads the settings at `OnGameBoot` on every side.

## 📚 Documentation

- [Quick Start Guide](docs/QUICKSTART.md) — Get started in 5 minutes
- [Usage Examples](docs/EXAMPLES.md) — Practical code snippets and patterns
- [Architectural Decisions](docs/ARCHITECT_ZUL.md) — Design philosophy and lifecycle details
- [Sandbox Testing Guide](docs/SANDBOX_TESTING.md) — How to verify settings in-game
- [Benchmark Results](benchmark/RESULT.md) — Performance benchmarks and stress test results

## Features

- **Multi-Level Logging**: TRACE, DEBUG, INFO, WARN, ERROR, FATAL (via `writeLog`)
- **Direct Console Logging**: `.log()` method for immediate `print()` output (it logs at INFO: nothing at WARN or above)
- **Sandbox Options**: Configure global log levels and mod filtering via in-game settings
- **Server/Client Identification**: Automatic side detection in logs ([SERVER], [CLIENT], [SINGLE_PLAYER])
- **Structured Logging**: Support for context objects and details
- **Include/Exclude Lists**: Fine-grained control over which mods use ZUL settings
- **Pino/Winston-inspired API**: Familiar logging patterns for JavaScript developers

## Installation

1. Subscribe to the mod on Steam Workshop (or download manually)
2. Enable the mod in your Project Zomboid mod list
3. Configure sandbox options (optional) before starting a new game

## Quick Start

### Basic Usage

```lua
local ZUL = require("zul")
local logger = ZUL.new("MyMod")

-- Simple logging
logger:info("Player entered RV")
logger:warn("Low health detected")
logger:error("Failed to load config")

-- Logging with context
logger:debug("Processing player data", { playerId = 123, health = 50 })

-- Structured logging with action:phase pattern
logger:trace("Database", "Query", { table = "players", rows = 10 })
```

### Log Levels

ZUL supports 6 log levels (from most to least verbose):

- **TRACE** (10): Very detailed debugging information
- **DEBUG** (20): Debugging information
- **INFO** (30): Informational messages (default)
- **WARN** (40): Warning messages
- **ERROR** (50): Error messages
- **FATAL** (60): Fatal error messages

### Setting Log Levels Programmatically

```lua
local ZUL = require("zul")

-- Set log level for a specific mod
ZUL.setLevel("MyMod", "DEBUG")
ZUL.setLevel("AnotherMod", ZUL.Level.TRACE)

-- Using child logger
local logger = ZUL.new("MyMod")
logger:setLevel("WARN") -- Only show WARN and above

-- Disable logging entirely for a mod
ZUL.setLevel("NoisyMod", ZUL.Level.NONE)
```

In ZUL 2 (`zul2`) the name of the mod ignores case, as in the Include/Exclude lists: `ZUL.setLevel("NoisyMod", ...)` sets the level of a logger made with `ZUL.new("noisymod")`, and the keys of the public table `ZUL.modLevels` are in lower case.

## Sandbox Options

ZUL provides three sandbox options for server administrators:

### Global Log Level

Sets the default log level for all mods using ZUL. This applies to:

- All mods if the Include list is empty
- Only mods in the Include list (if specified)
- Does NOT apply to mods in the Exclude list

**Options**: TRACE, DEBUG, INFO (default), WARN, ERROR, FATAL

### Include Mods

Comma-separated list of mod names to apply ZUL sandbox settings to.

**Example**: `MyMod,AnotherMod,ThirdMod`

**Behavior**:

- If empty: Settings apply to ALL mods (except excluded ones)
- If specified: Settings apply ONLY to listed mods

### Exclude Mods

Comma-separated list of mod names to exclude from ZUL sandbox settings.

**Example**: `NoisyMod,DebugMod`

**Behavior**:

- These mods will use their own programmatically set log levels
- Exclude list takes precedence over Include list

## Print Hook

Since v2 (mod id `zul2`), ZUL can intercept the global `print()` function and route its output to file logs instead of the console. This is controlled by the **Print Hook Mode** sandbox option (`ZUL.PrintHookMode`):

- **Disabled**: once ZUL has read the sandbox settings of the session, in-game `print()` behaves exactly as vanilla — everything goes to the console. Prints before that first read (mod load-time, main menu, and the start of the world on a client and in single-player) also go to the console, in every mode: the mode is unknown until then.
- **Unified (default)**: every intercepted print is buffered and flushed to a single session file: `Zomboid/Logs/<session>_ZUL_Prints.txt`.
- **Per Mod**: prints are attributed to the source mod via callframe inspection and written to `Zomboid/Logs/<session>_<modID>_prints.txt`. The mod ID is normalized for the file name (characters unsafe on Windows/Unix file systems become `_`, length capped), so unusual mod IDs cannot break file creation (checked against the game source, version 42.23.0).

Notes:

- Log files are session-scoped: names are stamped with the session's startup timestamp and files land in `Zomboid/Logs/`.
- In Per Mod mode, prints that cannot be attributed to a mod fall back to the unified file.
- `ZUL.log()` keeps its normal console output — it bypasses the hook entirely by writing through ZUL's saved vanilla `print` reference (`ZUL._vanillaPrint`), but it is still subject to the level gate: it logs at INFO, so for a mod ZUL manages it prints nothing while the Global Log Level is WARN or above.
- **Lag lever**: raising the Global Log Level to WARN or above silences prints that ZUL manages/captures. In Per Mod mode, excluded/unmanaged mods' prints still passthrough to the console. Use this against print-spam mods.
- In Per Mod mode, mods not managed by ZUL (per the Include/Exclude lists above) have their prints routed back to the vanilla console (passthrough). In Unified mode (the default), the same mods' prints are captured into the unified file.

### Limitations

- Mods that cache `local print = print` before ZUL loads bypass the hook (load order dependent).
- Java-side `DebugLog`/logging cannot be intercepted — only Lua `print()` calls are captured.
- Quitting to desktop from the main menu (or an MP client quitting without saving) may lose the last ≤100 buffered lines.
- In Per Mod mode, two mod IDs that differ only in characters the file name replaces (`my.mod` and `my_mod`), or only after the 48th character, share one print file.
- Files are session-scoped, and two kinds of file follow two rules. A print sink (`<session>_ZUL_Prints.txt`, `<session>_<modID>_prints.txt`) is rotated by the hook at about 8 MB into at most ten files (`_2` to `_10`); past the tenth, the last file is kept and the engine recreates it. A structured log file (`<session>_<modID>.txt`, the lines of `ZUL.info` and the other level methods) is not rotated by ZUL: the engine recreates it above 10 MB and its old content is lost.
- In Per Mod mode, mods that share a script basename (e.g. two mods with the same `main.lua`) cannot be told apart, and their prints fall back to the unified file.

## Advanced Usage

### Custom Log Implementation

You can override how ZUL handles level-specific logging (TRACE, DEBUG, INFO, WARN, ERROR, FATAL). Note that `.log()` bypasses this and always uses `print()`.

```lua
local ZUL = require("zul")

-- Custom log handler (e.g., send to external service)
function ZUL.logImpl(modName, fullMessage)
    -- Default behavior
    writeLog(modName, fullMessage)

    -- Custom behavior
    sendToExternalLogger(modName, fullMessage)
end
```

### Checking Effective Log Level

```lua
local logger = ZUL.new("MyMod")

local currentLevel = logger:getEffectiveLevel()
print("Current log level: " .. currentLevel)

-- Check if a specific level is enabled
if ZUL.isLoggingEnabled("MyMod", ZUL.Level.DEBUG) then
    -- Perform expensive debug operation
    local debugData = collectDebugInfo()
    logger:debug("Debug info", debugData)
end
```

### Structured Logging

```lua
local logger = ZUL.new("MyMod")

-- Log with context object
logger:info("Player action", {
    action = "craft",
    item = "axe",
    duration = 5.2
})

-- Log with action:phase:details pattern
logger:debug("RV", "Entry", {
    vehicleId = "rv_001",
    playerId = 123,
    roomId = 5
})
```

## Migration from SharedLogger

If you were using the previous `SharedLogger` module:

1. Update your require statement:

    ```lua
    -- Old
    local SharedLogger = require "utils/SharedLogger"

    -- New
    local ZUL = require("zul")
    ```

2. Update all references from `SharedLogger` to `ZUL`:

    ```lua
    -- Old
    local logger = SharedLogger.new("MyMod")

    -- New
    local logger = ZUL.new("MyMod")
    ```

3. The API is fully backward compatible - no other changes needed!

## API Reference

### Module Constants

- `ZUL.Level` - Table containing numeric log levels:
    - `TRACE` (10)
    - `DEBUG` (20)
    - `INFO` (30)
    - `WARN` (40)
    - `ERROR` (50)
    - `FATAL` (60)
    - `NONE` (100) - Disables logging for the mod

### Module Functions

- `ZUL.new(modName)` - Create a child logger for a mod
- `ZUL.setLevel(modName, level)` - Set log level for a mod (in `zul2` the name ignores case, as in the Include/Exclude lists)
- `ZUL.getEffectiveLevel(modName)` - Get current log level for a mod (in `zul2` the name ignores case, as in `ZUL.setLevel`)
- `ZUL.isLoggingEnabled(modName, level)` - Check if logging is enabled for a mod
- `ZUL.shouldApplySandboxSettings(modName)` - Check if sandbox logic applies to a mod
- `ZUL.resolveLevel(level)` - Convert level name to numeric value
- `ZUL.loadSandboxOptions(force)` - Load/refresh sandbox options (called automatically)
- `ZUL.serialize(val)` - Convert tables/values to strings for logging (internal helper)

### Child Logger Methods

- `logger:trace(message, context, details)` - Log at TRACE level
- `logger:debug(message, context, details)` - Log at DEBUG level
- `logger:info(message, context, details)` - Log at INFO level
- `logger:warn(message, context, details)` - Log at WARN level
- `logger:error(message, context, details)` - Log at ERROR level
- `logger:fatal(message, context, details)` - Log at FATAL level
- `logger:log(message, context, details)` - Log directly to console via `print()` (bypasses `ZUL.logImpl`), but subject to the level gate: it logs at INFO, so for a mod ZUL manages it prints nothing while the Global Log Level is WARN or above
- `logger:setLevel(level)` - Set log level for this logger's mod
- `logger:getEffectiveLevel()` - Get effective log level
- `logger:isLoggingEnabled(level)` - Check if a specific level is enabled for this logger

## Examples

### Example 1: Basic Mod Logging

```lua
local ZUL = require("zul")
local logger = ZUL.new("MyAwesomeMod")

local function onPlayerDeath(player)
    logger:warn("Player died", {
        username = player:getUsername(),
        location = player:getX() .. "," .. player:getY()
    })
end

Events.OnPlayerDeath.Add(onPlayerDeath)
```

### Example 2: Conditional Debug Logging

```lua
local ZUL = require("zul")
local logger = ZUL.new("PerformanceMod")

local function expensiveOperation()
    if ZUL.isLoggingEnabled("PerformanceMod", ZUL.Level.DEBUG) then
        local startTime = os.clock()
        -- ... do work ...
        local elapsed = os.clock() - startTime
        logger:debug("Operation completed", { duration = elapsed })
    end
end
```

### Example 3: Multi-Module Logging

```lua
-- ModuleA.lua
local ZUL = require("zul")
local logger = ZUL.new("MyMod")

function ModuleA.init()
    logger:info("Module A initialized")
end

-- ModuleB.lua
local ZUL = require("zul")
local logger = ZUL.new("MyMod")

function ModuleB.init()
    logger:info("Module B initialized")
end

-- Both modules share the same log level settings
```

## Initialization Lifecycle

Project Zomboid's Lua environment initializes in stages, and the engine has the sandbox settings of the session at different moments: before `OnGameBoot` on a server (a dedicated one, or the server process a co-op host starts), later on a client and in single-player. ZUL reads them when the engine has them and refreshes later, in case they changed.

### Stage 1: First read

On a server, ZUL loads the settings at `OnGameBoot`. On a client and in single-player it waits for `OnInitGlobalModData`: on a client, `OnGameBoot` fires before the server's sandbox arrives; in single-player, the engine loads the sandbox of the save after `OnInitWorld`. A co-op host starts its server as a second process: the game process of the host is a client like any other, and that server process is a server. Until the first read, `ZUL.sandboxOptions.loaded` is `false`.

### Stage 2: Refresh

ZUL refreshes the settings at `OnInitGlobalModData`, `OnGameStart`, and `OnServerStarted`.

- When the server sends other values than the ones ZUL has, ZUL updates its configuration.
- You will see `ZUL sandbox settings refreshed: …` in the TRACE logs when this occurs.

The read is forced at each of the three events above: a change of the level or of the print hook mode made while the game runs is applied at the next of them, and `ZUL.loadSandboxOptions(true)` reads the two again whenever a mod calls it. The two mod lists are only ever added to, so a name that leaves a list stays in it for ZUL until the Lua state is built again: when the player leaves to the main menu and loads a world, or when the game restarts (a dedicated server: when it restarts). Leaving to the main menu and loading again, or a restart of the game, applies everything at once, the lists included.

### Effect on Early Logging

Mods that log before the first read use the framework's default level (`INFO`). After it, all logs respect the sandbox configuration.

## Support

- **Ko-fi**: [https://ko-fi.com/escapepz](https://ko-fi.com/escapepz)
- **GitHub**: [https://github.com/escapepz](https://github.com/escapepz)

## License

Created by eScape (@escapepz)

## Changelog

### Version 1.2.0 Breaking Changes

- Update folder structure to match new game version (42.14).
- Rename files to lowercase for cross-platform compatibility. Now use require("zul") instead, **NOT** "ZUL"

### Version 1.1.0

- **Multiplayer Sync Fix**: Implemented staged initialization with forced re-syncs to handle server Sandbox synchronization lag.
- **Improved Logging**: Added state-aware initialization logs (First-time vs Refresh).
- **Hardened Events**: Added `OnGameStart` and `OnServerStarted` as final initialization safety nets.
- **Enhanced Guarding**: Improved state management during the complex PZ startup sequence.

### Version 1.0.0

- Initial release
- Multi-level logging support
- Child logger API
- Sandbox options integration
- Include/exclude mod filtering
