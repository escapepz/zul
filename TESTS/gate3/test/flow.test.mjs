import { after, test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SetupError } from "../lib/config.mjs";
import { MARKER } from "../lib/provision.mjs";
import { createConsoleReader, createServerRunner } from "../lib/runner.mjs";
import { runAll, runScenario } from "../run.mjs";

// The flow of a scenario, on every path a real run has not taken yet, with a server that is
// not one. Nothing here needs the game or the build: the game folder of a test holds the two
// empty files provision looks for, and the mods come from a source tree of the test.
//
// Two tests end processes: the last two, on the kill. What they end is a Node child of the
// test started with -e, in the place of the server.

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(TEST_DIR, "..", "..", "..", ".tmp", "gate3", "unit");
const RUNNER_URL = pathToFileURL(path.join(TEST_DIR, "..", "lib", "runner.mjs")).href;
const HEADER = "scenario  Lua verdict  files  exit  seconds  result";
// The verdict of a run that stopped on a setup error: not PASS, whatever passed before. The
// third number is how many scenarios have no result.
const INCOMPLETE = (passed, total, notRun) =>
    `GATE3 VERDICT: INCOMPLETE (passed ${passed} of ${total}; ${notRun} not run: ` +
    "stopped on a setup error)";

// The waits of a test, in milliseconds.
const FAST = { VERDICT_TIMEOUT_MS: 300, SETTLE_MIN_MS: 10, SETTLE_MAX_MS: 60, EXIT_TIMEOUT_MS: 60, POLL_MS: 5 };
// What a measured wait may run over: the timers of a machine that is busy.
const SLACK = 300;

// The timer of the fake server: the one the file loaded with. A test that replaces the global
// setTimeout to see what the flow asks to wait (captureWaits) does not see the timers of the
// fake with it.
const setTimer = setTimeout;

let count = 0;

function write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
}

// What the flow needs of the machine, all of it in a scratch folder: a game folder with
// the two files provision looks for and nothing of the game, a source tree with the four
// mod folders it mirrors, a cache dir and the folder of the run. The build is not read
// either: fromSource takes the mods from the tree.
function world(t) {
    const dir = path.join(TMP, `flow-${process.pid}-${++count}`);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const pzHome = path.join(dir, "game");
    const repoRoot = path.join(dir, "repo");
    write(path.join(pzHome, "jre64", "bin", "java.exe"), "");
    write(path.join(pzHome, "projectzomboid.jar"), "");
    for (const mod of ["zul", "zul2", "zul_test", "zul_test_dep"]) {
        write(path.join(repoRoot, mod, "42", "mod.info"), `id=${mod}\n`);
    }
    return {
        dir,
        cfg: {
            pzHome,
            repoRoot,
            cacheDir: path.join(dir, "cache"),
            artifactRoot: path.join(dir, "run"),
            fromSource: true,
            fresh: false,
            strictExit: false,
            port: 16300,
            serverName: "zul_gate3",
            adminUser: "admin",
            javaArgs: [],
        },
    };
}

// Where the flow writes its report in a test: a stream that keeps the text.
function sink() {
    return {
        text: "",
        write(chunk) {
            this.text += String(chunk);
            return true;
        },
    };
}

// What the runner writes on the error stream, while the test lasts. (console.error is
// replaced, not process.stdout.write: under node --test the test runner reports through
// that one too, a little after each test.)
function captureErrors(t) {
    const lines = [];
    t.mock.method(console, "error", (...args) => {
        lines.push(...args.map(String));
    });
    return lines;
}

// What the flow asks to wait while the test lasts: the delay of every timer the flow starts,
// in milliseconds. setTimeout is replaced on the global object: the flow of run.mjs looks it
// up there at every wait. The timers of the fake server are not among them (setTimer).
function captureWaits(t) {
    const delays = [];
    t.mock.method(globalThis, "setTimeout", (callback, ms) => {
        delays.push(ms);
        return setTimer(callback, ms);
    });
    return delays;
}

// Lines as the engine prints them.
const LUA = "LOG  : Lua          f:0 st:187,790,844> ";
const NOISE = [
    "LOG  : General      f:0 st:187,690,996> version=42.22.2 <build> integrity=pending demo=false",
    "ERROR: General      f:0 st:187,768,682> AdvancedAnimator$1.visitFileFailed> Exception thrown",
    "\t\tzombie.network.GameServer.main(GameServer.java:816)",
];
// The first line of ZUL or of the test mod of a real start.
const MOD_LINE =
    "LOG  : Lua          f:0 st:187,774,736> [zul_test] load-time print (global print during shared/ file load)";
const RAW = '[ZUL_TEST] RAW side=server GlobalLogLevel=3 PrintHookMode=2 IncludeMods="" ExcludeMods=""';
const STARTED = "LOG  : Network      f:0 st:187,790,832> *** SERVER STARTED ****";
const ZUL_LOG = "26-12-14_06-00-00_ZUL.txt";
const ZUL_LINE = "[SERVER] [INFO] ZUL Framework initialized with sandbox settings\n";
const PRINTS_LOG = "26-12-14_06-00-00_ZUL_Prints.txt";

// The end of the console of a server whose two ports another process held: the last seven
// lines of the console file of the run of 2026-12-20 20:32, game 42.23.0. About 90 seconds
// after the start of the server, the world being loaded before the network, the ports are
// taken and `UdpEngine.<init>` throws, in GameServer.main: the anchor of the throw, then the
// exception of the port under it, with its stack trace.
const PORT_FAILURE = [
    "LOG  : Network      f:0 st:131,368,998> Initialising RakNet...",
    "ERROR: General      f:0 st:131,369,103> GameServer.main> Exception thrown",
    "\tjava.net.ConnectException: Connection Startup Failed. Code: 5 " +
        "at UdpEngine.<init>(UdpEngine.java:79). Message: ",
    "\tStack trace:",
    "\t\tzombie.core.raknet.UdpEngine.<init>(UdpEngine.java:79)",
    "\t\tzombie.network.GameServer.startServer(GameServer.java:1558)",
    "\t\tzombie.network.GameServer.main(GameServer.java:877)",
];

// The four console signals of a server that does not start, and their messages; in the order
// in which they win. The anchor and the line of the port are two lines of PORT_FAILURE.
const SIGNALS = [
    [
        "LOG  : General      f:0 st:187,690,858> Error: unknown option '-nope'",
        "the server rejected an option (see server-console.txt)",
    ],
    ["Enter new administrator password:", "the server asks for an administrator password"],
    [
        PORT_FAILURE[2],
        "the server could not take its ports 16300 and 16301 (Connection Startup Failed): " +
            "is another server running?",
    ],
    [PORT_FAILURE[1], "the server threw in main (see server-console.txt)"],
];

// A server that behaves: the noise, a line of the test mod, the RAW line, the verdict of
// the suite, and the log of ZUL. Everything else is this, with a difference.
const GOOD = { console: [...NOISE, MOD_LINE, LUA + RAW], logs: { [ZUL_LOG]: ZUL_LINE }, verdict: "PASS" };
const plan = (over = {}) => ({ ...GOOD, ...over });

function scenario(id, over = {}) {
    return {
        id,
        title: `the scenario ${id} of the unit test`,
        mods: ["zul2", "zul_test", "zul_test_dep"],
        sandbox: { GlobalLogLevel: 3, PrintHookMode: 2, IncludeMods: "", ExcludeMods: "" },
        verdict: true,
        settle: null,
        expect: { console: { has: [], lacks: [] }, logs: {} },
        ...over,
    };
}

