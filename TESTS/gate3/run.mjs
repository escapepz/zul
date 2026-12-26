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

const GATE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(GATE_DIR, "..", "..");
const LOCAL_CONFIG = path.join(GATE_DIR, "local.config.json");

const VERDICT_TIMEOUT_MS = 300_000;
const SETTLE_MIN_MS = 15_000;
const SETTLE_MAX_MS = 45_000;
const EXIT_TIMEOUT_MS = 60_000;
const POLL_MS = 500;
const TIMINGS = { VERDICT_TIMEOUT_MS, SETTLE_MIN_MS, SETTLE_MAX_MS, EXIT_TIMEOUT_MS, POLL_MS };

// GameServer.startServer prints this line (GameServer.java:1520 of 42.23.0) and fires
// OnServerStarted after it (:1543). A scenario that prints no verdict waits for the line.
const SERVER_STARTED = "*** SERVER STARTED ****";

const MOD_LINE = /\[zul/i;
const NOT_STARTED_CAUSE = "the usual cause is Steam mode without the Steam client";

const CONSOLE_TAIL_LINES = 15;

// The version of the game, as the engine prints it behind the header of its General logger,
// in line 2 of the console of every real run of 42.23.0:
// `LOG  : General      f:0 st:103,833,513> version=42.23.0 <build> integrity=pending ...`.
// A line of Lua that prints `version=` has something else behind the header, so it does not match.
const GAME_VERSION = /st:[\d,]+> version=(\S+)/;

const ARTIFACTS = "artifacts: ";

const HEADER = "scenario  Lua verdict  files  exit  seconds  result";

// A server that could not be ended keeps this process alive by its pipes. Once the run is
// reported, the harness does not wait for it.
const EXIT_GRACE_MS = 1000;

function selectScenarios(filter) {
    if (filter.length === 0) return SCENARIOS;
    return filter.map((id) => {
        const scenario = findScenario(id);
        if (scenario === undefined) throw new SetupError(`unknown scenario: ${id}`);
        return scenario;
    });
}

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

function line(label, text) {
    console.log(`  ${label.padEnd(13)}${text}`);
}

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

function waitsOf(timings) {
    const waits = {};
    for (const key of Object.keys(TIMINGS)) {
        const value = timings?.[key];
        waits[key] = Number.isFinite(value) ? value : TIMINGS[key];
    }
    return waits;
}

// exitInfo is set as run.exit resolves: a timer that ends first would miss an end in that instant.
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
    run.exit.then(
        (info) => {
            watch.exitInfo = info;
        },
        () => {},
    );
    return watch;
}

function isUp(scenario, run) {
    if (scenario.verdict === false) return run.text().includes(SERVER_STARTED);
    return run.verdict() !== null;
}

