# Gate 3: the headless dedicated server

Gate 3 starts the headless dedicated server of Project Zomboid once per scenario, with the
built Workshop item staged into a cache dir of its own, writes the sandbox values of the
scenario, waits for the verdict of the test mod `zul_test`, and judges what the server wrote:
its console text and the log files of the session, against the expectations of the scenario.
One command runs every scenario and ends with a table, a verdict line and an exit code that
says which. The verdict line is one of these:

```
GATE3 VERDICT: PASS
GATE3 VERDICT: FAIL (passed n of m)
GATE3 VERDICT: INCOMPLETE (passed n of m; k not run: stopped on a setup error)
```

The last one is for a run that stopped before its end.

The scenarios are in `lib/scenarios.mjs`, the judge in `lib/assert.mjs`, the flow in `run.mjs`.

The design record of the fixes of ZUL 2 and of this harness is
`docs/ZUL_V2_FIXES_AND_GATE3_DESIGN.md` (sections 6 and 7). It was written before the harness
was built and names the versions of the game it read: where it and the code disagree, the code
and this README are what is true today.

## What it needs

- **Windows.** Gate 3 runs on Windows only: it starts `jre64\bin\java.exe` of the game
  (`javaExe` in `lib/runner.mjs`), it ends the server with `taskkill /PID <pid> /T /F`
  (`TASKKILL` in the same file: `System32\taskkill.exe`, whether or not `PATH` names it), and
  one unit test of the folder needs `taskkill.exe` too (the test "no server left behind" in
  `test/flow.test.mjs`).
- **The Steam client, running.** The server is started in Steam mode. A server that ends
  before any line of ZUL or of the test mod is in its console did not start, as far as the
  harness can tell: the usual cause is a Steam client that is not running, and the run stops
  with a setup error.
- **The game install**, the folder that holds `projectzomboid.jar` and `jre64/`. `zul2`
  declares `versionMin=42.22.0` (`zul2/42/mod.info`): an older game does not load it. A
  scenario where nothing prints a verdict waits the whole 300 seconds and fails with
  `no verdict within 300 s`. `--check` does not tell the version of the game; a run writes
  it into `result.json`, as `gameVersion`.
- **A pzstudio build**: `pnpm build`. A run takes `zul` and `zul2` from the built item in the
  output dir of pzstudio, and it refuses a build whose `zul2` differs from the source tree in
  `42/media` or `common/media`: a file that the build lacks or has with other bytes, or a file
  that the build has and the tree does not (a name that differs only in case is the same
  file), as a build that did not clean first keeps a file that was deleted from the tree
  (`GATE3 setup error: stale build: ...`, exit code 2). Build once more after a change to
  `zul2`: `pnpm build` cleans first. A build that does not leaves such a file there: remove
  the built item first, or run with `--from-source`.
- **Node**, and nothing else: the harness uses Node built-ins only. It was written and run on
  Node 26; `package.json` names no version, and no older one was tried. The newest APIs it
  uses are `Object.hasOwn` and `fs.cpSync` in the modules (Node 16.9), and `t.mock.method` of
  `node:test` in the unit tests (Node 18.13.0, or 19.1.0 in the 19 line). The unit tests need
  no game and no build.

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
| `port` | `--port <n>` | `PZ_GATE3_PORT` | The Steam port of the test server, 1024 to 65534. The UDP port is one higher | `16300` |

The ports are not those of the game (16261 and 16262), so a server of your own can keep
running. When another process has one of them all the same, the server writes
`Connection Startup Failed` and stays alive: the harness ends it, and the run stops with a
setup error (below). The server is `zul_gate3`; its administrator is `admin`, with a password
that the harness makes anew for every start. The server gets `-Xms512m -Xmx3072m`, and it is
started with the Java properties `-Dzomboid.steam=1` and `-Dzomboid.znetlog=1`
(`JAVA_BEFORE` in `lib/runner.mjs`), both from the plan of the harness. The first is the switch
of Steam mode (`SteamUtils.java:40` of 42.23.0: Steam is on only when the value is `1`). The
Java source of 42.23.0 reads the second nowhere; the property it reads for the network
libraries is `zomboid.debuglibs.znet` (`:43`): with `1` it loads their debug versions. The
native libraries (`RakNet64`, `ZNetJNI64`, `ZNetNoSteam64`) are loaded with
`System.loadLibrary` (`:34-72`) and may read a property, which the source cannot show: no run
was made without it, so whether the server needs it is not known.