// A server of the unit test. There is no process: the lines of a plan go into the console
// file and the log files on timers, and its exit, send and kill do what the plan says. What
// it reads is the real text layer, on the files provision left.
//
// A plan, in milliseconds after the start of the server (a time the plan does not give is
// the start itself):
// - console: its lines, at bootMs. logs: a file of Logs/ by its name: its text, at bootMs.
// - verdict: the word of a VERDICT line, at verdictMs.
// - more: { at, line } for the console, { at, name, line } for a log.
// - end: { at, code }: it ends by itself.
// - onQuit: "ignore" keeps it alive after quit. quitCode: the code it ends with after quit
//   (0).
// - onKill: "survive" is a kill that failed and a server that stays alive; "failed" is a
//   kill that failed and a server that ends by itself after all, with the code 3; "gone"
//   makes it a process that was seen to end just before the kill.
// - endWhenSeen: { text, code }: it ends the moment a read of text() returns that text, as
//   a server that dies in the instant the flow looks at it.
class FakeServer {
    constructor(plan, cfg) {
        this.plan = plan;
        this.consoleFile = path.join(cfg.cacheDir, "server-console.txt");
        this.logsDir = path.join(cfg.cacheDir, "Logs");
        this.reader = createConsoleReader(this.consoleFile, this.logsDir, cfg.port);
        this.sends = [];
        this.kills = [];
        this.written = [];
        this.timers = new Set();
        this.ended = false;
        this.startedAt = performance.now();
        this.resolveExit = () => {};
        this.run = {
            pid: 4242,
            text: () => this.read(),
            setupError: () => this.reader.setupError(),
            verdict: () => this.reader.verdict(),
            send: (line) => this.send(line),
            exit: new Promise((resolve) => {
                this.resolveExit = resolve;
            }),
            kill: (reason) => this.kill(reason),
        };
        // Now, or at a number of milliseconds: a time the plan does not give is the start.
        const when = (ms, action) => (ms === undefined ? action() : this.at(ms, action));
        when(plan.bootMs, () => {
            for (const line of plan.console ?? GOOD.console) this.say(line);
            for (const [name, text] of Object.entries(plan.logs ?? {})) this.log(name, text);
        });
        if (plan.verdict) {
            when(plan.verdictMs, () => this.say(`${LUA}[ZUL_TEST] VERDICT ${plan.verdict}`));
        }
        for (const { at, line, name } of plan.more ?? []) {
            when(at, () => (name === undefined ? this.say(line) : this.log(name, line)));
        }
        if (plan.end) when(plan.end.at, () => this.end(plan.end.code));
    }

    // The moment a line was written, for the timings of a test.
    wrote(line) {
        return this.written.find((entry) => entry.line === line).at;
    }

    read() {
        const text = this.reader.text();
        const when = this.plan.endWhenSeen;
        if (when !== undefined && text.includes(when.text)) this.end(when.code);
        return text;
    }

    say(line) {
        fs.appendFileSync(this.consoleFile, `${line}\r\n`);
        this.written.push({ line, at: performance.now() });
    }

    log(name, text) {
        fs.mkdirSync(this.logsDir, { recursive: true });
        fs.appendFileSync(path.join(this.logsDir, name), text);
        this.written.push({ line: text.trim(), at: performance.now() });
    }

    at(ms, action) {
        const timer = setTimer(() => {
            this.timers.delete(timer);
            action();
        }, ms);
        this.timers.add(timer);
    }

    end(code) {
        if (this.ended) return;
        this.ended = true;
        this.close();
        this.info = { code, seconds: Math.round((performance.now() - this.startedAt) / 1000) };
        this.resolveExit(this.info);
    }

    close() {
        for (const timer of this.timers) clearTimeout(timer);
        this.timers.clear();
    }

    send(line) {
        this.sends.push({ line, at: performance.now() });
        if (this.ended || this.plan.onQuit === "ignore") return;
        this.at(this.plan.quitMs, () => this.end(this.plan.quitCode ?? 0));
    }

    // Says what happened, as the real runner does: killed, when taskkill ended it; ended,
    // when there was nothing to end; failed, when taskkill did not end it (and 128 is not
    // that: it says there was no process).
    kill(reason) {
        let outcome = "killed";
        if (this.ended || this.plan.onKill === "gone") outcome = "ended";
        else if (this.plan.onKill === "survive" || this.plan.onKill === "failed") outcome = "failed";
        this.kills.push({ reason, outcome });
        if (this.plan.onKill === "gone" && !this.ended) this.end(0);
        if (outcome === "killed") this.at(this.plan.killMs, () => this.end(1));
        if (this.plan.onKill === "failed") this.end(3);
        return { outcome, failure: outcome === "failed" ? "exit 1" : null };
    }
}

function fakeRunner(cfg, plans) {
    return {
        servers: [],
        start(given) {
            const server = new FakeServer(plans[given.id] ?? {}, cfg);
            this.servers.push(server);
            return server.run;
        },
    };
}

// The scenarios through runAll, with what it writes. Gives the exit code, the output, the
// servers of the runner and what result.json holds.
async function flow(t, given, plans, scenarios, timings = FAST, runner = fakeRunner(given.cfg, plans)) {
    const out = sink();
    const stderr = captureErrors(t);
    t.after(() => {
        for (const server of runner.servers ?? []) server.close();
    });
    const code = await runAll(given.cfg, scenarios, runner, timings, out);
    const summary = JSON.parse(fs.readFileSync(path.join(given.cfg.artifactRoot, "result.json"), "utf8"));
    return { code, stdout: out.text, stderr: stderr.join("\n"), runner, ...summary };
}

// The lines of an output that ends with a line break.
const linesOf = (output) => output.replace(/\n$/, "").split("\n");
const lastLine = (output) => linesOf(output).at(-1);
// An output as the flow writes it: its lines, each with its line break.
const report = (...lines) => `${lines.join("\n")}\n`;
const artifactDir = (cfg, id) => path.join(cfg.artifactRoot, id);
// The line that names the folder of the run: in the output of every run that left it.
const artifactsLine = (cfg) => `artifacts: ${path.resolve(cfg.artifactRoot)}`;

// The harmless Node child that takes the place of the server in the test of the kill: it
// does nothing until something ends it.
const IDLE_ARGS = ["-e", "setInterval(() => {}, 1000)"];
// The signals that can interrupt the harness while a server runs.
const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"];
const javaOutput = (cfg, id) => path.join(cfg.artifactRoot, id, "java-output.log");

// The process the harness runs in, as a test makes it: the signals and the exit are events
// the test emits, and ending with a code is written down.
function fakeHost() {
    const host = new EventEmitter();
    host.exitCodes = [];
    host.exit = (code) => host.exitCodes.push(code);
    return host;
}

