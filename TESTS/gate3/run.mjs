// Gate 3: the headless dedicated server of the game, once per scenario, with the built
// Workshop item. This file holds the command line, --list, --check and the flow of a run
// (spec 7.5, steps 8 to 12). A SetupError prints one line and exits with 2. When a server
// was started, the lines before it name the scenario, the folder of its artifacts and the
// last lines of the console. A run that leaves its folder names it in one line, `artifacts:`,
// after the verdict line.
//
// runScenario and runAll are exported for a script that exercises the flow with a runner of
// its own: the flow knows the server only through the run that runner.start gives back.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { judge } from "./lib/assert.mjs";
import { SetupError, loadConfig, parseArgs } from "./lib/config.mjs";
import {
    checkBuild,
    ensureOwnedCacheDir,
    provision,
    requireFreshBuild,
    requireMirroredFolders,
} from "./lib/provision.mjs";
import { exitCode, formatReport } from "./lib/report.mjs";
import { createConsoleReader, createServerRunner } from "./lib/runner.mjs";
import { SCENARIOS, findScenario, withCommon } from "./lib/scenarios.mjs";

// TESTS/gate3, then the root of the repository: two folders up.
const GATE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(GATE_DIR, "..", "..");
const LOCAL_CONFIG = path.join(GATE_DIR, "local.config.json");

// The waits of a scenario, in milliseconds (spec 7.5, steps 9 and 10): to the verdict; the
// least and the most for the flush of the print hook; for the exit after quit; between two
// reads of what the server wrote. A run takes them as they are. runScenario takes others,
// for an exercise of the flow without a server.
const VERDICT_TIMEOUT_MS = 300_000;
const SETTLE_MIN_MS = 15_000;
const SETTLE_MAX_MS = 45_000;
const EXIT_TIMEOUT_MS = 60_000;
const POLL_MS = 500;
const TIMINGS = { VERDICT_TIMEOUT_MS, SETTLE_MIN_MS, SETTLE_MAX_MS, EXIT_TIMEOUT_MS, POLL_MS };

// The line the engine prints just before it fires OnServerStarted. A scenario that prints
// no verdict waits for it instead (P2-R18): the suite of such a scenario has nothing to
// say, and the wait would end in the timeout.
const SERVER_STARTED = "*** SERVER STARTED ****";