The upper bound of the heap, `-Xmx3072m`, comes from one measurement: in the spike of
2026-12-13, the first starts of the server by hand, before the harness existed (game 42.22.2),
the working set of the server peaked at 2.5 GB.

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
  from the source tree. Their `mod.info` says `require=zul2_dev`: the development output of the
  build is the only one that holds them, and the framework there is `zul2_dev`. A run loads the
  framework from the main item, under `zul2`, so the copy of a test mod says `require=zul2`. A
  test mod whose `mod.info` names another id, or none, ends `--check` and a run with
  `GATE3 setup error`.
- `--list` needs no configuration. `--check` prints one line per prerequisite and ends with
  `GATE3 check: OK`. What a run would refuse ends it with `GATE3 setup error: ...` and exit
  code 2. It starts nothing. It writes nothing but the cache dir: it makes `cacheDir` when it
  is missing and puts the marker `.gate3-home` in it when the marker is missing. A `cacheDir`
  that is a symbolic link or a junction is refused as in a run, before the marker is written.
- `--strict-exit`. By default a server that the harness had to end with taskkill is only
  shown: `killed` in the column `exit`. With the flag that scenario fails, with
  `server was killed`. With the flag a server that ended by itself after `quit`, with a code
  other than 0, fails too, with `server exited with code <c> after quit`.
- An id that is not in the table ends the run at once with
  `GATE3 setup error: unknown scenario: <id>`, exit code 2.

## How long

About 125 seconds per scenario: about 100 to the start of the server, then the flush of the
print hook, then the exit. All eleven take about 25 minutes. The flow waits up to 300 seconds
for the verdict, 15 to 45 seconds for the flush of the print hook, and up to 60 seconds for
the exit after `quit`. A scenario that fails on a timeout takes these 300 seconds.

## The scenarios

Every scenario loads `zul2`, `zul_test` and `zul_test_dep`, except `v1-only`, which loads `zul`
alone. The global level and the print hook mode are the sandbox options of ZUL:
`GlobalLogLevel` 1 is TRACE, 3 INFO, 4 WARN, 5 ERROR; `PrintHookMode` 1 is off, 2 is unified
(what the hook takes goes into `ZUL_Prints.txt`), 3 is per mod (one file per printing mod).

On a server the hook takes the prints from `OnGameBoot` on, when ZUL reads the sandbox. What
the test mods print while their files load is on the console in every mode: two lines of
`zul_test` and one of `zul_test_dep`. The probes below are the prints made after that moment.

