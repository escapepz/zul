# ZUL Framework: Architectural Decisions & Design Philosophy

This document outlines the core logic and design decisions behind the **Zomboid Unified Logging (ZUL)** framework, specifically addressing the unique challenges of the Project Zomboid (PZ) Lua environment.

## 1. Core Philosophy: Lazy & Dynamic

ZUL avoids "Push-based" configuration (where the framework tries to force settings onto mods). Instead, it uses **Dynamic Resolution**.

- **Decoupled State**: A logger instance (`ZUL.new("ModName")`) holds no fixed state about its log level.
- **JIT (Just-in-Time) Calculation**: Every time a log method is called, the framework calculates the "Effective Level" at that exact microsecond.
- **Order Independence**: This solves the "Mod Load Order" problem. Whether a mod loads before or after ZUL, the logging logic remains robust.

## 2. Solving the "Chicken and Egg" Problem (PZ Loading Order)

In Project Zomboid, Lua scripts are often parsed and executed before the game engine has populated `SandboxVars`.

### The Multi-Path Initialization

To ensure ZUL captures sandbox settings as early as possible without crashing, it uses a four-event initialization in `zul_init.lua`:

1.  **`OnGameBoot`**: The earliest possible hook. On a server (a dedicated one, or the server process a co-op host starts) the engine has the sandbox of the session before this event, so ZUL loads the settings here. A client and single-player get the sandbox later, so there it reads nothing.
2.  **`OnInitGlobalModData`**: **The Primary Hook.** Fired when global mod data is ready. On a client and in single-player this is the first read: on a client, `OnGameBoot` fires before the server's sandbox arrives; in single-player, the engine loads the sandbox of the save after `OnInitWorld`. (Forces a refresh).
3.  **`OnGameStart`**: Triggered when the player physically enters the world. Final client-side fallback. (Forces a refresh).
4.  **`OnServerStarted`**: Triggered when the server setup completes. Final server-side fallback. (Forces a refresh).

### Forced Synchronization

Project Zomboid Multiplayer has a known delay between script execution and full Sandbox synchronization. ZUL solves this by allowing **Forced Refreshes** in its lifecycle events. While the first boot might use defaults, subsequent events will overwrite them as soon as the real server data arrives. This ensures that the framework eventually holds the correct levels for the duration of the session.

### No Self-Healing Needed

`ZUL.new()` only creates the logger; it reads no settings, and it does not need to: every log method calculates the "Effective Level" at the moment of the call. A logger that logs before the first read uses the framework's default level (`INFO`); after it, all logs respect the sandbox configuration. (Refreshes are handled by the lifecycle events above).

ZUL 1 differed in two points: it also forced a refresh at `OnInitWorld`, and it made an unforced read at `OnGameBoot` on every side.

## 3. Log Level Hierarchy (Sovereignty)

ZUL respects a strict order of operations to ensure both mod authors and server admins have control, with the author having the "final say" if they choose to use it.

**Effective Level Resolution (High to Low Priority):**

1.  **Mod Author Override**: If a mod calls `logger:setLevel("FATAL")`, ZUL respects this absolutely.
2.  **Sandbox Global Level**: If no manual level is set, ZUL checks if the mod is **Included** (or not **Excluded**) in sandbox settings.
3.  **Framework Default**: If the mod is excluded from sandbox control, it falls back to the safe default (`INFO`).

## 4. Performance & Engineering Notes

- **Diagnostic Guards**: Because PZ dynamically populates the `SandboxVars` table based on text files, static analyzers (like EmmyLua) see them as "undefined fields". ZUL 2 declares the shape of the table instead (`---@class ZulSandboxVars` and `---@class SandboxVars`, at the top of `zul2/42/media/lua/shared/zul2/zul.lua`), so the analyzer stays clean without a suppression; ZUL 1 keeps suppression comments.
- **Call Overhead**: `ZUL.new` only creates the logger and its methods; it reads no settings, making logger creation extremely cheap and safe to use in constructors.
- **Side-Safety**: ZUL identifies its execution context (Server/Client/Single-Player) dynamically, ensuring log prefixes correctly represent where the message originated.

## 5. Usage Best Practices

- **Alias your Loggers**: Always create a local logger at the top of your file: `local logger = ZUL.new("YourMod")`.
- **Metadata over Strings**: Use the context parameter `logger:info("Message", { key = val })` instead of string concatenation. This keeps logs structured and easier to parse in external tools.