// The output file of a run, once the runner wrote the end of the process in it.
async function readOutput(file, ms = 5000) {
    const until = performance.now() + ms;
    for (;;) {
        const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
        if (text.includes("[gate3] exit ") || performance.now() > until) return text;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

// True when no process has that pid any more.
async function gone(pid, ms = 3000) {
    const until = performance.now() + ms;
    for (;;) {
        try {
            process.kill(pid, 0);
        } catch {
            return true;
        }
        if (performance.now() > until) return false;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
}

// The script of a small harness, run by the test of the kill with the real process as its
// host: a server with the real runner, then an error of its own that nobody catches.
function harnessScript(cfg) {
    return [
        'import { spawn } from "node:child_process";',
        `import { createServerRunner } from ${JSON.stringify(RUNNER_URL)};`,
        `const idle = (_file, _args, options) => spawn(process.execPath, ${JSON.stringify(IDLE_ARGS)}, options);`,
        `const run = createServerRunner(${JSON.stringify(cfg)}, process, idle).start({ id: "harness" });`,
        'process.stdout.write(String(run.pid) + " ");',
        "setTimeout(() => {",
        '    throw new Error("an error of the harness");',
        "}, 150);",
    ].join("\n");
}

test("a scenario that goes well: PASS, exit 0, quit after the settle, nothing killed", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const run = await flow(t, given, { probe: plan() }, [scenario("probe")]);
    assert.equal(run.code, 0);
    assert.equal(
        run.stdout,
        report(
            HEADER,
            "probe  PASS  ok  0  0  PASS",
            "GATE3 VERDICT: PASS",
            artifactsLine(given.cfg),
        ),
    );
    assert.deepEqual(run.stderr, "");
    assert.deepEqual(run.results, [
        {
            id: "probe",
            lua: "PASS",
            files: "ok",
            exit: 0,
            seconds: 0,
            result: "PASS",
            ok: true,
            failures: [],
            closest: [],
        },
    ]);
    const [server] = run.runner.servers;
    assert.deepEqual(server.sends.map((entry) => entry.line), ["quit"]);
    // The settle came first: its minimum after the verdict.
    const settle = server.sends[0].at - server.wrote(`${LUA}[ZUL_TEST] VERDICT PASS`);
    assert.ok(settle >= FAST.SETTLE_MIN_MS, `${settle} ms`);
    assert.ok(settle <= FAST.SETTLE_MIN_MS + FAST.POLL_MS + SLACK, `${settle} ms`);
    assert.deepEqual(server.kills, []);
    // The artifacts of the scenario, and result.json in the folder of the run.
    assert.deepEqual(fs.readdirSync(artifactDir(given.cfg, "probe")).sort(), ["Logs", "server-console.txt"]);
    assert.deepEqual(fs.readdirSync(path.join(artifactDir(given.cfg, "probe"), "Logs")), [ZUL_LOG]);
});

test("a server that ends before any line of ZUL or of the test mod: a setup error that shows the last console lines", { timeout: 8000 }, async (t) => {
    const given = world(t);
    // Twenty lines of noise, none of ZUL, then the end: the last fifteen are shown.
    const noise = Array.from(
        { length: 20 },
        (_, i) => `LOG  : General      f:0 st:187,6${String(90000 + i)}> noise ${i}`,
    );
    const run = await flow(
        t,
        given,
        { probe: { console: noise, verdict: null, end: { at: 20, code: 1 } } },
        [scenario("probe")],
    );
    assert.equal(run.code, 2);
    // The table with nothing in it, the verdict that is not PASS, then the details and the line.
    assert.deepEqual(linesOf(run.stdout), [
        HEADER,
        INCOMPLETE(0, 1, 1),
        artifactsLine(given.cfg),
        `GATE3: scenario probe; artifacts: ${artifactDir(given.cfg, "probe")}`,
        "GATE3: the last 15 lines of the console:",
        ...noise.slice(-15),
        "GATE3 setup error: the server ended after 0 s with code 1, before any line of ZUL or of " +
            "the test mod (the usual cause is Steam mode without the Steam client)",
    ]);
    // result.json keeps the message; the console was collected.
    assert.match(run.setupError, /^the server ended after 0 s with code 1, before any line/);
    assert.deepEqual(run.results, []);
    assert.ok(fs.existsSync(path.join(artifactDir(given.cfg, "probe"), "server-console.txt")));
    // No quit for a server that is gone, and no kill for a process that ended.
    const [server] = run.runner.servers;
    assert.deepEqual(server.sends, []);
    assert.deepEqual(server.kills, [{ reason: run.setupError, outcome: "ended" }]);
});

test("the last console lines of a setup error are those of the console text, the DebugLog copy included", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const copy = `[14-12-26 05:30:52.001] ${NOISE[0]}.`;
    const run = await flow(
        t,
        given,
        {
            probe: {
                console: NOISE,
                logs: { "26-12-14_06-00-00_DebugLog-server.txt": `${copy}\r\n` },
                verdict: null,
                end: { at: 20, code: 1 },
            },
        },
        [scenario("probe")],
    );
    assert.equal(run.code, 2);
    // After the table, the verdict and the folder of the run: the console file, then its
    // copy in the DebugLog file.
    assert.deepEqual(linesOf(run.stdout).slice(2, 9), [
        artifactsLine(given.cfg),
        `GATE3: scenario probe; artifacts: ${artifactDir(given.cfg, "probe")}`,
        "GATE3: the last 4 lines of the console:",
        ...NOISE,
        copy,
    ]);
});

test("a server that ends after a line of ZUL or of the test mod, before the verdict: a failed scenario", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const ends = { at: 20, code: 3 };
    const run = await flow(
        t,
        given,
        {
            lower: plan({ verdict: null, end: ends }),
            upper: plan({
                verdict: null,
                console: [...NOISE, "LOG  : General      f:0 st:187,773,000> [ZUL Framework] starting"],
                end: ends,
            }),
            dep: plan({
                verdict: null,
                console: [...NOISE, "LOG  : Lua          f:0 st:187,774,761> [zul_test_dep] load-time print"],
                end: ends,
            }),
            // A scenario without a verdict waits for SERVER STARTED, which never came.
            silent: plan({ verdict: null, end: ends }),
        },
        [scenario("lower"), scenario("upper"), scenario("dep"), scenario("silent", { verdict: false })],
    );
    assert.equal(run.code, 1);
    assert.doesNotMatch(run.stdout, /GATE3 setup error/);
    assert.ok(run.stdout.includes("\nlower  none  ok  3  0  FAIL\n"), run.stdout);
    // The failure of the flow comes first in each.
    const first = (before) => [`server exited after 0 s with code 3, before ${before}`];
    assert.deepEqual(
        run.results.map((result) => result.failures.slice(0, 1)),
        [first("the verdict"), first("the verdict"), first("the verdict"), first("SERVER STARTED")],
    );
    // Nothing is sent to a server that is gone, and nothing is killed.
    for (const server of run.runner.servers) {
        assert.deepEqual(server.sends, []);
        assert.deepEqual(server.kills, []);
    }
});

test("no verdict within the timeout: the server is killed and the scenario fails", { timeout: 8000 }, async (t) => {
    const timings = { ...FAST, VERDICT_TIMEOUT_MS: 60 };
    const run = await flow(t, world(t), { probe: plan({ verdict: null }) }, [scenario("probe")], timings);
    assert.equal(run.code, 1);
    assert.ok(run.stdout.includes("\nprobe  none  ok  killed  0  FAIL\n"), run.stdout);
    assert.deepEqual(run.results[0].failures, [
        "no verdict within 0.06 s",
        "verdict: PASS expected, got no verdict line",
    ]);
    const [server] = run.runner.servers;
    assert.deepEqual(server.kills, [{ reason: "no verdict within 0.06 s", outcome: "killed" }]);
    assert.deepEqual(server.sends, []);
});