| Scenario | Settings | What it proves |
|---|---|---|
| `trace-all` | Global TRACE, mode 2 | Every logger follows the global level: `ZUL_Shared.txt` and `ZUL_Dep.txt` have their TRACE and DEBUG lines. The probes are in `ZUL_Prints.txt` and not on the console |
| `unified-default` | Global INFO, mode 2 | The default: the probes in `ZUL_Prints.txt` and not on the console; the loggers write INFO and above |
| `disabled` | Global INFO, mode 1 | No `ZUL_Prints.txt` is made at all; every print is on the console |
| `warn-gate` | Global WARN, mode 2 | Above INFO the hook drops every print it takes: no file, no probe on the console. A managed mod writes its WARN line and is silent at INFO |
| `permod` | Global INFO, mode 3 | One file per printing mod: `zul_test_prints.txt`, `zul_test_dep_prints.txt`. `ZUL_Prints.txt` keeps only what belongs to no mod. The probes are on no console |
| `permod-exclude` | Global INFO, mode 3, `ExcludeMods=zul_test` | The prints of an excluded mod go to the console and into no file of their own |
| `exclude-upper` | Global TRACE, mode 2, `ExcludeMods=ZUL_Shared` | An excluded mod keeps the level INFO whatever the global level is: no TRACE and no DEBUG line |
| `exclude-lower` | Global TRACE, mode 2, `ExcludeMods=zul_shared` | The same outcome with the name in lower case |
| `include-other` | Global TRACE, mode 2, `IncludeMods=OtherMod` | With an include list only its members follow the global level: `ZUL.txt` says `Filtering enabled for 1 mods`, the others write no DEBUG line |
| `error-framework` | Global ERROR, mode 2, `IncludeMods=OtherMod` | The framework writes its init line at Global ERROR although it is not in the include list. The loggers outside the list keep the level INFO, so their files have no DEBUG line. Above INFO the hook drops every print it takes: no file, no probe on the console |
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
- `exit` is the exit code of the server, or `killed` when the harness ended it with taskkill.
- `seconds` is how long the server ran.
- `result` is `PASS` or `FAIL`.

Under the table, every failed scenario gets a `FAIL <id>` block with one line per failed
expectation, for example `log _ZUL_Prints.txt must have "[zul_test] probe-at-boot"`, and under
a line that is missing the lines that came closest, prefixed `closest:`.

A scenario fails when its verdict is not the one its row expects (`PASS`, or none for
`v1-only`), when the console has more than one `[ZUL_TEST] VERDICT` line or more than one
`[ZUL_TEST] SUMMARY` line, when the RAW line of the suite is not there or does not show the
values the harness wrote (`RAW line: not found`, or
`RAW line: expected GlobalLogLevel=5, got GlobalLogLevel=3`), when an expectation on its
console or its files does not hold, when the flow waited 300 seconds for what ends its wait
(the verdict, or `*** SERVER STARTED ****` for `v1-only`), or when its server ended by itself
before `quit`. So a row can show `PASS` in the column `Lua verdict` and fail on its files. The
column `files` says `FAIL` only for an expectation on the console or on a log file, so a row
can show `PASS` and `ok` and fail all the same: on more than one VERDICT or SUMMARY line, or
on the RAW line. A server that had to be ended by the harness after it ignored `quit` is shown
as `killed` and fails its scenario only under `--strict-exit`.

The artifacts of a run are in `.tmp/gate3/<run-id>/`: `result.json`, which holds
`gameVersion`, the version of the game as the console of the first scenario prints it
(`null` when no such line was found); `results`, the rows with their failures; and
`setupError`, the message, when a setup error stopped the run. Then one folder per scenario,
with:

- `server-console.txt`, the console of the server. The lines `[ZUL_TEST] FAIL <id> <detail>`
  say which check of the suite failed, then after ` -- ` what the check is; `[ZUL_TEST] RAW ...`
  says which sandbox values the suite saw.
- `Logs/`, the log files of the session, those of ZUL included, and the copy of the console
  that ends in `_DebugLog-server.txt`.
- `java-output.log`, what Java wrote on its output and on its error, with the lines of the
  harness: the command without the password, the pid, a kill and its reason, a kill that failed
  and why, the exit.

`<run-id>` is the local time at the start of the run, as
`<year><month><day>-<hour><minute><second>`, for example `20261214-052920`. A run that leaves
a folder says which one, in one line after its verdict line and before the lines of a setup
error, when there are any:

```
artifacts: <repo>/.tmp/gate3/<run-id>
```

