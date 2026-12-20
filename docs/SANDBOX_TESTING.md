# Testing ZUL Sandbox Options

This guide provides instructions for verifying the `IncludeMods` and `ExcludeMods` sandbox settings in ZUL.

## Preparation

1. Open Project Zomboid.
2. Go to **Host** -> **Manage Settings** -> **Sandbox Options**.
3. Locate the **ZUL** section.

---

## Scenario 1: IncludeMods Filtering

_Verifies that ONLY listed mods are affected by the global log level._

### Setup

1. **Global Log Level**: Set to `TRACE` (Level 1).
2. **Include Mods**: Set to `TargetMod`.
3. **Exclude Mods**: Leave empty.

### Execution

Run the following Lua code (e.g., via a test file or console):

```lua
local ZUL = require("zul")
local target = ZUL.new("TargetMod")
local other = ZUL.new("OtherMod")

print("--- Testing IncludeMods ---")
target:trace("TargetMod: This SHOULD appear (TRACE enabled via Include)")
other:trace("OtherMod: This should NOT appear (Still INFO)")
```

### Expected Result

- Check `Zomboid/Logs/<session>_TargetMod.txt` for: `[TRACE] TargetMod: This SHOULD appear`, after the tag of the side (`[SINGLE_PLAYER]` in single-player). A logger line goes through `writeLog` and never through `print`, so the Print Hook Mode makes no difference: the line is in that file in every mode, and on the console in no mode.
- No log file has the `OtherMod` trace message: `OtherMod` is not in the Include list, so ZUL drops the line before it writes anything.

---

## Scenario 2: ExcludeMods Filtering

_Verifies that specific mods can opt-out of the global settings._

### Setup

1. **Global Log Level**: Set to `TRACE` (Level 1).
2. **Include Mods**: Leave empty (defaults to Apply All).
3. **Exclude Mods**: Set to `NoisyMod`.

### Execution

```lua
local ZUL = require("zul")
local normal = ZUL.new("NormalMod")
local noisy = ZUL.new("NoisyMod")

print("--- Testing ExcludeMods ---")
normal:trace("NormalMod: This SHOULD appear")
noisy:trace("NoisyMod: This should NOT appear (Excluded)")
```

### Expected Result

- Check `Zomboid/Logs/<session>_NormalMod.txt` for: `[TRACE] NormalMod: This SHOULD appear`, after the tag of the side (`[SINGLE_PLAYER]` in single-player). As in Scenario 1, the line is in that file in every Print Hook Mode and on the console in no mode.
- No log file has the `NoisyMod` trace message: `NoisyMod` is in the Exclude list, so ZUL drops the line before it writes anything.

---

## Scenario 3: Exclude Precedence

_Verifies that Exclude takes priority over Include._

### Setup

1. **Global Log Level**: Set to `TRACE`.
2. **Include Mods**: Set to `ConflictedMod`.
3. **Exclude Mods**: Set to `ConflictedMod`.

### Execution

```lua
local ZUL = require("zul")
local log = ZUL.new("ConflictedMod")

print("--- Testing Precedence ---")
log:trace("ConflictedMod: This should NOT appear (Exclude wins)")
```

### Expected Result

- No trace message appears for `ConflictedMod`.

---

## Scenario 4: ZUL Self-Exclusion

_Verifies that the ZUL framework itself is never affected by sandbox filters._

### Setup

1. **Global Log Level**: Set to `ERROR`.
2. **Include Mods**: Set to `SomeOtherMod`.

### Execution

```lua
local ZUL = require("zul")
local logger = ZUL.new("ZUL")
logger:info("ZUL Info message")
```

### Expected Result

- The message **SHOULD** appear even though levels are set to ERROR and ZUL is not in the Include list, because the framework always uses the default level for its own internal logging to ensure availability.

---

---

## Scenario 5: Server Synchronization (Multiplayer)

_Verifies that the client loads the settings of the server._

### Setup

1. Use a standard PZ Server.
2. Set **Global Log Level** to `DEBUG` in the server's sandbox settings.
3. Add `ZUL_Client` to the server's **Include Mods** list.

### Execution

1. Boot the game and join the server.
2. ZUL finds no sandbox of the session at boot, so it stays unloaded.
3. The server's settings arrive during the loading screens; ZUL loads them then.

### Expected Result

- Check `<session>_ZUL.txt` for: `[CLIENT] [INFO] ZUL Framework initialized with sandbox settings`, once the settings of the server have arrived.
- `[CLIENT] [TRACE] ZUL sandbox settings refreshed: GlobalLogLevel=2 PrintHookMode=2 IncludeMods=zul_client ExcludeMods=` appears in the same file only when a later refresh brings other values than the ones ZUL has. ZUL writes it once per change.
- If you run the test module, it should show: `Mod Status - {modName=ZUL_Client, effectiveLevel=20, isIncluded=true, globalLevel=20}` (Level 20 is DEBUG).
- This confirms the client loaded the server's configuration.

---

## How to Verify

- **Terminal**: Check the game terminal window for real-time output.
- **Logs**: Check `C:\Users\<User>\Zomboid\Logs\console.txt` or `ZUL.txt` in the logs directory.