test("the four console signals of a server that does not start: a setup error each, with the last console lines", { timeout: 8000 }, async (t) => {
    for (const [line, message] of SIGNALS) {
        const given = world(t);
        // The server stays alive after its signal, as the engine does.
        const signal = plan({ verdict: null, more: [{ at: 15, line }] });
        const run = await flow(t, given, { probe: signal }, [scenario("probe")]);
        const lines = linesOf(run.stdout);
        assert.equal(run.code, 2, line);
        assert.deepEqual(lines.slice(0, 4), [
            HEADER,
            INCOMPLETE(0, 1, 1),
            artifactsLine(given.cfg),
            `GATE3: scenario probe; artifacts: ${artifactDir(given.cfg, "probe")}`,
        ]);
        assert.equal(lastLine(run.stdout), `GATE3 setup error: ${message}`);
        // The console of the server, its signal included, between the two.
        assert.ok(lines.includes(line) && lines.includes(MOD_LINE), run.stdout);
        assert.deepEqual(run.runner.servers[0].kills, [{ reason: message, outcome: "killed" }]);
        assert.ok(fs.existsSync(path.join(artifactDir(given.cfg, "probe"), "server-console.txt")));
    }
});

test("a port the server could not take is thrown in main too: the console of 2026-12-20 stops the run with the message of the port", { timeout: 8000 }, async (t) => {
    const given = world(t);
    // The seven lines at once, and the server stays alive.
    const signal = plan({ verdict: null, more: PORT_FAILURE.map((line) => ({ at: 15, line })) });
    const run = await flow(t, given, { probe: signal }, [scenario("probe")]);
    const message = SIGNALS[2][1];
    assert.equal(run.code, 2);
    assert.equal(lastLine(run.stdout), `GATE3 setup error: ${message}`);
    assert.equal(run.setupError, message);
    assert.deepEqual(run.runner.servers[0].kills, [{ reason: message, outcome: "killed" }]);
    // The lines of the scenario show the block as the engine wrote it.
    const lines = linesOf(run.stdout);
    const at = lines.indexOf(PORT_FAILURE[1]);
    assert.ok(at > 0, run.stdout);
    assert.deepEqual(lines.slice(at - 1, at - 1 + PORT_FAILURE.length), PORT_FAILURE);
});

test("a setup error in the second scenario: the table, a verdict that is not PASS, then the details and the line", { timeout: 8000 }, async (t) => {
    const [line, message] = SIGNALS[0];
    const stops = plan({ verdict: null, more: [{ at: 15, line }] });

    // The first passed. That is not a pass: the run did not end.
    const passed = world(t);
    const run = await flow(
        t,
        passed,
        { first: plan(), second: stops },
        [scenario("first"), scenario("second")],
    );
    assert.equal(run.code, 2);
    assert.doesNotMatch(run.stdout, /GATE3 VERDICT: PASS/, run.stdout);
    const lines = linesOf(run.stdout);
    assert.deepEqual(lines.slice(0, 3), [HEADER, "first  PASS  ok  0  0  PASS", INCOMPLETE(1, 2, 1)]);
    const details = lines.indexOf(`GATE3: scenario second; artifacts: ${artifactDir(passed.cfg, "second")}`);
    assert.ok(details > 2, run.stdout);
    assert.ok(lines.includes(line), run.stdout);
    assert.equal(lastLine(run.stdout), `GATE3 setup error: ${message}`);
    // result.json keeps both.
    assert.deepEqual(run.results.map((result) => result.id), ["first"]);
    assert.equal(run.setupError, message);

    // The first failed before it: its block comes too, and the verdict is still INCOMPLETE.
    const failing = world(t);
    const failed = await flow(
        t,
        failing,
        { first: plan({ verdict: null }), second: stops },
        [scenario("first"), scenario("second")],
        { ...FAST, VERDICT_TIMEOUT_MS: 60 },
    );
    assert.equal(failed.code, 2);
    const failedLines = linesOf(failed.stdout);
    // As in any report, the verdict comes after the block of the failure.
    assert.deepEqual(failedLines.slice(0, 3), [HEADER, "first  none  ok  killed  0  FAIL", "FAIL first"]);
    const verdict = failedLines.indexOf(INCOMPLETE(0, 2, 1));
    assert.ok(verdict > failedLines.indexOf("FAIL first"), failed.stdout);
    assert.ok(
        verdict < failedLines.indexOf(`GATE3: scenario second; artifacts: ${artifactDir(failing.cfg, "second")}`),
        failed.stdout,
    );
    assert.equal(lastLine(failed.stdout), `GATE3 setup error: ${message}`);
});

test("a server that ends by itself after its verdict and before quit is a failed scenario, and the run goes on", { timeout: 8000 }, async (t) => {
    const given = world(t);
    given.cfg.strictExit = true;
    const run = await flow(
        t,
        given,
        {
            // Both end during the settle, before the flow can send quit.
            dies: plan({ end: { at: 1, code: 9 } }),
            lives: plan(),
            // A verdict in the last line before the end is a verdict; the end is still its own.
            last: plan({ end: { at: 0, code: 0 } }),
        },
        [scenario("dies"), scenario("lives"), scenario("last")],
    );
    assert.equal(run.code, 1);
    const [dies, lives, last] = run.results;
    assert.deepEqual(dies.failures, ["server ended on its own after 0 s with code 9, before quit"]);
    assert.deepEqual(last.failures, ["server ended on its own after 0 s with code 0, before quit"]);
    assert.ok(run.stdout.includes("\ndies  PASS  ok  9  0  FAIL\n"), run.stdout);
    // Not a kill: --strict-exit has nothing to say. The next scenario ran.
    assert.equal(lives.ok, true);
    // No quit for a server that was gone, and no kill.
    const [first, , third] = run.runner.servers;
    for (const server of [first, third]) {
        assert.deepEqual(server.sends, []);
        assert.deepEqual(server.kills, []);
    }
});

test("a server that ends in the instant the settle line is seen is one that ended on its own", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const probe = `${LUA}[zul_test] probe-after-start`;
    const dies = plan({
        more: [{ at: FAST.SETTLE_MIN_MS + 15, line: probe }],
        endWhenSeen: { text: "probe-after-start", code: 7 },
    });
    const run = await flow(
        t,
        given,
        { probe: dies },
        [scenario("probe", { settle: { in: "console", text: "probe-after-start" } })],
    );
    assert.equal(run.code, 1, run.stdout);
    assert.deepEqual(run.results[0].failures, ["server ended on its own after 0 s with code 7, before quit"]);
    assert.deepEqual(run.runner.servers[0].sends, []);
    assert.deepEqual(run.runner.servers[0].kills, []);
});

test("a server that ignores quit is killed: shown by default, a failure under --strict-exit", { timeout: 8000 }, async (t) => {
    const plans = { probe: plan({ onQuit: "ignore" }) };
    const plain = world(t);
    const shown = await flow(t, plain, plans, [scenario("probe")]);
    assert.equal(shown.code, 0);
    assert.equal(
        shown.stdout,
        report(
            HEADER,
            "probe  PASS  ok  killed  0  PASS",
            "GATE3 VERDICT: PASS",
            artifactsLine(plain.cfg),
        ),
    );
    assert.deepEqual(shown.runner.servers[0].kills, [
        { reason: "no exit within 0.06 s after quit", outcome: "killed" },
    ]);

    const strict = world(t);
    strict.cfg.strictExit = true;
    const failed = await flow(t, strict, plans, [scenario("probe")]);
    assert.equal(failed.code, 1);
    // The code of the kill is not one the server chose: the kill is the failure, said once.
    assert.deepEqual(failed.results[0].failures, ["server was killed"]);
});