Not every run leaves a folder. A run that provision refuses in its first scenario removes the
folder it had made, and a configuration error or an unknown id makes none. The newest folder
is then the one of an earlier run: the time in its name is the start of that run, not of the
one you are reading. No line `artifacts:` was printed then. What the run printed says that it
left none: the error line alone, without the table, for the configuration and the unknown id;
the first line, the verdict line and the error line, without a line `artifacts:`, for the
refusal of provision. A run that came as far as a start of the server leaves its folder and
prints the line. The lines of a setup error name the folder of the scenario too, as
`GATE3: scenario <id>; artifacts: <repo>/.tmp/gate3/<run-id>/<id>` (below). A folder of a
scenario that cannot be removed stays, and gets its `result.json` as any folder of the run does.

What else a failure can say:

- **A server that does not start** is a setup error, not a failed scenario. The harness ends
  the process, when there is one, and stops the run: the verdict is `INCOMPLETE`, the exit
  code is 2, and the scenarios after it do not run. The table comes first, its first line even
  when nothing ran, then the verdict line, then the line that names the folder of the run when
  it left one, then the lines of the scenario when its start was reached (its folder of
  artifacts, the last 15 lines of its console), then the line of the error:

  ```
  scenario  Lua verdict  files  exit  seconds  result
  GATE3 VERDICT: INCOMPLETE (passed <n> of <m>; <k> not run: stopped on a setup error)
  artifacts: <repo>/.tmp/gate3/<run-id>
  GATE3: scenario <id>; artifacts: <repo>/.tmp/gate3/<run-id>/<id>
  GATE3: the last 15 lines of the console:
  ...
  GATE3 setup error: <what was seen>
  ```

  `<m>` is the number of scenarios of the run and `<k>` those without a result, the one that
  stopped the run included. The rows of the scenarios that ran, with their `FAIL` blocks,
  stand between the first line and the verdict line.

  The configuration and an unknown id end the run before the table: their
  `GATE3 setup error:` line stands alone, with exit code 2. The game files are checked with
  the configuration (`requireGameFiles`, called by `loadConfig`), before any scenario;
  `provision` asks for them again as its first step, which a run never reaches with one
  missing. So a game file that is missing ends the run before the table, with
  `GATE3 setup error: pzHome has no jre64/bin/java.exe: <dir>`, or
  `GATE3 setup error: pzHome has no projectzomboid.jar: <dir>`, alone.

  The table and the verdict `INCOMPLETE` are for what stops the run inside `runAll`. What
  provision refuses in the first scenario (a stale build, a mod folder that is missing, a
  cache dir that is not empty and has no marker, a cache dir that is a symbolic link or a
  junction) ends it before the start of the server: the
  first line, the verdict line, then the line of the error, without the lines of the scenario
  and without the line `artifacts:`, since the folder of the run is gone.

  Six things end a run this way:

  - The console line `unknown option`:
    `the server rejected an option (see server-console.txt)`.
  - The prompt `Enter new administrator password`:
    `the server asks for an administrator password`.
  - The console line `Connection Startup Failed`: the server could not take one of its ports,
    because another server has it or two runs are going at once. The message names the two
    ports of the run and what to check:

  ```
  the server could not take its ports <port> and <port + 1> (Connection Startup Failed): is another server running?
  ```

    The process stays alive after it, and the harness ends it. Only the substring is matched.
    The line was seen on a real machine on 2026-12-20, with game 42.23.0, about 90 seconds
    after the start of the server (the world is loaded before the network). `UdpEngine.<init>`
    throws (`UdpEngine.java:76`), from `GameServer.startServer` (`GameServer.java:1519`),
    reached from `GameServer.main`: the console holds the anchor of the next bullet, and under
    it `java.net.ConnectException: Connection Startup Failed. Code: 5 at
    UdpEngine.<init>(UdpEngine.java:79)` (the console names the lines of the build, not those
    of the source). When the console holds both, the message is that of the port.
  - The console line `GameServer.main> Exception thrown`:
    `the server threw in main (see server-console.txt)`. The process stays alive after it,
    and the harness ends it. It gives the message only when no line of a port is there with it.
  - A process that ends before any line of ZUL or of the test mod is in the console text.
    The message names the seconds and the code of the end, and says that the usual cause is
    Steam mode without the Steam client.
  - A start that throws at once, before there is a process: the message begins with
    `the server could not be started`. The lines of the scenario are then its folder of
    artifacts and `GATE3: the server wrote nothing to the console`.
