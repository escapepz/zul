# Gate 3: the headless dedicated server

Gate 3 starts the headless dedicated server of Project Zomboid once per scenario, with the
built Workshop item staged into a cache dir of its own, writes the sandbox values of the
scenario, waits for the verdict of the test mod `zul_test`, and judges what the server wrote:
its console text and the log files of the session, against the expectations of the scenario.
One command runs every scenario and ends with a table, `GATE3 VERDICT: PASS` or
`GATE3 VERDICT: FAIL (passed n of m)`, and an exit code that says which.

The scenarios are in `lib/scenarios.mjs`, the judge in `lib/assert.mjs`, the flow in `run.mjs`.

## What it needs

- **Windows.** Gate 3 runs on Windows only: it starts `jre64\bin\java.exe` of the game
  (`javaExe` in `lib/runner.mjs`), it ends the server with `taskkill /PID <pid> /T /F`
  (`TASKKILL` in the same file: `System32\taskkill.exe`, whether or not `PATH` names it), and
  one unit test of the folder needs `taskkill.exe` too (the test "no server left behind" in
  `test/flow.test.mjs`).
- **The Steam client, running.** The server is started in Steam mode. A server that ends
  before any line of ZUL is in its console did not start, as far as the harness can tell: the
  usual cause is a Steam client that is not running, and the run stops with a setup error.
- **The game install**, the folder that holds `projectzomboid.jar` and `jre64/`.
- **A pzstudio build**: `pnpm build`. A run takes `zul` and `zul2` from the built item in the
  output dir of pzstudio, and it refuses a build whose `zul2` differs from the source tree in
  `42/media` or `common/media` (`GATE3 setup error: stale build: ...`, exit code 2). Build once
  more after a change to `zul2`, or run with `--from-source`.
- **Node**, and nothing else: the harness uses Node built-ins only. The unit tests need no game
  and no build.

## How to configure

The paths of the machine go into `TESTS/gate3/local.config.json`. Git ignores that file;
`local.config.example.json` holds the placeholders.

```json
{
    "pzHome": "<the game install, the folder that holds projectzomboid.jar>",
    "workshopOut": "<the pzstudio output dir, the folder that holds the Workshop items>"
}
```

Every value comes from the first source that sets it: a flag, an environment variable, the
local file, then the default.

| Setting | Flag | Environment | Meaning | Default |
|---|---|---|---|---|
| `pzHome` | `--pzhome <dir>` | `PZ_HOME` | The game install: `jre64/bin/java.exe` and `projectzomboid.jar` | none, required |
| `workshopOut` | `--outdir <dir>` | `PZ_GATE3_OUTDIR` | The pzstudio output dir. The harness takes the item from the subfolder that has `Contents/mods/zul2/42/mod.info` | none; required unless `--from-source` |
| `cacheDir` | `--cachedir <dir>` | `PZ_GATE3_CACHEDIR` | The cache dir of the test server | `.tmp/gate3/cache` in the repository |
| `port` | `--port <n>` | `PZ_GATE3_PORT` | The Steam port of the test server, 1024 to 65534. The game port is one higher | `16300` |

The ports are not those of the game (16261 and 16262), so a server of your own can keep
running. The server is `zul_gate3`; its administrator is `admin`, with a password that the
harness makes anew for every start. The server gets `-Xms512m -Xmx3072m`.

## How to run

```bat
pnpm test:gate3                             :: every scenario, on the world that exists
pnpm test:gate3 unified-default permod      :: the scenarios named, in that order
pnpm test:gate3 --fresh                     :: a new world for every scenario
pnpm test:gate3 --from-source               :: zul and zul2 from the source tree, no build needed
pnpm test:gate3 --list                      :: the ids and the titles: starts nothing
pnpm test:gate3 --check                     :: what a run needs: starts nothing
pnpm test:gate3 --strict-exit               :: a server that had to be killed fails its scenario
pnpm test:gate3:unit                        :: the unit tests of the harness: no game, no build
```

The flags combine with each other and with the ids.

- `--fresh` deletes the save of the test server before every scenario, so each scenario
  generates a new world. Without it the scenarios share one world, which the first one
  generates.
- `--from-source` takes `zul` and `zul2` from the source tree instead of the built item, and
  skips the check of the build. The two test mods, `zul_test` and `zul_test_dep`, always come
  from the source tree.
- `--list` needs no configuration. `--check` prints one line per prerequisite and ends with
  `GATE3 check: OK`. What a run would refuse ends it with `GATE3 setup error: ...` and exit
  code 2. It makes the cache dir when it is missing, and nothing more.
- `--strict-exit`. By default a server that did not end on `quit` is only shown: `killed` in
  the column `exit`. With the flag that scenario fails.
- An id that is not in the table ends the run at once: `GATE3 setup error: unknown scenario:
  <id>`, exit code 2.

## How long