test("a kill that was not issued, for a process seen to end just before, does not mark the server as killed", { timeout: 8000 }, async (t) => {
    const strict = world(t);
    strict.cfg.strictExit = true;
    const run = await flow(t, strict, { probe: plan({ onQuit: "ignore", onKill: "gone" }) }, [scenario("probe")]);
    assert.equal(run.code, 0);
    assert.equal(
        run.stdout,
        report(
            HEADER,
            "probe  PASS  ok  0  0  PASS",
            "GATE3 VERDICT: PASS",
            artifactsLine(strict.cfg),
        ),
    );
    assert.deepEqual(run.results[0].failures, []);
    assert.deepEqual(run.runner.servers[0].kills, [{ reason: "no exit within 0.06 s after quit", outcome: "ended" }]);
});

test("a kill that failed is not a kill in the row: the server shows the code it ended with", { timeout: 8000 }, async (t) => {
    const plans = { probe: plan({ onQuit: "ignore", onKill: "failed" }) };
    // By default the code is shown, and nothing else is said of it.
    const plain = world(t);
    const shown = await flow(t, plain, plans, [scenario("probe")]);
    assert.equal(shown.code, 0, shown.stdout);
    assert.equal(
        shown.stdout,
        report(
            HEADER,
            "probe  PASS  ok  3  0  PASS",
            "GATE3 VERDICT: PASS",
            artifactsLine(plain.cfg),
        ),
    );
    assert.deepEqual(shown.results[0].failures, []);

    // Under --strict-exit the code is judged, as after any quit. taskkill failed, and the
    // server ended by itself a moment after: its own code in the row. The server was not
    // killed, so the failure is the code and not "server was killed".
    const strict = world(t);
    strict.cfg.strictExit = true;
    const failed = await flow(t, strict, plans, [scenario("probe")]);
    assert.equal(failed.code, 1, failed.stdout);
    assert.equal(
        failed.stdout,
        report(
            HEADER,
            "probe  PASS  ok  3  0  FAIL",
            "FAIL probe",
            "    server exited with code 3 after quit",
            "GATE3 VERDICT: FAIL (passed 0 of 1)",
            artifactsLine(strict.cfg),
        ),
    );
    assert.deepEqual(failed.results[0].failures, ["server exited with code 3 after quit"]);
    assert.deepEqual(failed.runner.servers[0].kills, [
        { reason: "no exit within 0.06 s after quit", outcome: "failed" },
    ]);
});

test("a server that exits with a code other than 0 after quit: shown by default, a failure under --strict-exit", { timeout: 8000 }, async (t) => {
    const plans = { probe: plan({ quitCode: 3 }) };
    const plain = world(t);
    const shown = await flow(t, plain, plans, [scenario("probe")]);
    assert.equal(shown.code, 0);
    assert.equal(
        shown.stdout,
        report(
            HEADER,
            "probe  PASS  ok  3  0  PASS",
            "GATE3 VERDICT: PASS",
            artifactsLine(plain.cfg),
        ),
    );
    assert.deepEqual(shown.results[0].failures, []);
    assert.deepEqual(shown.runner.servers[0].sends.map((entry) => entry.line), ["quit"]);
    assert.deepEqual(shown.runner.servers[0].kills, []);

    const strict = world(t);
    strict.cfg.strictExit = true;
    const failed = await flow(t, strict, plans, [scenario("probe")]);
    assert.equal(failed.code, 1, failed.stdout);
    assert.ok(failed.stdout.includes("\nprobe  PASS  ok  3  0  FAIL\n"), failed.stdout);
    assert.deepEqual(failed.results[0].failures, ["server exited with code 3 after quit"]);
    assert.deepEqual(failed.runner.servers[0].kills, []);
});

test("a server that survives its kill stops the run: a setup error that shows the last console lines", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const run = await flow(
        t,
        given,
        { probe: plan({ verdict: null, onKill: "survive" }), next: plan() },
        [scenario("probe"), scenario("next")],
        { ...FAST, VERDICT_TIMEOUT_MS: 60 },
    );
    const message = "the server did not end after the kill (pid 4242); the run stops here";
    assert.equal(run.code, 2);
    const lines = linesOf(run.stdout);
    assert.deepEqual(lines.slice(0, 4), [
        HEADER,
        INCOMPLETE(0, 2, 2),
        artifactsLine(given.cfg),
        `GATE3: scenario probe; artifacts: ${artifactDir(given.cfg, "probe")}`,
    ]);
    assert.ok(lines.includes(MOD_LINE) && lines.includes(LUA + RAW), run.stdout);
    assert.equal(lastLine(run.stdout), `GATE3 setup error: ${message}`);
    assert.deepEqual(run.results, []);
    assert.equal(run.setupError, message);
    // The second scenario never started, and the lost server was asked twice to end: taskkill
    // failed both times, and the server stayed.
    assert.equal(run.runner.servers.length, 1);
    assert.deepEqual(run.runner.servers[0].kills, [
        { reason: "no verdict within 0.06 s", outcome: "failed" },
        { reason: "the scenario ended while the server was alive", outcome: "failed" },
    ]);
    assert.ok(fs.existsSync(path.join(artifactDir(given.cfg, "probe"), "server-console.txt")));
});

test("the guard of the run folder comes before provision, and a run whose provision fails leaves nothing", { timeout: 8000 }, async (t) => {
    const given = world(t);
    // The folder of the run is already there, and the cache dir holds the logs of another run.
    fs.mkdirSync(given.cfg.artifactRoot, { recursive: true });
    write(path.join(given.cfg.cacheDir, MARKER), "");
    write(path.join(given.cfg.cacheDir, "Logs", "keep.log"), "of another run");
    write(path.join(given.cfg.cacheDir, "server-console.txt"), "of another run");
    const runner = fakeRunner(given.cfg, { probe: plan() });
    await assert.rejects(
        runScenario(given.cfg, scenario("probe"), runner, FAST),
        /the folder of this run already exists/,
    );
    assert.deepEqual(runner.servers, []);
    assert.equal(fs.readFileSync(path.join(given.cfg.cacheDir, "Logs", "keep.log"), "utf8"), "of another run");
    assert.equal(fs.readFileSync(path.join(given.cfg.cacheDir, "server-console.txt"), "utf8"), "of another run");

    // Provision fails, as there is no jar: the folder the run made is removed again.
    const other = {
        ...given.cfg,
        pzHome: path.join(given.dir, "no-game"),
        artifactRoot: path.join(given.dir, "run-2"),
    };
    const never = fakeRunner(other, { probe: plan() });
    await assert.rejects(
        runScenario(other, scenario("probe"), never, FAST),
        /pzHome has no jre64\/bin\/java\.exe/,
    );
    assert.deepEqual(never.servers, []);
    assert.equal(fs.existsSync(other.artifactRoot), false);
});