// A line of ZUL or of the test mod, whatever the letter case: [ZUL ..., [zul_test],
// [zul_test_dep]. A server that ends before any such line is in the console text did not
// start (spec 7.5, the fourth signal).
const MOD_LINE = /\[zul/i;
const NOT_STARTED_CAUSE = "the usual cause is Steam mode without the Steam client";

// The lines of the console that the output of a setup error shows (spec 7.5: the harness
// "prints the last lines of the console").
const CONSOLE_TAIL_LINES = 15;

// The version of the game, as the engine prints it behind the header of its General logger:
// `LOG  : General      f:0 st:103,833,513> version=42.23.0 <build> integrity=pending ...`.
// The first such line of the text. A line of Lua that prints `version=` has something else
// behind the header, so it does not match.
const GAME_VERSION = /st:[\d,]+> version=(\S+)/;

// The line that names the folder of a run, when it left one.
const ARTIFACTS = "artifacts: ";

// The first line of the table (spec 7.10): the columns of a result.
const HEADER = "scenario  Lua verdict  files  exit  seconds  result";

// A server that could not be ended keeps this process alive by its pipes. Once the run is
// reported, the harness does not wait for it.
const EXIT_GRACE_MS = 1000;

// The scenarios that the positional ids select: all of them when there is none.
function selectScenarios(filter) {
    if (filter.length === 0) return SCENARIOS;
    return filter.map((id) => {
        const scenario = findScenario(id);
        if (scenario === undefined) throw new SetupError(`unknown scenario: ${id}`);
        return scenario;
    });
}

// The local file holds the paths of the machine. It is not in git.
function readLocalConfig() {
    if (!fs.existsSync(LOCAL_CONFIG)) return {};
    let parsed;
    try {
        parsed = JSON.parse(fs.readFileSync(LOCAL_CONFIG, "utf8"));
    } catch (error) {
        throw new SetupError(`TESTS/gate3/local.config.json is not valid JSON: ${error.message}`);
    }
    const isObject = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
    if (!isObject) throw new SetupError("TESTS/gate3/local.config.json must hold a JSON object");
    return parsed;
}

// One line of the check: two spaces, the label in a column of 13 characters, the value.
function line(label, text) {
    console.log(`  ${label.padEnd(13)}${text}`);
}

// Everything a run needs before it starts a server, without starting one. The answer a
// run would give at each step is the answer here: a stale build or a folder a run copies
// that is not there ends the check with 2. The cache dir is touched only after that, as in
// a run.
function check(cfg, selected) {
    console.log("GATE3 check");
    line("pzHome:", `${cfg.pzHome} (java: ok, jar: ok)`);
    const { itemFolder, stale } = checkBuild(cfg);
    line("mods from:", itemFolder === null ? "source tree" : `built item ${itemFolder}`);
    let build = "not checked (--from-source)";
    if (itemFolder !== null) build = stale.length === 0 ? `ok (${stale.length} file(s) differ)` : "stale build";
    line("build:", build);
    requireFreshBuild(stale);
    requireMirroredFolders(cfg, itemFolder);
    ensureOwnedCacheDir(cfg.cacheDir);
    line("cacheDir:", cfg.cacheDir);
    line("port:", `${cfg.port} (game port ${cfg.port + 1})`);
    const ids = selected.map((scenario) => scenario.id).join(", ");
    line("scenarios:", `${SCENARIOS.length} defined, ${selected.length} selected: ${ids}`);
    console.log("GATE3 check: OK");
    return 0;
}

// The waits of a scenario as the flow uses them: what the run was given, and the constant
// for every key that is missing or is not a number. A partial object used to make a
// deadline NaN, and so a wait without an end.
function waitsOf(timings) {
    const waits = {};
    for (const key of Object.keys(TIMINGS)) {
        const value = timings?.[key];
        waits[key] = Number.isFinite(value) ? value : TIMINGS[key];
    }
    return waits;
}

// The run of one scenario as the flow sees it. exitInfo is what run.exit resolved to, null
// while the process is alive. It is noted the moment run.exit resolves, whatever the flow
// is waiting for at that time: a wait whose timer ends first would otherwise miss an end
// that came in the same instant, and send quit to a server that is gone. wait(ms) waits
// for the end for ms at the most, and gives what run.exit resolved to, or null when the
// process is still alive.
function createWatch(run) {
    const watch = {
        run,
        exitInfo: null,
        async wait(ms) {
            if (watch.exitInfo !== null) return watch.exitInfo;
            let timer;
            const timeout = new Promise((resolve) => {
                timer = setTimeout(() => resolve(null), ms);
            });
            try {
                await Promise.race([run.exit, timeout]);
            } finally {
                clearTimeout(timer);
            }
            return watch.exitInfo;
        },
    };
    // A rejection goes to the flow through wait, where it was thrown before.
    run.exit.then(
        (info) => {
            watch.exitInfo = info;
        },
        () => {},
    );
    return watch;
}

// What ends the wait of step 3 when the server is up (P2-R18): the verdict of the suite,
// or, for a scenario that prints none, the line that says the server is started.
function isUp(scenario, run) {
    if (scenario.verdict === false) return run.text().includes(SERVER_STARTED);
    return run.verdict() !== null;
}

// Step 3. Why the wait ended: the server did not start, the server is up, the process
// ended, or the time is up. The console text is read once more after the end of the
// process: its last lines count.
async function waitForVerdict(ctx) {
    const { run, watch, timings } = ctx;
    const deadline = performance.now() + timings.VERDICT_TIMEOUT_MS;
    for (;;) {
        const setupError = run.setupError();
        if (setupError !== null) return { kind: "setup", message: setupError };
        if (isUp(ctx.scenario, run)) return { kind: "up" };
        if (watch.exitInfo !== null) {
            // The fourth signal of a server that did not start (P2-R16): the process ended
            // before any line of ZUL or of the test mod. After such a line, it is a failed
            // scenario, like any other server that ends before the verdict.
            if (!MOD_LINE.test(run.text())) {
                const { seconds, code } = watch.exitInfo;
                return {
                    kind: "setup",
                    message:
                        `the server ended after ${seconds} s with code ${code}, before any line ` +
                        `of ZUL or of the test mod (${NOT_STARTED_CAUSE})`,
                };
            }
            return { kind: "ended" };
        }
        const remaining = deadline - performance.now();
        if (remaining <= 0) return { kind: "timeout" };
        await watch.wait(Math.min(timings.POLL_MS, remaining));
    }
}

// The entries of Logs/, or none while the folder is not there yet.
function logEntries(logsDir) {
    try {
        return fs.readdirSync(logsDir, { withFileTypes: true });
    } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
    }
}

