// The runner of the dedicated server (spec 7.7 and 7.12). One start per scenario. A run is
// what the flow of run.mjs needs of the process: what the server wrote, a way to send it a
// line, the promise of its end, and the way to end it. The harness writes only inside the
// cache dir and the artifact folder of the run, and it ends only the process it started.
// It never leaves that process behind: an interrupted or ending harness kills it first.

import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SetupError } from "./config.mjs";
import { createTailReader } from "./reader.mjs";

// The Java options around cfg.javaArgs, as the plan gives them (spec 7.7). The working
// directory is pzHome: the library path and the classpath are relative to it.
const JAVA_BEFORE = ["-Dzomboid.steam=1", "-Dzomboid.znetlog=1"];
const JAVA_AFTER = [
    "-Djava.library.path=./win64/;./",
    "-cp",
    ".;projectzomboid.jar",
    "zombie.network.GameServer",
];

// taskkill is in System32, whether or not PATH says so.
const TASKKILL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");

// taskkill /PID <pid> /T /F: the process and its children. Says why it did not end them (the
// message of Node, or the exit code of taskkill), or null when it did.
function taskkillTree(pid) {
    const result = spawnSync(TASKKILL, ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        encoding: "utf8",
    });
    return result.error?.message ?? (result.status === 0 ? null : `exit ${result.status}`);
}

// What taskkill says when there is no process with the pid any more: its exit code, 128, as
// taskkillTree gives it. The server ended by itself in the instant before the kill.
const TASKKILL_NOT_FOUND = "exit 128";

// The exit code of a process that was interrupted: 128 + SIGINT.
const INTERRUPTED_EXIT_CODE = 130;

// The signals that interrupt the harness. Each needs a listener for as long as a server
// runs: a signal that nobody listens for ends Node at once, without the kill, and the server
// stays alive on its two ports. On Windows, where Gate 3 runs, SIGBREAK is Ctrl+Break and
// SIGHUP the closing of the console window (Windows ends Node about ten seconds after it;
// the listener runs before that); SIGTERM is never sent there.
const INTERRUPT_SIGNALS = ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"];

// Four of the five signals that the server did not start (spec 7.5), each with its message,
// in the order in which they win: of the rows the text holds, the first gives the message.
// They sit behind the header of the engine, so they are looked for anywhere in the text.
//
// The third row is a port the server could not take: another server on it, or two runs at
// once. The process stays alive after the line. Only the substring is matched. The message
// is a function of the port of the run, so that it names the two ports to check.
//
// The third row stands before the fourth because it is the more specific one. A port the
// server could not take is thrown in GameServer.main, so the text holds both. Seen on
// 2026-12-20 with game 42.23.0: about 90 seconds after the start of the server, the world
// being loaded before the network, `UdpEngine.<init>` throws (`UdpEngine.java:76`; the
// console of the build names 79), from `GameServer.startServer` (`GameServer.java:1519`; the
// console names 1558), reached from `GameServer.main`. The console holds the anchor of the
// fourth row, and the exception under it.
//
// The fourth row is anchored on the logger that threw: a clean start has a dozen lines that
// end in `Exception thrown` too, from other loggers, over a stack trace that names
// GameServer.main. The fourth signal of the spec, a process that ends before any line of ZUL
// or of the test mod, is in run.mjs: it needs the state of the process.
const SETUP_SIGNALS = [
    ["unknown option", "the server rejected an option (see server-console.txt)"],
    ["Enter new administrator password", "the server asks for an administrator password"],
    [
        "Connection Startup Failed",
        (port) =>
            `the server could not take its ports ${port} and ${port + 1} ` +
            "(Connection Startup Failed): is another server running?",
    ],
    ["GameServer.main> Exception thrown", "the server threw in main (see server-console.txt)"],
];

// The verdict line of the suite. The word ends at its last letter: the copy of the DebugLog
// file ends the line with a period.
const VERDICT_WORD = /\[ZUL_TEST\] VERDICT (\w+)/g;

/**
 * The options of the server after its entry class (spec 7.1 and 7.7). -cachedir takes an
 * equals sign, every other option its value in the next token. The two ports differ.
 * @param {object} cfg
 * @param {string} password the administrator password, new for every start
 * @returns {string[]}
 */
export function serverArgs(cfg, password) {
    return [
        `-cachedir=${cfg.cacheDir}`,
        "-servername",
        cfg.serverName,
        "-port",
        String(cfg.port),
        "-udpport",
        String(cfg.port + 1),
        "-adminusername",
        cfg.adminUser,
        "-adminpassword",
        password,
    ];
}

