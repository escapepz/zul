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

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(TEST_DIR, "..", "..", "..", ".tmp", "gate3", "unit");
const RUNNER_URL = pathToFileURL(path.join(TEST_DIR, "..", "lib", "runner.mjs")).href;
const HEADER = "scenario  Lua verdict  files  exit  seconds  result";
const INCOMPLETE = (passed, total, notRun) =>
    `GATE3 VERDICT: INCOMPLETE (passed ${passed} of ${total}; ${notRun} not run: ` +
    "stopped on a setup error)";

const FAST = { VERDICT_TIMEOUT_MS: 300, SETTLE_MIN_MS: 10, SETTLE_MAX_MS: 60, EXIT_TIMEOUT_MS: 60, POLL_MS: 5 };
const SLACK = 300;

const setTimeoutBeforeTheMock = setTimeout;

let count = 0;

function write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
}

function world(t) {
    const dir = path.join(TMP, `flow-${process.pid}-${++count}`);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const pzHome = path.join(dir, "game");
    const repoRoot = path.join(dir, "repo");
    write(path.join(pzHome, "jre64", "bin", "java.exe"), "");
    write(path.join(pzHome, "projectzomboid.jar"), "");
    for (const mod of ["zul", "zul2", "zul_test", "zul_test_dep"]) {
        // The test mods bind zul2_dev, the id the framework has where they are built.
        const require = mod.startsWith("zul_test") ? "require=zul2_dev\n" : "";
        write(path.join(repoRoot, mod, "42", "mod.info"), `id=${mod}\n${require}`);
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

function sink() {
    return {
        text: "",
        write(chunk) {
            this.text += String(chunk);
            return true;
        },
    };
}

function captureErrors(t) {
    const lines = [];
    t.mock.method(console, "error", (...args) => {
        lines.push(...args.map(String));
    });
    return lines;
}

function captureWaits(t) {
    const delays = [];
    t.mock.method(globalThis, "setTimeout", (callback, ms) => {
        delays.push(ms);
        return setTimeoutBeforeTheMock(callback, ms);
    });
    return delays;
}

const LUA = "LOG  : Lua          f:0 st:187,790,844> ";
const NOISE = [
    "LOG  : General      f:0 st:187,690,996> version=42.22.2 <build> integrity=pending demo=false",
    "ERROR: General      f:0 st:187,768,682> AdvancedAnimator$1.visitFileFailed> Exception thrown",
    "\t\tzombie.network.GameServer.main(GameServer.java:816)",
];
const MOD_LINE =
    "LOG  : Lua          f:0 st:187,774,736> [zul_test] load-time print (global print during shared/ file load)";
const RAW = '[ZUL_TEST] RAW side=server GlobalLogLevel=3 PrintHookMode=2 IncludeMods="" ExcludeMods=""';
const STARTED = "LOG  : Network      f:0 st:187,790,832> *** SERVER STARTED ****";
const ZUL_LOG = "26-12-14_06-00-00_ZUL.txt";
const ZUL_LINE = "[SERVER] [INFO] ZUL Framework initialized with sandbox settings\n";
const PRINTS_LOG = "26-12-14_06-00-00_ZUL_Prints.txt";

// The end of the console of a server whose two ports another process held, as a real run of
// game 42.23.0 wrote it (SETUP_SIGNALS in lib/runner.mjs): the anchor of the throw, then the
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

/**
 * The plan of a fake server. A time is in milliseconds after the start of the server; a time
 * the plan does not give is the start itself.
 * @typedef {object} Plan
 * @property {string[]} [console] its lines, written at bootMs; GOOD.console when absent
 * @property {number} [bootMs]
 * @property {Object<string, string>} [logs] a file of Logs/ by its name: its text, written at
 *   bootMs
 * @property {string} [verdict] the word of a VERDICT line, written at verdictMs
 * @property {number} [verdictMs]
 * @property {{ at: number, line: string, name?: string }[]} [more] a line for the console,
 *   or for a log when name is given
 * @property {{ at?: number, code: number }} [end] the server ends by itself
 * @property {"ignore"} [onQuit] keeps it alive after quit
 * @property {number} [quitCode] the code it ends with after quit: 0 when absent
 * @property {number} [quitMs]
 * @property {"survive" | "failed" | "gone"} [onKill] "survive" is a kill that failed and a
 *   server that stays alive; "failed" is a kill that failed and a server that ends by itself
 *   after all, with the code 3; "gone" makes it a process that was seen to end just before
 *   the kill
 * @property {number} [killMs]
 * @property {{ text: string, code: number }} [endWhenSeen] it ends the moment a read of
 *   text() returns that text, as a server that dies in the instant the flow looks at it
 */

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
        const timer = setTimeoutBeforeTheMock(() => {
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

const linesOf = (output) => output.replace(/\n$/, "").split("\n");
const lastLine = (output) => linesOf(output).at(-1);
const report = (...lines) => `${lines.join("\n")}\n`;
const artifactDir = (cfg, id) => path.join(cfg.artifactRoot, id);
const artifactsLine = (cfg) => `artifacts: ${path.resolve(cfg.artifactRoot)}`;

const IDLE_ARGS = ["-e", "setInterval(() => {}, 1000)"];
const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"];
const javaOutput = (cfg, id) => path.join(cfg.artifactRoot, id, "java-output.log");

function fakeHost() {
    const host = new EventEmitter();
    host.exitCodes = [];
    host.exit = (code) => host.exitCodes.push(code);
    return host;
}

async function readOutput(file, ms = 5000) {
    const until = performance.now() + ms;
    for (;;) {
        const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
        if (text.includes("[gate3] exit ") || performance.now() > until) return text;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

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
    const settle = server.sends[0].at - server.wrote(`${LUA}[ZUL_TEST] VERDICT PASS`);
    assert.ok(settle >= FAST.SETTLE_MIN_MS, `${settle} ms`);
    assert.ok(settle <= FAST.SETTLE_MIN_MS + FAST.POLL_MS + SLACK, `${settle} ms`);
    assert.deepEqual(server.kills, []);
    assert.deepEqual(fs.readdirSync(artifactDir(given.cfg, "probe")).sort(), ["Logs", "server-console.txt"]);
    assert.deepEqual(fs.readdirSync(path.join(artifactDir(given.cfg, "probe"), "Logs")), [ZUL_LOG]);
});

test("the test mods reach the server with require=zul2, the id the framework has in a run, their line endings kept", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const dep = path.join(given.cfg.repoRoot, "zul_test_dep", "42", "mod.info");
    write(dep, "id=zul_test_dep\r\nrequire=zul2_dev\r\n");
    await flow(t, given, { probe: plan() }, [scenario("probe")]);
    const copy = (mod) =>
        fs.readFileSync(path.join(given.cfg.cacheDir, "mods", mod, "42", "mod.info"), "utf8");
    assert.equal(copy("zul_test"), "id=zul_test\nrequire=zul2\n");
    assert.equal(copy("zul_test_dep"), "id=zul_test_dep\r\nrequire=zul2\r\n");
});

test("a server that ends before any line of ZUL or of the test mod: a setup error that shows the last console lines", { timeout: 8000 }, async (t) => {
    const given = world(t);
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
    assert.match(run.setupError, /^the server ended after 0 s with code 1, before any line/);
    assert.deepEqual(run.results, []);
    assert.ok(fs.existsSync(path.join(artifactDir(given.cfg, "probe"), "server-console.txt")));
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
            silent: plan({ verdict: null, end: ends }),
        },
        [scenario("lower"), scenario("upper"), scenario("dep"), scenario("silent", { verdict: false })],
    );
    assert.equal(run.code, 1);
    assert.doesNotMatch(run.stdout, /GATE3 setup error/);
    assert.ok(run.stdout.includes("\nlower  none  ok  3  0  FAIL\n"), run.stdout);
    const first = (before) => [`server exited after 0 s with code 3, before ${before}`];
    assert.deepEqual(
        run.results.map((result) => result.failures.slice(0, 1)),
        [first("the verdict"), first("the verdict"), first("the verdict"), first("SERVER STARTED")],
    );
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
        // The server stays alive after its signal, as the engine does in the real runs of 42.23.0.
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
        assert.ok(lines.includes(line) && lines.includes(MOD_LINE), run.stdout);
        assert.deepEqual(run.runner.servers[0].kills, [{ reason: message, outcome: "killed" }]);
        assert.ok(fs.existsSync(path.join(artifactDir(given.cfg, "probe"), "server-console.txt")));
    }
});