About 125 seconds per scenario: about 100 to the start of the server, then the flush of the
print hook, then the exit. All eleven take about 25 minutes. The flow waits up to 300 seconds
for the verdict, 15 to 45 seconds for the flush of the print hook, and up to 60 seconds for
the exit after `quit`. A scenario that fails on a timeout takes these 300 seconds.

## The scenarios

Every scenario loads `zul2`, `zul_test` and `zul_test_dep`, except `v1-only`, which loads `zul`
alone. The global level and the print hook mode are the sandbox options of ZUL:
`GlobalLogLevel` 1 is TRACE, 3 INFO, 4 WARN, 5 ERROR; `PrintHookMode` 1 is off, 2 is unified
(every print into `ZUL_Prints.txt`), 3 is per mod (one file per printing mod).

| Scenario | Settings | What it proves |
|---|---|---|
| `trace-all` | Global TRACE, mode 2 | Every logger follows the global level: `ZUL_Shared.txt` and `ZUL_Dep.txt` have their TRACE and DEBUG lines. The probes are in `ZUL_Prints.txt` and not on the console |
| `unified-default` | Global INFO, mode 2 | The default: every print in `ZUL_Prints.txt`, none on the console; the loggers write INFO and above |
| `disabled` | Global INFO, mode 1 | No `ZUL_Prints.txt` is made at all; every print is on the console |
| `warn-gate` | Global WARN, mode 2 | Above INFO the hook drops every print: no file, nothing on the console. A managed mod writes its WARN line and is silent at INFO |
| `permod` | Global INFO, mode 3 | One file per printing mod: `zul_test_prints.txt`, `zul_test_dep_prints.txt`. `ZUL_Prints.txt` keeps only what belongs to no mod |
| `permod-exclude` | Global INFO, mode 3, `ExcludeMods=zul_test` | The prints of an excluded mod go to the console and into no file of their own |
| `exclude-upper` | Global TRACE, mode 2, `ExcludeMods=ZUL_Shared` | An excluded mod keeps the level INFO whatever the global level is: no TRACE and no DEBUG line |
| `exclude-lower` | Global TRACE, mode 2, `ExcludeMods=zul_shared` | The same outcome with the name in lower case |
| `include-other` | Global TRACE, mode 2, `IncludeMods=OtherMod` | With an include list only its members follow the global level: `ZUL.txt` says `Filtering enabled for 1 mods`, the others write no DEBUG line |
| `error-framework` | Global ERROR, mode 2, `IncludeMods=OtherMod` | The framework writes its init line at Global ERROR although it is not in the include list. The loggers outside the list keep the level INFO. The prints are dropped |
| `v1-only` | only `zul`, the mod ZUL 1 | ZUL 1 alone on a server: its notice about ZUL 2 on the console, `ZUL.txt` with its init line, no `ZUL_Prints.txt`. No verdict is expected |

Every scenario with ZUL 2 also has to show two things. `ZUL.txt` has
`[SERVER] [INFO] ZUL Framework initialized with sandbox settings`, and the console has none of
the three `[ZUL]` warning lines (an identity mismatch, a `print` wrapped by another mod, a
per-mod attribution that is unavailable).

The judge reads a log by the end of its name: `_ZUL.txt` is the file `<time>_ZUL.txt` in
`Logs/`. The console text is `server-console.txt` plus the newest file of `Logs/` whose name
contains `_DebugLog`, which repeats the console with a timestamp.

## How to read a failure

The report begins with a table of one row per scenario:

```
scenario  Lua verdict  files  exit  seconds  result
```

- `Lua verdict` is what the suite of `zul_test` said: `PASS`, `FAIL`, `SKIP`, or `none`.
- `files` is `ok`, or `FAIL` when an expectation on the console text or on a log file did not
  hold.
- `exit` is the exit code of the server, or `killed`.
- `seconds` is how long the server ran.
- `result` is `PASS` or `FAIL`.

Under the table, every failed scenario gets a `FAIL <id>` block with one line per failed
expectation, for example `log _ZUL_Prints.txt must have "[zul_test] probe-at-boot"`, and under
a line that is missing the lines that came closest, prefixed `closest:`.

A scenario passes only when its verdict is PASS, every expectation holds and its server ended
as it should. So a row can show `PASS` in the column `Lua verdict` and fail on its files.

The artifacts of a run are in `.tmp/gate3/<run-id>/`: `result.json`, which holds the rows with
their failures, and one folder per scenario with:

- `server-console.txt`, the console of the server. The lines `[ZUL_TEST] FAIL <id> <detail>`
  say which check of the suite failed; `[ZUL_TEST] RAW ...` says which sandbox values the suite
  saw.
- `Logs/`, the log files of the session, those of ZUL included, and the copy of the console
  that ends in `_DebugLog-server.txt`.
- `java-output.log`, what Java wrote on its output and on its error, with the lines of the
  harness: the command without the password, the pid, a kill, the exit.