// The text of a file, as UTF-8. A file that is not there was not written: the empty string.
function readText(file) {
    try {
        return fs.readFileSync(file, "utf8");
    } catch (error) {
        if (error.code === "ENOENT") return "";
        throw error;
    }
}

// The version of the game of the run: from the console of the first scenario, the game
// that ran every scenario. Null when no console of that scenario was collected, or when it
// holds no version line.
function gameVersionOfRun(cfg, selected) {
    const [first] = selected;
    if (first === undefined) return null;
    const consoleText = readText(path.resolve(cfg.artifactRoot, first.id, "server-console.txt"));
    const match = GAME_VERSION.exec(consoleText);
    return match === null ? null : match[1];
}

// Whether the settle line of the scenario has reached the place the scenario expects it: a
// file of Logs/ whose name ends with the suffix, or the console text.
function settleFound(settle, run, logsDir) {
    if (settle === null || settle === undefined) return true;
    if (settle.in === "console") return run.text().includes(settle.text);
    if (settle.in === "log") {
        return logEntries(logsDir).some((entry) => {
            if (!entry.isFile() || !entry.name.endsWith(settle.suffix)) return false;
            return readText(path.join(logsDir, entry.name)).includes(settle.text);
        });
    }
    return false;
}

// Step 4. The flush of the print hook: wait until the settle line is where the scenario
// expects it, for SETTLE_MIN_MS at the least and SETTLE_MAX_MS at the most. A line that
// does not come is not a failure of this step: the judge names what is missing.
async function settle(ctx) {
    const { scenario, run, watch, logsDir, timings } = ctx;
    const startedAt = performance.now();
    for (;;) {
        const elapsed = performance.now() - startedAt;
        if (elapsed >= timings.SETTLE_MAX_MS || watch.exitInfo !== null) return;
        if (elapsed >= timings.SETTLE_MIN_MS && settleFound(scenario.settle, run, logsDir)) return;
        await watch.wait(Math.min(timings.POLL_MS, timings.SETTLE_MAX_MS - elapsed));
    }
}

// Step 6. server-console.txt and Logs/ go to the artifact folder of the scenario.
function collectArtifacts(ctx) {
    const { artifactDir, consoleFile, logsDir } = ctx;
    if (fs.existsSync(consoleFile)) {
        fs.copyFileSync(consoleFile, path.join(artifactDir, "server-console.txt"));
    }
    const logsTo = path.join(artifactDir, "Logs");
    for (const entry of logEntries(logsDir)) {
        const from = path.join(logsDir, entry.name);
        const to = path.join(logsTo, entry.name);
        if (entry.isDirectory()) {
            fs.cpSync(from, to, { recursive: true });
        } else if (entry.isFile()) {
            fs.mkdirSync(logsTo, { recursive: true });
            fs.copyFileSync(from, to);
        }
    }
}

// Ends the process with kill, then waits for it to be gone. A process that is still alive
// then is lost to the harness: the evidence is kept and the run ends here, before another
// server starts. Says whether the harness ended the server (forced): it did not when the
// process was seen to end just before, nor when taskkill failed and the server ended by
// itself after all.
async function endByKill(ctx, reason) {
    const { run, watch, timings } = ctx;
    const { outcome } = run.kill(reason);
    if ((await watch.wait(timings.EXIT_TIMEOUT_MS)) === null) {
        collectArtifacts(ctx);
        throw new SetupError(
            `the server did not end after the kill (pid ${run.pid}); the run stops here`,
        );
    }
    return outcome === "killed";
}

// Every file of Logs/ as text, by its name: the judge reads a log by the end of its name.
function readLogs(logsDir) {
    const logs = new Map();
    for (const entry of logEntries(logsDir)) {
        if (entry.isFile()) logs.set(entry.name, readText(path.join(logsDir, entry.name)));
    }
    return logs;
}