- **A server that ends by itself** is a failed scenario, and the run goes on. Before its
  verdict: `server exited after <n> s with code <c>, before the verdict`. After its verdict and
  before `quit`: `server ended on its own after <n> s with code <c>, before quit`.
- **No verdict within 300 seconds**: `no verdict within 300 s`. The harness ends the server,
  and the scenario fails.
- **A scenario without a verdict.** `v1-only` loads no test mod. The flow waits there for the
  line `*** SERVER STARTED ****` instead, so its messages are `no SERVER STARTED within 300 s`
  and `server exited after ... before SERVER STARTED`.

A server that does not end on `quit` within 60 seconds is ended by the harness. That is not a
failure by default: the row shows `killed` in the column `exit`, or the code the server ended
with when taskkill failed and it ended by itself after all, and `java-output.log` holds
`[gate3] kill: no exit within 60 s after quit`. Under `--strict-exit` a server that was killed
fails its scenario, with `server was killed`. A server that ended by itself in the instant
before the kill keeps its own code the same way: taskkill finds no process with its pid, and
that is not a kill that failed.

The code a server ends with after `quit` is its own when the harness did not kill it: a server
that quits well ends with 0. By default any code is only shown, in the column `exit`. Under
`--strict-exit` a code other than 0 fails the scenario, with
`server exited with code <c> after quit`, whether the server answered `quit` or ended by
itself after a taskkill that failed. The code of a kill is not judged: a server that was
killed has `server was killed`, and nothing more.

## The exit codes

| Code | Meaning |
|---|---|
| 0 | Every scenario passed |
| 1 | At least one scenario failed: its verdict, an expectation on its console or its files, no verdict in time, or a server that ended by itself. Under `--strict-exit`, also a server that the harness ended with taskkill, or that ended by itself after `quit` with a code other than 0 |
| 2 | A setup error: the configuration, the game files, a stale build, a server that did not start (a port it could not take, among others) or could not be ended. The run stops there. When a scenario was reached, the scenarios that ran are reported and the verdict is `INCOMPLETE`. The code is 2 as well when a scenario failed before the setup error stopped the run: the exit code alone then says "setup error", and a script that reads only the code does not see that a scenario failed. The verdict line says it (`passed <n> of <m>`), with the `FAIL` blocks |
| 130 | The run was interrupted: by Ctrl+C, by Ctrl+Break, by the console window being closed, or by a termination signal. The harness listens for `SIGINT`, `SIGTERM`, `SIGBREAK` and `SIGHUP` while a server runs, because a signal that nobody listens for ends Node at once, without the kill, and the server would stay alive on its two ports (the last two are Windows: Ctrl+Break, and the closing of the console window). The harness ends its server first when it can, and says what came of it on the error stream: `GATE3: SIGINT: killed the server of <scenario> (pid <n>)`, or `GATE3: SIGINT: could not end the server of <scenario> (pid <n>); it may still be alive (taskkill: <why>)`, or `GATE3: SIGINT: no server was running`. Then it ends |

The harness ends its server whenever it can, and says so when it could not. A kill that
taskkill did not do is said on the error stream, in a line of this shape:

```
GATE3: could not end the server of <scenario> (pid <n>); it may still be alive (taskkill: <why>)
```

`java-output.log` holds `[gate3] kill failed: <why>` too.

- In a scenario the harness then waits up to 60 seconds more. A server that ends after all
  gives its row the code it ended with. One that is still alive stops the run: exit code 2 and
  `the server did not end after the kill (pid <n>); the run stops here`.