/**
 * The message of the first row of SETUP_SIGNALS that the console text holds, or null when
 * it holds none. When the text holds both the anchor of a throw in main and the signal of a
 * port the server could not take, the port gives the message. Its message names the two
 * ports of the run.
 * @param {string} text what the server wrote so far
 * @param {number} port the port of the run; the game port is one higher
 * @returns {string | null}
 */
export function setupErrorOf(text, port) {
    for (const [signal, message] of SETUP_SIGNALS) {
        if (!text.includes(signal)) continue;
        return typeof message === "function" ? message(port) : message;
    }
    return null;
}

/**
 * The administrator password of a start: sixteen characters of hex. Hex has no dash, so
 * the value can never look like an option in the token after -adminpassword (serverArgs).
 * @returns {string}
 */
export function newPassword() {
    return randomBytes(8).toString("hex");
}

/** The word of the last `[ZUL_TEST] VERDICT <word>` of the console text: PASS, FAIL, SKIP. */
function verdictOf(text) {
    let verdict = null;
    for (const match of text.matchAll(VERDICT_WORD)) verdict = match[1];
    return verdict;
}

// The name of the newest file of Logs/ whose name contains _DebugLog: the one written last,
// then the last by name. Null while there is none.
function newestDebugLog(logsDir) {
    let names;
    try {
        names = fs.readdirSync(logsDir);
    } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
    }
    let newest = null;
    let newestTime = -Infinity;
    for (const name of names) {
        if (!name.includes("_DebugLog")) continue;
        let time;
        try {
            time = fs.statSync(path.join(logsDir, name)).mtimeMs;
        } catch (error) {
            // Removed between the two calls, as a log that was rolled over: not the newest.
            if (error.code === "ENOENT") continue;
            throw error;
        }
        if (newest === null || time > newestTime || (time === newestTime && name > newest)) {
            newest = name;
            newestTime = time;
        }
    }
    return newest;
}

/**
 * What the server wrote, as the flow and the judge read it (spec 7.8): the console file,
 * then the newest file of Logs/ whose name contains _DebugLog, which repeats the lines of
 * the console with a timestamp. These are the three members of a run that read: text(),
 * setupError() and verdict(). Each call to text() adds what was written since the last one.
 * @param {string} consoleFile <cacheDir>/server-console.txt
 * @param {string} logsDir <cacheDir>/Logs
 * @param {number} port the port of the run, for the message of the port signal
 */
export function createConsoleReader(consoleFile, logsDir, port) {
    const consoleReader = createTailReader(consoleFile);
    // One reader per file. The newest DebugLog file can change; a file that is read again
    // from its start would put every line in the text twice.
    const debugReaders = new Map();
    let consoleText = "";
    let debugText = "";

    function text() {
        consoleText += consoleReader.read();
        const newest = newestDebugLog(logsDir);
        if (newest !== null) {
            let reader = debugReaders.get(newest);
            if (reader === undefined) {
                reader = createTailReader(path.join(logsDir, newest));
                debugReaders.set(newest, reader);
            }
            debugText += reader.read();
        }
        return consoleText + debugText;
    }

    return {
        text,
        setupError() {
            return setupErrorOf(text(), port);
        },
        verdict() {
            return verdictOf(text());
        },
    };
}

/**
 * A run: the server of one scenario, as the flow sees it.
 * @typedef {object} Run
 * @property {number | null} pid of the process; null when it could not be started
 * @property {() => string} text the console file, then the DebugLog copy
 * @property {() => string | null} setupError the first signal that the server did not start
 * @property {() => string | null} verdict the word of the last VERDICT line: PASS, FAIL, SKIP
 * @property {(line: string) => void} send a line to the standard input of the server
 * @property {Promise<{ code: number | null, seconds: number }>} exit the end of the process
 * @property {(reason: string) => KillOutcome} kill taskkill /PID <pid> /T /F, for the pid it
 *   started. Says what happened: killed when taskkill ended it, and again for every later
 *   kill until the exit of the process is heard of; ended when there was nothing to end, the
 *   process having been seen to end before or being gone when taskkill looked; failed when
 *   the server may still be alive, which the error stream says too
 */

/**
 * What came of a kill.
 * @typedef {object} KillOutcome
 * @property {"killed" | "ended" | "failed"} outcome
 * @property {string | null} failure why taskkill failed, when the outcome is failed
 */