// What the report and result.json keep for one scenario: the columns of the table, then
// what the judge said, with the failures of the flow in front. end is how the server ended.
function resultOf(scenario, judged, flowFailures, end) {
    const failures = [...flowFailures, ...judged.failures];
    const ok = judged.ok && flowFailures.length === 0;
    const fileFailed = failures.some((failure) => /^(console|log) /.test(failure));
    return {
        id: scenario.id,
        lua: end.verdict ?? "none",
        files: fileFailed ? "FAIL" : "ok",
        exit: end.forced ? "killed" : end.code,
        seconds: end.seconds,
        result: ok ? "PASS" : "FAIL",
        ok,
        failures,
        closest: judged.closest,
    };
}

// Steps 3 to 7, with the server started.
async function runStarted(ctx) {
    const { cfg, scenario, run, watch, logsDir, timings } = ctx;
    const failures = [];
    let forced = false;
    // What step 3 waited for, as the messages name it.
    const what = scenario.verdict === false ? "SERVER STARTED" : "verdict";
    const before = scenario.verdict === false ? "before SERVER STARTED" : "before the verdict";

    // 3. To the verdict.
    const wait = await waitForVerdict(ctx);
    if (wait.kind === "setup") {
        // The server did not start: it is ended, and the whole run ends with it.
        await endByKill(ctx, wait.message);
        collectArtifacts(ctx);
        throw new SetupError(wait.message);
    }
    if (wait.kind === "timeout") {
        failures.push(`no ${what} within ${timings.VERDICT_TIMEOUT_MS / 1000} s`);
        forced = await endByKill(ctx, failures[0]);
    } else if (wait.kind === "ended") {
        const { seconds, code } = watch.exitInfo;
        failures.push(`server exited after ${seconds} s with code ${code}, ${before}`);
    } else {
        // 4. The flush of the print hook.
        await settle(ctx);

        // 5. quit, then the exit. A server that stays is ended. One that ended by itself
        // cut the flush short, and the negative checks of the judge with it (P2-R20): the
        // settle gives them SETTLE_MIN_MS at the least, and nothing was flushed after.
        if (watch.exitInfo === null) {
            run.send("quit");
            if ((await watch.wait(timings.EXIT_TIMEOUT_MS)) === null) {
                forced = await endByKill(
                    ctx,
                    `no exit within ${timings.EXIT_TIMEOUT_MS / 1000} s after quit`,
                );
            }
            // The code the server ended with is its own when the harness did not kill it. A
            // server that quits well ends with 0; under --strict-exit any other code fails
            // the scenario, as a kill does.
            if (cfg.strictExit && !forced && watch.exitInfo.code !== 0) {
                failures.push(`server exited with code ${watch.exitInfo.code} after quit`);
            }
        } else {
            const { seconds, code } = watch.exitInfo;
            failures.push(`server ended on its own after ${seconds} s with code ${code}, before quit`);
        }
    }

    // 6. What the server left behind.
    const consoleText = run.text();
    const logs = readLogs(logsDir);
    const verdict = run.verdict();
    collectArtifacts(ctx);

    // 7. The judge.
    const evidence = { console: consoleText, logs, verdict, forced };
    const judged = judge(withCommon(scenario), evidence, cfg);
    const { code, seconds } = watch.exitInfo;
    return resultOf(scenario, judged, failures, { verdict, forced, code, seconds });
}

// What the output shows before the one line of a setup error (P2-R19): the scenario, the
// folder of its artifacts, and the last lines of the console text, so that a reader of
// standard output alone can tell the machine from the build. Nothing here may hide the
// error it describes. A start that threw has no run: the console is read from its files.
function setupDetails(ctx) {
    const { scenario, artifactDir, run, consoleFile, logsDir } = ctx;
    const head = `GATE3: scenario ${scenario.id}; artifacts: ${artifactDir}`;
    let tail;
    try {
        // A start that threw has no run: the console is read from its files.
        const text =
            run === null
                ? createConsoleReader(consoleFile, logsDir, ctx.cfg.port).text()
                : run.text();
        const lines = text.split("\n").map((line) => line.replace(/\r$/, ""));
        if (lines.at(-1) === "") lines.pop();
        tail = lines.slice(-CONSOLE_TAIL_LINES);
    } catch (error) {
        return [head, `GATE3: the console text could not be read: ${error.message}`];
    }
    if (tail.length === 0) return [head, "GATE3: the server wrote nothing to the console"];
    return [head, `GATE3: the last ${tail.length} lines of the console:`, ...tail];
}