async function waitForVerdict(ctx) {
    const { run, watch, timings } = ctx;
    const deadline = performance.now() + timings.VERDICT_TIMEOUT_MS;
    for (;;) {
        const setupError = run.setupError();
        if (setupError !== null) return { kind: "setup", message: setupError };
        if (isUp(ctx.scenario, run)) return { kind: "up" };
        if (watch.exitInfo !== null) {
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

function logEntries(logsDir) {
    try {
        return fs.readdirSync(logsDir, { withFileTypes: true });
    } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
    }
}

function readText(file) {
    try {
        return fs.readFileSync(file, "utf8");
    } catch (error) {
        if (error.code === "ENOENT") return "";
        throw error;
    }
}

function gameVersionOfRun(cfg, selected) {
    const [first] = selected;
    if (first === undefined) return null;
    const consoleText = readText(path.resolve(cfg.artifactRoot, first.id, "server-console.txt"));
    const match = GAME_VERSION.exec(consoleText);
    return match === null ? null : match[1];
}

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

function readLogs(logsDir) {
    const logs = new Map();
    for (const entry of logEntries(logsDir)) {
        if (entry.isFile()) logs.set(entry.name, readText(path.join(logsDir, entry.name)));
    }
    return logs;
}

/** @returns {import("./lib/report.mjs").Result} */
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

async function runStarted(ctx) {
    const { cfg, scenario, run, watch, logsDir, timings } = ctx;
    const failures = [];
    let forced = false;
    const what = scenario.verdict === false ? "SERVER STARTED" : "verdict";
    const before = scenario.verdict === false ? "before SERVER STARTED" : "before the verdict";

    const wait = await waitForVerdict(ctx);
    if (wait.kind === "setup") {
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
        await settle(ctx);

        if (watch.exitInfo === null) {
            run.send("quit");
            if ((await watch.wait(timings.EXIT_TIMEOUT_MS)) === null) {
                forced = await endByKill(
                    ctx,
                    `no exit within ${timings.EXIT_TIMEOUT_MS / 1000} s after quit`,
                );
            }
            // A server that quits well ends with 0 (seen in every real run of 42.23.0 so far).
            if (cfg.strictExit && !forced && watch.exitInfo.code !== 0) {
                failures.push(`server exited with code ${watch.exitInfo.code} after quit`);
            }
        } else {
            const { seconds, code } = watch.exitInfo;
            failures.push(`server ended on its own after ${seconds} s with code ${code}, before quit`);
        }
    }

    const consoleText = run.text();
    const logs = readLogs(logsDir);
    const verdict = run.verdict();
    collectArtifacts(ctx);

    const evidence = { console: consoleText, logs, verdict, forced };
    const judged = judge(withCommon(scenario), evidence, cfg);
    const { code, seconds } = watch.exitInfo;
    return resultOf(scenario, judged, failures, { verdict, forced, code, seconds });
}

function setupDetails(ctx) {
    const { scenario, artifactDir, run, consoleFile, logsDir } = ctx;
    const head = `GATE3: scenario ${scenario.id}; artifacts: ${artifactDir}`;
    let tail;
    try {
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

function printSetupError(error, out = process.stdout) {
    for (const detail of error.details) out.write(`${detail}\n`);
    out.write(`GATE3 setup error: ${error.message}\n`);
}

const runFolders = new Set();

// Made before provision, so that a refusal touches nothing: provision cleans the cache dir.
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

function removeRunFolder(runFolder) {
    try {
        fs.rmdirSync(runFolder);
        runFolders.delete(runFolder);
    } catch {}
}

/**
 * One scenario, in order: provision, start, wait for the verdict, settle, quit, collect, judge.
 * Whatever ends the call, a server that is still alive is ended first.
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

    const runFolder = makeRunFolder(cfg.artifactRoot);

    let provisioned;
    try {
        provisioned = provision(cfg, scenario);
    } catch (error) {
        removeRunFolder(runFolder);
        throw error;
    }
    const { consoleFile, logsDir } = provisioned;

    const artifactDir = path.join(runFolder, scenario.id);
    fs.mkdirSync(artifactDir, { recursive: true });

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
 * folder of the run, the report and the exit code. A SetupError ends the run: the scenarios
 * that ran are reported, the verdict is INCOMPLETE, and the exit code is 2.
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

    const hasFolder = runFolders.has(path.resolve(cfg.artifactRoot));
    if (hasFolder) {
        const summary = { gameVersion: gameVersionOfRun(cfg, selected), results };
        if (setupError !== null) summary.setupError = setupError.message;
        fs.writeFileSync(
            path.join(cfg.artifactRoot, "result.json"),
            JSON.stringify(summary, null, 2) + "\n",
        );
    }
    out.write(
        formatReport(
            HEADER,
            results,
            setupError === null ? null : { total: selected.length, why: "stopped on a setup error" },
        ),
    );
    if (hasFolder) out.write(`${ARTIFACTS}${path.resolve(cfg.artifactRoot)}\n`);
    if (setupError !== null) printSetupError(setupError, out);
    return exitCode(results, setupError);
}

function runId(now = new Date()) {
    const pad = (value) => String(value).padStart(2, "0");
    const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `${date}-${time}`;
}

async function main() {
    const flags = parseArgs(process.argv.slice(2));
    const selected = selectScenarios(flags.filter);
    if (flags.list) {
        for (const scenario of selected) console.log(`${scenario.id} — ${scenario.title}`);
        return 0;
    }
    const cfg = loadConfig({ flags, env: process.env, repoRoot: REPO, localConfig: readLocalConfig() });
    if (flags.check) return check(cfg, selected);

    const artifactRoot = path.join(cfg.repoRoot, ".tmp", "gate3", runId());
    const runCfg = { ...cfg, artifactRoot };
    return runAll(runCfg, selected, createServerRunner(runCfg));
}

function isEntryPoint() {
    const entry = process.argv[1];
    if (entry === undefined) return false;
    try {
        const entryPath = fs.realpathSync.native(path.resolve(entry));
        return entryPath === fs.realpathSync.native(fileURLToPath(import.meta.url));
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
    setTimeout(() => process.exit(), EXIT_GRACE_MS).unref();
}