test("a partial timings object keeps the end of every wait: a missing, an undefined and a bad key are the constant", { timeout: 8000 }, async (t) => {
    const hang = { probe: plan({ verdict: null }) };
    const timeoutMs = 60;
    const asked = captureWaits(t);
    // POLL_MS is the constant here, 500, and not 5. What says so is what the flow asks to
    // wait: one wait, as long as the time that is left, and none longer than the constant.
    // Not how many times the flow looked at the server: the timer of that wait fires a
    // fraction of a millisecond before the clock says the time is up, and the flow looks once
    // or twice more, by the speed of the machine.
    for (const timings of [
        { VERDICT_TIMEOUT_MS: timeoutMs },
        { VERDICT_TIMEOUT_MS: timeoutMs, POLL_MS: undefined },
        { VERDICT_TIMEOUT_MS: timeoutMs, POLL_MS: "fast" },
    ]) {
        const what = JSON.stringify(timings);
        asked.length = 0;
        const run = await flow(t, world(t), hang, [scenario("probe")], timings);
        assert.equal(run.code, 1, what);
        assert.equal(run.results[0].failures[0], "no verdict within 0.06 s", what);
        // The last wait is the one for the exit after the kill: the constant here too.
        assert.equal(asked.pop(), 60_000, `${what}: the wait for the exit after the kill`);
        const shown = `${what}: the flow asked to wait ${asked.join(", ")}`;
        // One wait longer than the poll of the other tests: the whole timeout, in one.
        assert.equal(asked.filter((ms) => ms > FAST.POLL_MS).length, 1, shown);
        assert.ok(asked.every((ms) => ms <= 500), shown);
    }
});

test("a relative artifactRoot gets its result.json like an absolute one", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const absolute = given.cfg.artifactRoot;
    given.cfg.artifactRoot = path.relative(process.cwd(), absolute);
    assert.equal(path.isAbsolute(given.cfg.artifactRoot), false);
    const run = await flow(t, given, { probe: plan() }, [scenario("probe")]);
    assert.equal(run.code, 0);
    assert.deepEqual(run.results.map((result) => result.id), ["probe"]);
    assert.deepEqual(fs.readdirSync(absolute).sort(), ["probe", "result.json"]);
});

test("a scenario without a verdict: step 3 ends on SERVER STARTED; without the line, the timeout", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const run = await flow(
        t,
        given,
        { probe: plan({ verdict: null, more: [{ at: 15, line: STARTED }] }) },
        [scenario("probe", { verdict: false })],
        { ...FAST, VERDICT_TIMEOUT_MS: 1500 },
    );
    assert.equal(run.code, 0);
    assert.equal(
        run.stdout,
        report(
            HEADER,
            "probe  none  ok  0  0  PASS",
            "GATE3 VERDICT: PASS",
            artifactsLine(given.cfg),
        ),
    );
    const [server] = run.runner.servers;
    assert.deepEqual(server.sends.map((entry) => entry.line), ["quit"]);
    // Long before the timeout, and the settle came first.
    assert.ok(server.sends[0].at - server.startedAt < 1500);
    const settle = server.sends[0].at - server.wrote(STARTED);
    assert.ok(settle >= FAST.SETTLE_MIN_MS, `${settle} ms`);
    assert.ok(settle <= FAST.SETTLE_MIN_MS + FAST.POLL_MS + SLACK, `${settle} ms`);
    assert.deepEqual(server.kills, []);

    // Without the line there is nothing to find: the timeout, and the kill.
    const timeout = await flow(
        t,
        world(t),
        { probe: plan({ verdict: null }) },
        [scenario("probe", { verdict: false })],
        { ...FAST, VERDICT_TIMEOUT_MS: 60 },
    );
    assert.equal(timeout.code, 1);
    assert.equal(timeout.results[0].failures[0], "no SERVER STARTED within 0.06 s");
    assert.equal(timeout.results[0].exit, "killed");
});

test("the settle waits its minimum, even when the line is there from the start", { timeout: 8000 }, async (t) => {
    const settle = { in: "log", suffix: "_ZUL_Prints.txt", text: "probe-after-start" };
    const logs = { ...GOOD.logs, [PRINTS_LOG]: "[zul_test] probe-after-start\n" };
    const run = await flow(t, world(t), { probe: plan({ logs }) }, [scenario("probe", { settle })]);
    assert.equal(run.code, 0);
    const [server] = run.runner.servers;
    const waited = server.sends[0].at - server.wrote(`${LUA}[ZUL_TEST] VERDICT PASS`);
    assert.ok(waited >= FAST.SETTLE_MIN_MS, `${waited} ms`);
    assert.ok(waited <= FAST.SETTLE_MIN_MS + FAST.POLL_MS + SLACK, `${waited} ms`);
});

test("the settle ends when the line comes, and not before", { timeout: 8000 }, async (t) => {
    const settle = { in: "log", suffix: "_ZUL_Prints.txt", text: "probe-after-start" };
    // The line comes between the minimum and the maximum of the settle.
    const line = "[zul_test] probe-after-start\n";
    const late = plan({ more: [{ at: 35, name: PRINTS_LOG, line }] });
    const run = await flow(t, world(t), { probe: late }, [scenario("probe", { settle })]);
    assert.equal(run.code, 0);
    const [server] = run.runner.servers;
    const quit = server.sends[0].at;
    const came = server.wrote(line.trim());
    assert.ok(quit >= came, `${came - quit} ms before the line came`);
    assert.ok(quit <= came + FAST.POLL_MS + SLACK, `${quit - came} ms after the line came`);
});

test("the settle never waits past its maximum, and the judge names the probe that never came", { timeout: 8000 }, async (t) => {
    // The file is there from the start, but the line never comes; the scenario expects it.
    const logs = { ...GOOD.logs, [PRINTS_LOG]: "[zul_test] probe-at-boot\n" };
    const expecting = scenario("probe", {
        settle: { in: "log", suffix: "_ZUL_Prints.txt", text: "probe-after-start" },
        expect: {
            console: { has: [], lacks: [] },
            logs: { "_ZUL_Prints.txt": { has: ["probe-after-start"] } },
        },
    });
    const run = await flow(t, world(t), { probe: plan({ logs }) }, [expecting]);
    assert.equal(run.code, 1);
    assert.deepEqual(run.results[0].failures, ['log _ZUL_Prints.txt must have "probe-after-start"']);
    assert.ok(run.stdout.includes("\nprobe  PASS  FAIL  0  0  FAIL\n"), run.stdout);
    const [server] = run.runner.servers;
    const waited = server.sends[0].at - server.wrote(`${LUA}[ZUL_TEST] VERDICT PASS`);
    assert.ok(waited >= FAST.SETTLE_MAX_MS, `${waited} ms`);
    assert.ok(waited <= FAST.SETTLE_MAX_MS + FAST.POLL_MS + SLACK, `${waited} ms`);
});

test("with no timings at all the constants hold, and a server that ends before any line of ZUL is the fourth signal", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const early = { console: NOISE, verdict: null, end: { at: 20, code: 1 } };
    const runner = fakeRunner(given.cfg, { probe: early });
    await assert.rejects(runScenario(given.cfg, scenario("probe"), runner), (error) => {
        return (
            error instanceof SetupError &&
            /^the server ended after 0 s with code 1, before any line of ZUL/.test(error.message) &&
            error.details[0] === `GATE3: scenario probe; artifacts: ${artifactDir(given.cfg, "probe")}`
        );
    });
    assert.deepEqual(runner.servers[0].sends, []);
});