// A setup error on the stream the run writes to: the lines of its details, then its one line.
function printSetupError(error, out = process.stdout) {
    for (const detail of error.details) out.write(`${detail}\n`);
    out.write(`GATE3 setup error: ${error.message}\n`);
}

// The folders of the runs that this process made. One process is one run; a script that
// exercises the flow makes several.
const runFolders = new Set();

// The folder of a run (spec 7.10): <artifactRoot>/, holding <scenario.id>/ and result.json.
// It is new: one that is already there belongs to a run that started in the same second,
// and its artifacts are not ours to replace. It is made before anything else of the
// scenario, so that the refusal touches nothing: provision cleans the logs of the cache
// dir, and the run that owns the folder may still be reading them.
function makeRunFolder(artifactRoot) {
    const runFolder = path.resolve(artifactRoot);
    if (!runFolders.has(runFolder)) {
        fs.mkdirSync(path.dirname(runFolder), { recursive: true });
        try {
            fs.mkdirSync(runFolder);
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
            throw new SetupError(`the folder of this run already exists: ${runFolder}`);
        }
        runFolders.add(runFolder);
    }
    return runFolder;
}

// The folder of a run in which nothing was started: removed again, so that a run that
// never came that far leaves nothing. A folder with the artifacts of an earlier scenario
// is not empty and stays; so does one that cannot be removed, and result.json then goes
// there, as into any folder this process made. Nothing here hides the error of provision.
function removeRunFolder(runFolder) {
    try {
        fs.rmdirSync(runFolder);
        runFolders.delete(runFolder);
    } catch {
        // It stays.
    }
}

/**
 * Spec 7.5, steps 8 to 12, for one scenario: provision, start, wait for the verdict,
 * settle, quit, collect, judge. Whatever ends the call, a server that is still alive is
 * ended first.
 * @param {object} cfg the configuration of the run, with artifactRoot
 * @param {object} scenario before withCommon
 * @param {{ start(scenario: object): object }} runner
 * @param {object} timings the five waits, in milliseconds; a key that is missing is the
 *   constant
 * @returns {Promise<object>} the result of the scenario
 * @throws {SetupError} when the server did not start, or could not be ended. Its details
 *   hold what the server wrote last.
 */
export async function runScenario(cfg, scenario, runner, timings) {
    timings = waitsOf(timings);

    // The folder of the run comes first (see makeRunFolder).
    const runFolder = makeRunFolder(cfg.artifactRoot);

    // 1. What the server needs in its cache dir.
    let provisioned;
    try {
        provisioned = provision(cfg, scenario);
    } catch (error) {
        removeRunFolder(runFolder);
        throw error;
    }
    const { consoleFile, logsDir } = provisioned;

    // Where the artifacts of the scenario go, made before anything is written in them.
    const artifactDir = path.join(runFolder, scenario.id);
    fs.mkdirSync(artifactDir, { recursive: true });

    // 2. The server. The start is inside the try as well: a start that throws at once is a
    // server that did not start, and gets the lines of the signals.
    let run = null;
    let watch = null;
    const ctx = { cfg, scenario, run, watch, consoleFile, logsDir, artifactDir, timings };
    try {
        run = runner.start(scenario);
        ctx.run = run;
        watch = createWatch(run);
        ctx.watch = watch;
        return await runStarted(ctx);
    } catch (error) {
        if (error instanceof SetupError) throw new SetupError(error.message, setupDetails(ctx));
        throw error;
    } finally {
        if (watch !== null && watch.exitInfo === null) {
            run.kill("the scenario ended while the server was alive");
        }
    }
}