- On an interrupt, and when the process of the harness itself ends while a server is alive,
  nothing more can be done. The harness ends as it was going to, with 130 for an interrupt, and
  the server may be alive. Its pid is in the line; `java-output.log` names it too, from the
  start of the server.

A server is killed once. taskkill returns before Node brings the exit of the process, and for
that moment the harness still sees the process there: a kill asked for again in it is the same
kill, it says `killed`, and taskkill is not run a second time. A server that ended by itself in
the instant before the kill is not said either: taskkill finds no process with its pid (exit
code 128), nothing was to end, and `java-output.log` alone keeps
`[gate3] kill failed: exit 128`.

## Two rules

1. **The output dir is read-only.** The harness reads the two mod folders of the built item in
   `workshopOut` and never writes, renames or deletes anything there. On the machine of the
   owner that folder is the `Workshop` folder of the real Zomboid user dir, where the real game,
   the saves and the logs live. The harness writes only inside `cacheDir` and inside
   `.tmp/gate3/`. The test server runs on its own cache dir, so the real game does not see
   it, and it writes there too: its save, its logs, and `hs_err_pid<pid>.log`, the report of
   a crash of its Java machine. The server runs with the game folder as its working folder,
   where the Java machine puts that report unless `-XX:ErrorFile` names another file, which
   the command line of the server does (`lib/runner.mjs`). The harness cleans a folder only
   when that folder holds the marker `.gate3-home`, which it writes when
   it makes the cache dir; a cache dir that is not empty and has no marker ends the run with
   exit code 2. In the cache dir, the harness deletes, copies or writes nothing through a
   symbolic link or a junction (`refuseLink` in `lib/provision.mjs`). The link is looked at
   before the marker: a junction into a folder that holds the marker is refused too, where the
   other order would let it through. And nothing above the cache dir is judged: the cache dir
   itself is the one folder that is looked at on its own, for the walk up from it would go as
   far as the root while no folder holds the marker.
2. **ERROR lines of vanilla are not failures.** A clean start of the server logs ERROR lines of
   the engine itself. For every active mod without `media/AnimSets` and `media/actiongroups`,
   under `common/media` and under `42/media`, it logs
   `ERROR: General ... AdvancedAnimator$1.visitFileFailed> Exception thrown`, with a
   `NoSuchFileException` that names the folder: four per mod, so twelve in a scenario with the
   three mods, each with a stack trace. A clean start also logs ERROR lines, among others,
   about a duplicate `RoomDef.metaID`, about container names with whitespaces, and about
   missing sounds of fences, in lines like `Missing ThumpSound for breakable object`. The two
   runs of 2026-12-14 had 60 and 64 ERROR lines in the console of one scenario, and none was
   a failure. No expectation counts ERROR lines: the judge names the lines that must be
   there, and the few `[ZUL]` warning lines that must not.

## The files

| File | What it holds |
|---|---|
| `run.mjs` | The command line, `--list`, `--check`, the flow of a scenario (provision, start, wait, settle, `quit`, collect, judge) and `result.json` |
| `lib/scenarios.mjs` | The eleven scenarios and the expectations they share |
| `lib/assert.mjs` | The judge: the evidence of a run against the expectations of its scenario |
| `lib/config.mjs` | The flags, the environment variables, the local file, and `SetupError` |
| `lib/provision.mjs` | The cache dir before a start: the item, the test mods, the ini, the sandbox file |
| `lib/runner.mjs` | The dedicated server as a process: started, read, sent `quit`, killed |
| `lib/reader.mjs` | The reader of the console file, which starts over when the file does |
| `lib/report.mjs` | The table, the failures, the verdict line and the exit code |
| `test/*.test.mjs` | The unit tests. They start no server; they write only under `.tmp/gate3/unit/`, which they remove when the last test file is done with it (a removal that fails is not an error: another test file still holds its files there, or the folder is gone), and the test of the junction makes one more folder, `gate3-junction-<6 characters>`, in the temp dir of the system, which it removes too |
| `local.config.example.json` | The placeholders of the local configuration |