test("a port the server could not take is thrown in main too: the console of 2026-12-20 stops the run with the message of the port", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const signal = plan({ verdict: null, more: PORT_FAILURE.map((line) => ({ at: 15, line })) });
    const run = await flow(t, given, { probe: signal }, [scenario("probe")]);
    const message = SIGNALS[2][1];
    assert.equal(run.code, 2);
    assert.equal(lastLine(run.stdout), `GATE3 setup error: ${message}`);
    assert.equal(run.setupError, message);
    assert.deepEqual(run.runner.servers[0].kills, [{ reason: message, outcome: "killed" }]);
    const lines = linesOf(run.stdout);
    const at = lines.indexOf(PORT_FAILURE[1]);
    assert.ok(at > 0, run.stdout);
    assert.deepEqual(lines.slice(at - 1, at - 1 + PORT_FAILURE.length), PORT_FAILURE);
});

test("a setup error in the second scenario: the table, a verdict that is not PASS, then the details and the line", { timeout: 8000 }, async (t) => {
    const [line, message] = SIGNALS[0];
    const stops = plan({ verdict: null, more: [{ at: 15, line }] });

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
    assert.deepEqual(run.results.map((result) => result.id), ["first"]);
    assert.equal(run.setupError, message);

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
            dies: plan({ end: { at: 1, code: 9 } }),
            lives: plan(),
            last: plan({ end: { at: 0, code: 0 } }),
        },
        [scenario("dies"), scenario("lives"), scenario("last")],
    );
    assert.equal(run.code, 1);
    const [dies, lives, last] = run.results;
    assert.deepEqual(dies.failures, ["server ended on its own after 0 s with code 9, before quit"]);
    assert.deepEqual(last.failures, ["server ended on its own after 0 s with code 0, before quit"]);
    assert.ok(run.stdout.includes("\ndies  PASS  ok  9  0  FAIL\n"), run.stdout);
    assert.equal(lives.ok, true);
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
    assert.equal(run.runner.servers.length, 1);
    assert.deepEqual(run.runner.servers[0].kills, [
        { reason: "no verdict within 0.06 s", outcome: "failed" },
        { reason: "the scenario ended while the server was alive", outcome: "failed" },
    ]);
    assert.ok(fs.existsSync(path.join(artifactDir(given.cfg, "probe"), "server-console.txt")));
});