/**
 * The runner of the dedicated server.
 * @param {object} cfg the configuration of the run, with one field more than loadConfig
 *   gives: artifactRoot, the folder of this run under .tmp/gate3. The standard output and
 *   error of the process go to <artifactRoot>/<scenario.id>/java-output.log.
 * @param {object} host the process the harness runs in. The runner listens on it for the
 *   signals that can interrupt the harness, SIGINT, SIGTERM, SIGBREAK and SIGHUP
 *   (INTERRUPT_SIGNALS), and for exit, and ends it with 130 once the kill of an interrupt
 *   is done. Each signal needs its listener: a signal that nobody listens for ends the host
 *   at once, without the kill, and the server stays alive. A test passes an object of its
 *   own, and simulates an interrupt without ending the test runner.
 * @param {(file: string, args: string[], options: object) => object} launch how the server
 *   is started: spawn, unless a test puts a process of its own in the place of the server
 * @param {(pid: number) => string | null} endTree how the process tree is ended once the
 *   server has to go: taskkill, unless a test makes it succeed or fail without touching a
 *   process. It gives why it failed, or null when it ended the process; `exit 128`, that
 *   there was no process with the pid.
 * @returns {{ start(scenario: object): Run }}
 */
export function createServerRunner(cfg, host = process, launch = spawn, endTree = taskkillTree) {
    const javaExe = path.join(cfg.pzHome, "jre64", "bin", "java.exe");
    // Where the engine writes without -gui and without -coop (spec 7.1): the two paths that
    // provision hands back.
    const consoleFile = path.join(cfg.cacheDir, "server-console.txt");
    const logsDir = path.join(cfg.cacheDir, "Logs");

    return {
        start(scenario) {
            // The flow of run.mjs made the folder before it came here. A runner that is
            // used on its own makes it too.
            const artifactDir = path.join(cfg.artifactRoot, scenario.id);
            fs.mkdirSync(artifactDir, { recursive: true });
            const outputFile = path.join(artifactDir, "java-output.log");

            // New for every start: on a cache dir without an administrator, the server
            // would stop and ask for one.
            const password = newPassword();
            const args = [
                ...JAVA_BEFORE,
                // Where the Java machine writes its report when it crashes; %p is the pid.
                // Without the option that is the working folder of the process, which is the
                // game folder here: with it the report is a file of the cache dir, as
                // everything else a run writes.
                `-XX:ErrorFile=${path.join(cfg.cacheDir, "hs_err_pid%p.log")}`,
                ...cfg.javaArgs,
                ...JAVA_AFTER,
                ...serverArgs(cfg, password),
            ];
            let child;
            try {
                child = launch(javaExe, args, {
                    cwd: cfg.pzHome,
                    stdio: ["pipe", "pipe", "pipe"],
                    windowsHide: true,
                });
            } catch (error) {
                // Thrown at once, and not as the error event of a process that never was: an
                // option that Node refuses, a path that is not a string. Nothing is left open
                // for a server that does not exist, java-output.log not opened.
                throw new SetupError(`the server could not be started: ${error.message}`);
            }

            // The lines of the harness and the output of the process, in java-output.log.
            // Its listener comes with the file: a stream nobody listens to ends the harness
            // when it fails.
            const output = fs.createWriteStream(outputFile);
            output.on("error", (error) => {
                console.error(`GATE3: cannot write ${outputFile}: ${error.message}`);
            });
            const startedAt = performance.now();
            let exited = false;
            let spawnError = null;
            const write = (chunk) => {
                if (output.writable) output.write(chunk);
            };
            const note = (line) => write(`${line}\n`);

            // Drained whatever becomes of the file: a process that nobody reads stops when
            // its pipe is full.
            child.stdout.on("data", write);
            child.stderr.on("data", write);
            // A line sent to a process that ended a moment before (EPIPE): the wait for the
            // exit comes next, and says so.
            child.stdin.on("error", () => {});

            child.on("error", (error) => {
                if (child.pid !== undefined) {
                    // Not the start: the process is there, and is not to be given up on.
                    note(`[gate3] error: ${error.message}`);
                    return;
                }
                // The process was not started, by a java.exe that is not there or not ours to
                // run. close comes after this one.
                exited = true;
                spawnError = error.message;
                note(`[gate3] not started: ${spawnError}`);
            });
            child.once("exit", (code) => {
                exited = true;
                note(`[gate3] exit ${code}`);
            });
            const exit = new Promise((resolve) => {
                // close is the event that always comes: after exit, and after error too. It
                // is the end of the run: nothing listens for the host any more.
                child.once("close", (code) => {
                    exited = true;
                    stopListening();
                    output.end();
                    const seconds = Math.round((performance.now() - startedAt) / 1000);
                    resolve({ code: spawnError === null ? code : null, seconds });
                });
            });
            if (child.pid !== undefined) {
                // The command as it ran, without the password.
                const shown = args.map((arg, i) =>
                    args[i - 1] === "-adminpassword" ? "<not logged>" : arg,
                );
                note(`[gate3] command: ${[javaExe, ...shown].join(" ")}`);
                note(`[gate3] pid ${child.pid}`);
            }

            // The process is there and was not seen to end: its exit event, the error of a
            // start that failed, or the closing of its streams said so.
            const isAlive = () => !exited && child.pid !== undefined;

            // The kill that taskkill did, for as long as the exit of the process is not heard
            // of. taskkill returns before that, and till then the process is alive as far as
            // isAlive knows: a kill asked for again in that moment is the same kill, and is
            // answered as it was. taskkill does not run twice on one process.
            let killed = null;

            // Ends the process tree, and says what happened. A process that was seen to end
            // is left alone, its pid may be another's by now; so is one that was killed
            // before, till its exit is heard of. One that taskkill does not find ended by
            // itself in the instant before: nothing was to end. taskkill runs and returns
            // before anything else happens, which is what the listeners below need.
            const end = (reason) => {
                if (!isAlive()) return { outcome: "ended", failure: null };
                if (killed !== null) return killed;
                note(`[gate3] kill: ${reason}`);
                const failure = endTree(child.pid);
                if (failure !== null) note(`[gate3] kill failed: ${failure}`);
                if (failure === TASKKILL_NOT_FOUND) return { outcome: "ended", failure: null };
                killed = failure === null ? { outcome: "killed", failure: null } : null;
                return killed ?? { outcome: "failed", failure };
            };

            // What the harness says of a kill on the error stream: one line, or nothing when
            // there was nothing to end. A kill that failed does not say "killed": the server
            // may still be alive, and failure says why.
            const lineOfKill = (what, { outcome, failure }) => {
                if (outcome === "ended") return null;
                if (outcome === "killed") {
                    return `${what}: killed the server of ${scenario.id} (pid ${child.pid})`;
                }
                return (
                    `${what}: could not end the server of ${scenario.id} (pid ${child.pid}); ` +
                    `it may still be alive (taskkill: ${failure})`
                );
            };

            // No server left behind. The server has no console of its own, so Ctrl+C does
            // not reach it; and when the harness ends on an error of its own, no finally
            // runs. So the server is killed where the host says so: on a signal that
            // interrupts the harness, every one of INTERRUPT_SIGNALS, and on the exit of the
            // host, which is also how an uncaught exception ends it (no listener for that
            // one: it changes what Node does with the error). Everything here is
            // synchronous, as an exit listener has to be.
            const onInterrupt = (signal) => {
                const kill = end(`the harness was interrupted by ${signal}`);
                const line = lineOfKill(`GATE3: ${signal}`, kill);
                console.error(line ?? `GATE3: ${signal}: no server was running`);
                // The kill is done: nothing is left for the exit of the host to do.
                stopListening();
                host.exit(INTERRUPTED_EXIT_CODE);
            };
            // One listener per signal, the same for all but its name; each is kept, to be
            // removed again.
            const onSignal = new Map(
                INTERRUPT_SIGNALS.map((signal) => [signal, () => onInterrupt(signal)]),
            );
            const onHostExit = () => {
                const line = lineOfKill("GATE3: the harness exited", end("the harness exited"));
                if (line !== null) console.error(line);
            };
            const stopListening = () => {
                for (const [signal, listener] of onSignal) {
                    host.removeListener(signal, listener);
                }
                host.removeListener("exit", onHostExit);
            };
            for (const [signal, listener] of onSignal) host.on(signal, listener);
            host.on("exit", onHostExit);

            const reader = createConsoleReader(consoleFile, logsDir, cfg.port);
            return {
                pid: child.pid ?? null,
                text: reader.text,
                setupError() {
                    // A process that could not be started left no console text to read.
                    if (spawnError !== null) {
                        return `the server could not be started: ${spawnError}`;
                    }
                    return reader.setupError();
                },
                verdict: reader.verdict,
                send(line) {
                    if (exited) return;
                    child.stdin.write(`${line}\n`);
                },
                exit,
                kill(reason) {
                    const killed = end(reason);
                    // A kill of the flow that failed says so itself: nobody else would.
                    if (killed.outcome === "failed") console.error(lineOfKill("GATE3", killed));
                    return killed;
                },
            };
        },
    };
}