test("an error of the harness while the server is alive kills the server, and the error is not swallowed", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const runner = fakeRunner(given.cfg, { probe: plan() });
    const start = runner.start.bind(runner);
    runner.start = (which) => {
        const run = start(which);
        run.verdict = () => {
            throw new Error("an error of the harness");
        };
        return run;
    };
    t.after(() => runner.servers[0]?.close());
    await assert.rejects(runAll(given.cfg, [scenario("probe")], runner, FAST, sink()), /an error of the harness/);
    assert.deepEqual(runner.servers[0].kills, [
        { reason: "the scenario ended while the server was alive", outcome: "killed" },
    ]);
    // The run did not end: there is no report and no result.json.
    assert.equal(fs.existsSync(path.join(given.cfg.artifactRoot, "result.json")), false);
});

test("a start that throws at once is a server that did not start: the table, the verdict, then the details and the line", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const refuses = () => {
        throw new TypeError("an option that Node refuses");
    };
    const run = await flow(
        t,
        given,
        {},
        [scenario("probe"), scenario("next")],
        FAST,
        createServerRunner(given.cfg, fakeHost(), refuses),
    );
    const message = "the server could not be started: an option that Node refuses";
    assert.equal(run.code, 2);
    assert.deepEqual(linesOf(run.stdout), [
        HEADER,
        INCOMPLETE(0, 2, 2),
        artifactsLine(given.cfg),
        `GATE3: scenario probe; artifacts: ${artifactDir(given.cfg, "probe")}`,
        "GATE3: the server wrote nothing to the console",
        `GATE3 setup error: ${message}`,
    ]);
    assert.deepEqual(run.results, []);
    assert.equal(run.setupError, message);
    // The folder of the run stays, as for the other signals: the details name it. Nothing was
    // opened in it for a server that never was: no java-output.log.
    assert.deepEqual(fs.readdirSync(given.cfg.artifactRoot).sort(), ["probe", "result.json"]);
    assert.deepEqual(fs.readdirSync(artifactDir(given.cfg, "probe")), []);
    assert.deepEqual(run.stderr, "");
});

test("a run that provision refuses before the first start: the table, the verdict INCOMPLETE, then the line", { timeout: 8000 }, async (t) => {
    const given = world(t);
    fs.unlinkSync(path.join(given.cfg.pzHome, "jre64", "bin", "java.exe"));
    const out = sink();
    const runner = fakeRunner(given.cfg, { probe: plan(), next: plan() });
    const code = await runAll(given.cfg, [scenario("probe"), scenario("next")], runner, FAST, out);
    assert.equal(code, 2);
    assert.equal(
        out.text,
        report(
            HEADER,
            INCOMPLETE(0, 2, 2),
            `GATE3 setup error: pzHome has no jre64/bin/java.exe: ${given.cfg.pzHome}`,
        ),
    );
    assert.deepEqual(runner.servers, []);
    // Nothing ran, so nothing stays: the folder of the run is gone, and no line names one.
    assert.equal(fs.existsSync(given.cfg.artifactRoot), false);
    assert.equal(out.text.includes("artifacts: "), false);
});

test("result.json holds the version of the game, from the console of the first scenario; null without the line", { timeout: 8000 }, async (t) => {
    // The second line of the console of every start of the real runs, with its build.
    const REAL =
        "LOG  : General      f:0 st:103,833,513> version=42.23.0 bda9fe80f6 " +
        "integrity=pending demo=false";
    // A line of Lua that prints version= is not the version of the game.
    const luaVersion = `${LUA}[ZUL_TEST] PASS C02 version=2.0.0`;
    const withVersion = (version) => [
        REAL.replace("42.23.0", version),
        ...NOISE.slice(1),
        MOD_LINE,
        LUA + RAW,
    ];

    // 1. The first scenario that ran says which game it was; a later one does not change it.
    const two = world(t);
    const run = await flow(
        t,
        two,
        {
            first: plan({ console: [...withVersion("42.23.0"), luaVersion] }),
            second: plan({ console: withVersion("42.99.0") }),
        },
        [scenario("first"), scenario("second")],
    );
    assert.equal(run.code, 0, run.stdout);
    assert.equal(run.gameVersion, "42.23.0");
    // The order of the keys in the file: next to results.
    const written = fs.readFileSync(path.join(two.cfg.artifactRoot, "result.json"), "utf8");
    assert.ok(written.includes('\n  "gameVersion": "42.23.0",\n  "results": ['), written);

    // 2. No line of the engine in the first scenario: null, and not the version of the suite.
    const none = world(t);
    const silent = await flow(
        t,
        none,
        {
            first: plan({ console: [...NOISE.slice(1), MOD_LINE, luaVersion, LUA + RAW] }),
            second: plan({ console: withVersion("42.23.0") }),
        },
        [scenario("first"), scenario("second")],
    );
    assert.equal(silent.gameVersion, null);

    // 3. The console of a scenario that did not start is collected: its version is kept,
    //    with the message of the setup error.
    const stopped = world(t);
    const [line] = SIGNALS[0];
    const failed = await flow(
        t,
        stopped,
        {
            probe: plan({ verdict: null, console: withVersion("42.22.2"), more: [{ at: 15, line }] }),
        },
        [scenario("probe")],
    );
    assert.equal(failed.code, 2);
    assert.equal(failed.gameVersion, "42.22.2");
    assert.equal(failed.setupError, SIGNALS[0][1]);

    // 4. A start that threw left no console: null.
    const thrownWorld = world(t);
    const thrown = await flow(
        t,
        thrownWorld,
        {},
        [scenario("probe")],
        FAST,
        createServerRunner(thrownWorld.cfg, fakeHost(), () => {
            throw new TypeError("an option that Node refuses");
        }),
    );
    assert.equal(thrown.gameVersion, null);
});