test("the guard of the run folder comes before provision, and a run whose provision fails leaves nothing", { timeout: 8000 }, async (t) => {
    const given = world(t);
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
        assert.equal(asked.pop(), 60_000, `${what}: the wait for the exit after the kill`);
        const shown = `${what}: the flow asked to wait ${asked.join(", ")}`;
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
    assert.ok(server.sends[0].at - server.startedAt < 1500);
    const settle = server.sends[0].at - server.wrote(STARTED);
    assert.ok(settle >= FAST.SETTLE_MIN_MS, `${settle} ms`);
    assert.ok(settle <= FAST.SETTLE_MIN_MS + FAST.POLL_MS + SLACK, `${settle} ms`);
    assert.deepEqual(server.kills, []);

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
    assert.equal(fs.existsSync(given.cfg.artifactRoot), false);
    assert.equal(out.text.includes("artifacts: "), false);
});

test("result.json holds the version of the game, from the console of the first scenario; null without the line", { timeout: 8000 }, async (t) => {
    const REAL =
        "LOG  : General      f:0 st:103,833,513> version=42.23.0 bda9fe80f6 " +
        "integrity=pending demo=false";
    const luaVersion = `${LUA}[ZUL_TEST] PASS C02 version=2.0.0`;
    const withVersion = (version) => [
        REAL.replace("42.23.0", version),
        ...NOISE.slice(1),
        MOD_LINE,
        LUA + RAW,
    ];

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
    const written = fs.readFileSync(path.join(two.cfg.artifactRoot, "result.json"), "utf8");
    assert.ok(written.includes('\n  "gameVersion": "42.23.0",\n  "results": ['), written);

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

    for (const signal of INTERRUPTS) {
        const host = fakeHost();
        const interrupted = createServerRunner(world(t).cfg, host, idle).start(scenario("first"));
        host.emit(signal);
        assert.deepEqual(host.exitCodes, [130], signal);
        assert.deepEqual(clear(), [`GATE3: ${signal}: killed the server of first (pid ${interrupted.pid})`]);
        assert.notEqual((await interrupted.exit).code, 0, "the server is gone");
        assert.deepEqual(host.eventNames(), [], signal);
        host.emit(signal);
        assert.deepEqual(host.exitCodes, [130], signal);
        assert.deepEqual(clear(), []);
    }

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
    const outlived = !(await gone(pid, 1500));
    if (outlived) process.kill(pid);
    assert.equal(code, 1, out + err);
    assert.match(err, /Error: an error of the harness/);
    assert.ok(Number.isInteger(pid) && pid > 0, `the pid of the server: ${JSON.stringify(out)}`);
    assert.ok(err.includes(`GATE3: the harness exited: killed the server of harness (pid ${pid})`), err);
    assert.equal(outlived, false, `the server ${pid} outlived the harness`);

    const given = world(t);
    const host = fakeHost();
    const running = flow(
        t,
        given,
        {},
        [scenario("first"), scenario("second")],
        { ...FAST, VERDICT_TIMEOUT_MS: 10_000 },
        createServerRunner(given.cfg, host, idle),
    );
    const server = children.at(-1);
    assert.ok(Number.isInteger(server?.pid), "the server was started");
    host.emit("SIGINT");
    const flowRun = await running;
    assert.deepEqual(host.exitCodes, [130]);
    assert.deepEqual(flowRun.stderr.split("\n"), [
        `GATE3: SIGINT: killed the server of first (pid ${server.pid})`,
    ]);
    assert.equal(flowRun.code, 2);
    assert.deepEqual(flowRun.results, []);
    assert.match(
        lastLine(flowRun.stdout),
        /^GATE3 setup error: the server ended after 0 s with code \d+, before any line of ZUL/,
    );
    assert.ok(flowRun.stdout.includes("GATE3: the server wrote nothing to the console"), flowRun.stdout);
    assert.deepEqual(host.eventNames(), []);
    assert.equal(children.length, 7);
    assert.deepEqual(stderr, []);
});

function hold(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

test("an interrupt kills the server, and a flow that kills it again before its exit is heard of runs taskkill once, and prints one line", { timeout: 8000 }, async (t) => {
    const given = world(t);
    const host = fakeHost();
    const children = [];
    t.after(() => {
        for (const child of children) child.kill();
    });
    const idle = (_file, _args, options) => {
        const child = spawn(process.execPath, IDLE_ARGS, options);
        children.push(child);
        return child;
    };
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

    assert.deepEqual(host.exitCodes, [130]);
    assert.deepEqual(kills, [server.pid], "taskkill ran once");
    assert.deepEqual(run.stderr.split("\n"), [
        `GATE3: SIGINT: killed the server of first (pid ${server.pid})`,
    ]);
    assert.equal(run.code, 1, run.stdout);
    assert.deepEqual(run.results.map((result) => result.id), ["first"], run.stdout);
    assert.deepEqual(
        run.results[0].failures.slice(0, 1),
        [`no verdict within ${verdictMs / 1000} s`],
    );
    assert.equal(run.results[0].exit, "killed", run.stdout);
});

after(() => {
    try {
        fs.rmdirSync(TMP);
    } catch {}
});