What else a failure can say:

- **A server that does not start** is a setup error, not a failed scenario. The harness ends
  the process, stops the run and exits with 2. The output names the scenario, the folder of
  its artifacts and the last 15 lines of its console:

  ```
  GATE3: scenario <id>; artifacts: <repo>/.tmp/gate3/<run-id>/<id>
  GATE3: the last 15 lines of the console:
  ...
  GATE3 setup error: <what was seen>
  ```

  The scenarios that ran before it are reported first. Four signals end a run this way: the
  console line `unknown option` (`the server rejected an option`); the prompt
  `Enter new administrator password` (`the server asks for an administrator password`); the
  console line `GameServer.main> Exception thrown` (`the server threw in main`; the process
  stays alive after it, and the harness ends it); and a process that ends before any line of
  ZUL or of the test mod is in the console text (the usual cause is Steam mode without the
  Steam client).
- **A server that ends by itself** is a failed scenario, and the run goes on. Before its
  verdict: `server exited after <n> s with code <c>, before the verdict`. After its verdict and
  before `quit`: `server ended on its own after <n> s with code <c>, before quit`.
- **No verdict within 300 seconds**: `no verdict within 300 s`. The server is killed and the
  scenario fails.
- **A server that ignores `quit`**: `no exit within 60 s after quit`. The server is killed,
  and the row shows `killed`.
- **A scenario without a verdict.** `v1-only` loads no test mod. The flow waits there for the
  line `*** SERVER STARTED ****` instead, so its messages are `no SERVER STARTED within 300 s`
  and `server exited after ... before SERVER STARTED`.

## The exit codes

| Code | Meaning |
|---|---|
| 0 | Every scenario passed |
| 1 | At least one scenario failed: its verdict, an expectation on its console or its files, or the way its server ended. Under `--strict-exit`, also a server that had to be killed |
| 2 | A setup error. The configuration, the game files, a stale build, a server that did not start or could not be ended. The scenarios that ran are reported; the run stops there |
| 130 | The run was interrupted, by Ctrl+C or by a termination signal. The harness kills its server first, prints `GATE3: SIGINT: killed the server of <scenario> (pid <n>)`, and ends |

The harness leaves no server behind. When it is interrupted, and when its own process ends
while a server is alive, the server is killed first. A server that survives its kill is the one
exception: the run then stops with exit code 2 and the message names its pid; the pid is in
`java-output.log` too.

## Two rules

1. **The output dir is read-only.** The harness reads the two mod folders of the built item in
   `workshopOut` and never writes, renames or deletes anything there. On the machine of the
   owner that folder is the `Workshop` folder of the real Zomboid user dir, where the real game,
   the saves and the logs live. The harness writes only inside `cacheDir` and inside
   `.tmp/gate3/`. The test server runs on its own cache dir, so the real game does not see it.
   It cleans a folder only when that folder holds the marker `.gate3-home`, which it writes when
   it makes the cache dir; a cache dir that is not empty and has no marker ends the run with
   exit code 2.
2. **ERROR lines of vanilla are not failures.** A clean start of the server logs ERROR lines of
   the engine itself. For every active mod without `media/AnimSets` and `media/actiongroups`,
   under `common/media` and under `42/media`, it logs
   `ERROR: General ... AdvancedAnimator$1.visitFileFailed> Exception thrown`, with a
   `NoSuchFileException` that names the folder: four per mod, so twelve in a scenario with the
   three mods, each with a stack trace. A clean start also logs ERROR lines, among others,
   about a duplicate `RoomDef.metaID`, missing sounds of fences (`Missing ThumpSound for
   breakable object`) and container names with whitespaces. The two runs of 2026-12-14 had 60
   and 64 ERROR lines in the console of one scenario, and none was a failure. No expectation
   counts ERROR lines: the judge names the lines that must be there, and the few `[ZUL]`
   warning lines that must not.

## The files

| File | What it holds |
|---|---|
| `run.mjs` | The command line, `--list`, `--check` and the flow of a scenario: provision, start, wait, settle, `quit`, collect, judge |
| `lib/scenarios.mjs` | The eleven scenarios and the expectations they share |
| `lib/assert.mjs` | The judge: the evidence of a run against the expectations of its scenario |
| `lib/config.mjs` | The flags, the environment variables, the local file, and `SetupError` |
| `lib/provision.mjs` | The cache dir before a start: the item, the test mods, the ini, the sandbox file |
| `lib/runner.mjs` | The dedicated server as a process: started, read, sent `quit`, killed |
| `lib/reader.mjs` | The reader of the console file, which starts over when the file does |
| `lib/report.mjs` | The table, the failures, `result.json`, the exit code |
| `test/*.test.mjs` | The unit tests. They start no server; they write only under `.tmp/gate3/unit/` and remove it |
| `local.config.example.json` | The placeholders of the local configuration |