/**
 * Every scenario in turn, then what the run leaves behind: result.json in the artifact
 * folder of the run, the report and the exit code (spec 7.8 and 7.10). A SetupError ends
 * the run: the scenarios that ran are reported, the verdict is INCOMPLETE, and the exit
 * code is 2.
 *
 * result.json holds `gameVersion`, the version of the game from the console of the first
 * scenario, or null when no line was found; `results`, the rows; and `setupError`, the
 * message, when a setup error stopped the run. After the verdict line the report names the
 * folder of the run in one line, `artifacts: <folder>`, when the run left one.
 * @param {object} cfg the configuration of the run, with artifactRoot
 * @param {object[]} selected the scenarios to run
 * @param {{ start(scenario: object): object }} runner
 * @param {object} timings the five waits, in milliseconds; a key that is missing is the
 *   constant
 * @param {object} out where the run writes its report: a stream with write(text), the
 *   standard output unless a test holds the text in memory
 * @returns {Promise<number>} the exit code of the command
 */
export async function runAll(cfg, selected, runner, timings, out = process.stdout) {
    const results = [];
    let setupError = null;
    for (const scenario of selected) {
        try {
            results.push(await runScenario(cfg, scenario, runner, timings));
        } catch (error) {
            if (!(error instanceof SetupError)) throw error;
            setupError = error;
            break;
        }
    }

    // result.json goes into the folder of this run, the one this process made before the
    // first start of a server. A run that never came that far leaves nothing, and a folder
    // of another run is not written in, or named.
    const hasFolder = runFolders.has(path.resolve(cfg.artifactRoot));
    if (hasFolder) {
        // The version first: a line a reader sees before the rows.
        const summary = { gameVersion: gameVersionOfRun(cfg, selected), results };
        if (setupError !== null) summary.setupError = setupError.message;
        fs.writeFileSync(
            path.join(cfg.artifactRoot, "result.json"),
            JSON.stringify(summary, null, 2) + "\n",
        );
    }
    // The table and the verdict always. A run that stopped on a setup error does not pass,
    // whatever passed before: its verdict is INCOMPLETE, and counts the scenarios not run.
    out.write(
        formatReport(
            HEADER,
            results,
            setupError === null ? null : { total: selected.length, why: "stopped on a setup error" },
        ),
    );
    // The folder of the run after the verdict line, and before the lines of a setup error:
    // so that nobody has to look for the newest folder.
    if (hasFolder) out.write(`${ARTIFACTS}${path.resolve(cfg.artifactRoot)}\n`);
    if (setupError !== null) printSetupError(setupError, out);
    return exitCode(results, setupError);
}

// The id of a run: the local time at its start.
function runId(now = new Date()) {
    const pad = (value) => String(value).padStart(2, "0");
    const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `${date}-${time}`;
}

async function main() {
    const flags = parseArgs(process.argv.slice(2));
    const selected = selectScenarios(flags.filter);
    // Listing the scenarios does not depend on the machine: it needs no configuration.
    if (flags.list) {
        for (const scenario of selected) console.log(`${scenario.id} — ${scenario.title}`);
        return 0;
    }
    const cfg = loadConfig({ flags, env: process.env, repoRoot: REPO, localConfig: readLocalConfig() });
    if (flags.check) return check(cfg, selected);

    // The artifacts of the run (spec 7.10): <artifactRoot>/<scenario.id>/ and result.json.
    const artifactRoot = path.join(cfg.repoRoot, ".tmp", "gate3", runId());
    const runCfg = { ...cfg, artifactRoot };
    return runAll(runCfg, selected, createServerRunner(runCfg));
}

// True when this file is the program (node TESTS/gate3/run.mjs). A script that imports the
// flow is not that, and gets no run.
function isEntryPoint() {
    const entry = process.argv[1];
    if (entry === undefined) return false;
    // Windows does not tell one letter case from another in the name of a file.
    const fold = (file) => {
        const real = fs.realpathSync.native(file);
        return process.platform === "win32" ? real.toLowerCase() : real;
    };
    try {
        return fold(path.resolve(entry)) === fold(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
}

if (isEntryPoint()) {
    try {
        // Not process.exit(): it can cut off the lines that are still being written.
        process.exitCode = await main();
    } catch (error) {
        if (!(error instanceof SetupError)) throw error;
        printSetupError(error);
        process.exitCode = 2;
    }
    // Fires only when something keeps this process alive after the run: a server that could
    // not be ended.
    setTimeout(() => process.exit(), EXIT_GRACE_MS).unref();
}