test("no server left behind, and the kill on this platform: a harmless Node child of the test in the place of the server", { timeout: 40000 }, async (t) => {
    const stderr = captureErrors(t);
    // Every child of the test is kept, so that a failed test leaves none behind. In a
    // passing run they are all gone by then, and this ends nothing.
    const children = [];
    t.after(() => {
        for (const child of children) child.kill();
    });
    const idle = (_file, _args, options) => {
        const child = spawn(process.execPath, IDLE_ARGS, options);
        children.push(child);
        return child;
    };
    const clear = () => stderr.splice(0);

    // 1. kill ends the process the runner started, with taskkill, and says that it did.
    const { cfg } = world(t);
    const run = createServerRunner(cfg, fakeHost(), idle).start(scenario("first"));
    assert.ok(Number.isInteger(run.pid) && run.pid > 0, `pid ${run.pid}`);
    assert.deepEqual(run.kill("a test"), { outcome: "killed", failure: null });
    assert.notEqual((await run.exit).code, 0, "ended by the kill, not by itself");
    assert.deepEqual(clear(), [], "taskkill did not fail");
    assert.deepEqual(
        run.kill("once more"),
        { outcome: "ended", failure: null },
        "a process that was seen to end is left alone",
    );
    // java-output.log: the command without the password, the pid, the kill, the exit.
    const log = await readOutput(javaOutput(cfg, "first"));
    const javaExe = path.join(cfg.pzHome, "jre64", "bin", "java.exe");
    assert.ok(
        log.includes(
            `[gate3] command: ${javaExe} -Dzomboid.steam=1 -Dzomboid.znetlog=1 ` +
                `-XX:ErrorFile=${path.join(cfg.cacheDir, "hs_err_pid%p.log")} ` +
                "-Djava.library.path=./win64/;./ -cp .;projectzomboid.jar zombie.network.GameServer " +
                `-cachedir=${cfg.cacheDir} -servername zul_gate3 -port 16300 -udpport 16301 ` +
                "-adminusername admin -adminpassword <not logged>\n",
        ),
        log,
    );
    assert.ok(log.includes(`[gate3] pid ${run.pid}\n`), log);
    assert.ok(log.includes("[gate3] kill: a test\n"), log);
    assert.match(log, /\[gate3\] exit \d+\n$/, log);

    // 2. An interrupt, through the injected process object: the server is killed, one line
    //    says what, and the harness is asked to end with 130. Every signal that can
    //    interrupt the harness.
    for (const signal of INTERRUPTS) {
        const host = fakeHost();
        const interrupted = createServerRunner(world(t).cfg, host, idle).start(scenario("first"));
        host.emit(signal);
        assert.deepEqual(host.exitCodes, [130], signal);
        assert.deepEqual(clear(), [`GATE3: ${signal}: killed the server of first (pid ${interrupted.pid})`]);
        assert.notEqual((await interrupted.exit).code, 0, "the server is gone");
        // The kill is done: nothing listens any more, and a second signal is nobody's to answer.
        assert.deepEqual(host.eventNames(), [], signal);
        host.emit(signal);
        assert.deepEqual(host.exitCodes, [130], signal);
        assert.deepEqual(clear(), []);
    }

    // 3. The exit of the harness kills the server, also when an uncaught exception ends
    //    it: a small harness of its own, with the real process as its host.
    const harness = spawn(process.execPath, ["--input-type=module", "-e", harnessScript(world(t).cfg)], {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
    });
    children.push(harness);
    let out = "";
    let err = "";
    harness.stdout.on("data", (chunk) => (out += chunk));
    harness.stderr.on("data", (chunk) => (err += chunk));
    const code = await new Promise((resolve) => harness.once("close", resolve));
    const pid = Number(out.trim().split(/\s+/)[0]);
    // The server was not a child of this process: while it lives, its pid is its own.
    const outlived = !(await gone(pid, 1500));
    if (outlived) process.kill(pid);
    // Node itself, about the error: the code and the trace.
    assert.equal(code, 1, out + err);
    assert.match(err, /Error: an error of the harness/);
    assert.ok(Number.isInteger(pid) && pid > 0, `the pid of the server: ${JSON.stringify(out)}`);
    assert.ok(err.includes(`GATE3: the harness exited: killed the server of harness (pid ${pid})`), err);
    assert.equal(outlived, false, `the server ${pid} outlived the harness`);

    // 4. Through the flow: an interrupt while a scenario runs.
    const given = world(t);
    const host = fakeHost();
    // The verdict time is long: a taskkill that the machine was slow about must not use it up.
    // The flow goes on where the harness had ended, and with the time up it takes the way of a
    // server that gave no verdict, and starts the second server. That way is the next test.
    const running = flow(
        t,
        given,
        {},
        [scenario("first"), scenario("second")],
        { ...FAST, VERDICT_TIMEOUT_MS: 10_000 },
        createServerRunner(given.cfg, host, idle),
    );
    // The first server is started by the time runAll hands back its promise.
    const server = children.at(-1);
    assert.ok(Number.isInteger(server?.pid), "the server was started");
    host.emit("SIGINT");
    const flowRun = await running;
    assert.deepEqual(host.exitCodes, [130]);
    assert.deepEqual(flowRun.stderr.split("\n"), [
        `GATE3: SIGINT: killed the server of first (pid ${server.pid})`,
    ]);
    // This process goes on where the harness had ended with 130: the flow found the server
    // gone without a line of ZUL, the fourth signal, and started no second server.
    assert.equal(flowRun.code, 2);
    assert.deepEqual(flowRun.results, []);
    assert.match(
        lastLine(flowRun.stdout),
        /^GATE3 setup error: the server ended after 0 s with code \d+, before any line of ZUL/,
    );
    assert.ok(flowRun.stdout.includes("GATE3: the server wrote nothing to the console"), flowRun.stdout);
    // No listener is left on the host: neither for a signal nor for the exit.
    assert.deepEqual(host.eventNames(), []);
    // Six servers and the harness: the flow started no second server.
    assert.equal(children.length, 7);
    assert.deepEqual(stderr, []);
});

// Keeps the thread for ms, as a taskkill that the machine was slow about. Nothing reaches the
// runner meanwhile: the event loop does not turn.
function hold(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

test("an interrupt kills the server, and a flow that kills it again before its exit is heard of runs taskkill once, and prints one line", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const host = fakeHost();
    // Every child of the test is kept, so that a failed test leaves none behind.
    const children = [];
    t.after(() => {
        for (const child of children) child.kill();
    });
    const idle = (_file, _args, options) => {
        const child = spawn(process.execPath, IDLE_ARGS, options);
        children.push(child);
        return child;
    };
    // The taskkill of the test, on the child that has the pid. The first call ends the child,
    // as taskkill does, then holds the thread for longer than the verdict time: the exit of
    // the child cannot reach the runner before the flow looks again. A later call answers what
    // taskkill says of a process that is gone.
    const kills = [];
    const endTree = (pid) => {
        kills.push(pid);
        if (kills.length > 1) return "exit 128";
        children.find((child) => child.pid === pid).kill();
        hold(150);
        return null;
    };
    const verdictMs = 100;
    const running = flow(
        t,
        given,
        {},
        [scenario("first")],
        { ...FAST, VERDICT_TIMEOUT_MS: verdictMs, EXIT_TIMEOUT_MS: 1000 },
        createServerRunner(given.cfg, host, idle, endTree),
    );
    // From the check phase of the event loop: after the kill, what runs first is the wait of
    // the flow, a timer, and not the poll phase that would bring the exit of the child.
    await new Promise((resolve) => setImmediate(resolve));
    host.emit("SIGINT");
    const run = await running;
    const [server] = children;

    // The interrupt killed the server and said so once. The verdict time was up when the flow
    // looked again, so it ended the server once more: the kill of the interrupt stands. No
    // taskkill ran on the process that was gone, and no line says it could not be ended.
    assert.deepEqual(host.exitCodes, [130]);
    assert.deepEqual(kills, [server.pid], "taskkill ran once");
    assert.deepEqual(run.stderr.split("\n"), [
        `GATE3: SIGINT: killed the server of first (pid ${server.pid})`,
    ]);
    // The row of the server says killed, as after the first kill, and not the code of a kill.
    assert.equal(run.code, 1, run.stdout);
    assert.deepEqual(run.results.map((result) => result.id), ["first"], run.stdout);
    assert.deepEqual(
        run.results[0].failures.slice(0, 1),
        [`no verdict within ${verdictMs / 1000} s`],
    );
    assert.equal(run.results[0].exit, "killed", run.stdout);
});

// The folder of the scratch files goes when the last test file is done with it.
after(() => {
    try {
        fs.rmdirSync(TMP);
    } catch {
        // Another test file still has its scratch files in it, or it is gone already.
    }
});
