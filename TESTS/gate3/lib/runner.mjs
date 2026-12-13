// The runner of the dedicated server (spec 7.7 and 7.12). One start per scenario. A run is
// what the flow of run.mjs needs of the process: what the server wrote, a way to send it a
// line, the promise of its end, and the way to end it. The harness writes only inside the
// cache dir and the artifact folder of the run, and it ends only the process it started.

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

// The three signals that the server did not start (spec 7.5), each with its message. They
// sit behind the header of the engine, so they are looked for anywhere in the text.
const SETUP_SIGNALS = [
    ["unknown option", "the server rejected an option (see server-console.txt)"],
    ["Enter new administrator password", "the server asks for an administrator password"],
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

/** The message of the first of the three signals that the console text holds, or null. */
function setupErrorOf(text) {
    for (const [signal, message] of SETUP_SIGNALS) {
        if (text.includes(signal)) return message;
    }
    return null;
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
 */
export function createConsoleReader(consoleFile, logsDir) {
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
            return setupErrorOf(text());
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
 * @property {(reason: string) => void} kill taskkill /PID <pid> /T /F, for the pid it started
 */

/**
 * The runner of the dedicated server.
 * @param {object} cfg the configuration of the run, with one field more than loadConfig
 *   gives: artifactRoot, the folder of this run under .tmp/gate3. The standard output and
 *   error of the process go to <artifactRoot>/<scenario.id>/java-output.log.
 * @returns {{ start(scenario: object): Run }}
 */
export function createServerRunner(cfg) {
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
            const output = fs.createWriteStream(outputFile);

            // New for every start: on a cache dir without an administrator, the server
            // would stop and ask for one.
            const password = randomBytes(9).toString("base64url");
            const args = [
                ...JAVA_BEFORE,
                ...cfg.javaArgs,
                ...JAVA_AFTER,
                ...serverArgs(cfg, password),
            ];
            let child;
            try {
                child = spawn(javaExe, args, {
                    cwd: cfg.pzHome,
                    stdio: ["pipe", "pipe", "pipe"],
                    windowsHide: true,
                });
            } catch (error) {
                output.end();
                throw new SetupError(`the server could not be started: ${error.message}`);
            }

            const startedAt = performance.now();
            let exited = false;
            let spawnError = null;
            // The lines of the harness and the output of the process, in java-output.log.
            const write = (chunk) => {
                if (output.writable) output.write(chunk);
            };
            const note = (line) => write(`${line}\n`);

            // Drained whatever becomes of the file: a process that nobody reads stops when
            // its pipe is full.
            child.stdout.on("data", write);
            child.stderr.on("data", write);
            output.on("error", (error) => {
                console.error(`GATE3: cannot write ${outputFile}: ${error.message}`);
            });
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
                // close is the event that always comes: after exit, and after error too.
                child.once("close", (code) => {
                    exited = true;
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

            const reader = createConsoleReader(consoleFile, logsDir);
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
                    // A process that ended is left alone: its pid may be another's by now.
                    if (exited || child.pid === undefined) return;
                    note(`[gate3] kill: ${reason}`);
                    const result = spawnSync(TASKKILL, ["/PID", String(child.pid), "/T", "/F"], {
                        windowsHide: true,
                        encoding: "utf8",
                    });
                    const failure =
                        result.error?.message ??
                        (result.status === 0 ? null : `exit ${result.status}`);
                    if (failure !== null) {
                        console.error(
                            `GATE3: taskkill /PID ${child.pid} /T /F failed (${failure}); ` +
                                "the server may still be alive",
                        );
                    }
                },
            };
        },
    };
}
