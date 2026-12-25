import { after, test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    createConsoleReader,
    createServerRunner,
    newPassword,
    serverArgs,
    setupErrorOf,
} from "../lib/runner.mjs";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(TEST_DIR, "..", "..", "..", ".tmp", "gate3", "unit");

let count = 0;

function scratch(t) {
    const dir = path.join(TMP, `runner-${process.pid}-${++count}`);
    fs.mkdirSync(dir, { recursive: true });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function captureErrors(t) {
    const lines = [];
    t.mock.method(console, "error", (...args) => {
        lines.push(...args.map(String));
    });
    return lines;
}

const GENERAL = "LOG  : General      f:0 st:187,";

// The signals that can interrupt the harness while a server runs, and what the host
// listens for then: one listener per signal, and one for the exit.
const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"];
const LISTENED = [...INTERRUPTS, "exit"].sort();

const NOISE = [
    `${GENERAL}690,858> SLF4J(W): No SLF4J providers were found.`,
    `${GENERAL}690,996> version=42.22.2 <build> integrity=pending demo=false`,
    `${GENERAL}728,479> loading zul2`,
    `${GENERAL}728,481> mod "zul2" overrides media/lua/shared/translate/en/sandbox.json`,
    "ERROR: General      f:0 st:187,736,083 at FluidContainerScript.load           > " +
        "Sanitizing container name 'Large Bucket', name may not contain whitespaces.",
    "ERROR: General      f:0 st:187,768,682> AdvancedAnimator$1.visitFileFailed> Exception thrown",
    "\tjava.nio.file.NoSuchFileException: <cacheDir>\\Workshop\\gate3\\Contents\\mods\\zul2\\" +
        "common\\media\\AnimSets at WindowsException.translateToIOException(null:-1).",
    "\tStack trace:",
    "\t\tjava.base/sun/nio/fs/WindowsException.translateToIOException(Unknown Source)",
    "\t\tzombie.core.skinnedmodel.advancedanimation.AdvancedAnimator.searchFolders(AdvancedAnimator.java:805)",
    "\t\tzombie.network.GameServer.main(GameServer.java:816)",
    "\t\tzombie.core.skinnedmodel.advancedanimation.AdvancedAnimator.loadModMedia(AdvancedAnimator.java:868)",
    "ERROR: General      f:0 st:187,768,682> AdvancedAnimator$1.visitFileFailed> Exception thrown",
    "\tjava.nio.file.NoSuchFileException: <cacheDir>\\Workshop\\gate3\\Contents\\mods\\zul2\\" +
        "42\\media\\AnimSets at WindowsException.translateToIOException(null:-1).",
    'WARN : Lua          f:0 st:187,774,428 at Lua(Vanilla).ISInventoryTransferUtil> ' +
        'require("ISUI/PlayerData/ISPlayerData") failed',
    "LOG  : Lua          f:0 st:187,774,736> [zul_test] load-time print (global print during shared/ file load)",
    "LOG  : Lua          f:0 st:187,774,761> [zul_test_dep] load-time print",
    "ERROR: Sound        f:0 st:187,776,642 at BrokenFences.addBrokenTiles         > " +
        "Missing ThumpSound for breakable object fencing_01_1",
    "ERROR: General      f:0 st:187,777,484 at CraftRecipeComponentScript.getIconTexture> " +
        "CraftRecipeComponentScript: Recipe Piano missing UiConfigScript - falling back to " +
        "SpriteConfigScript first world object face for recipe icon",
    "ERROR: WorldGen     f:0 st:187,779,226> IsoPropertyType.lookupOrDefaultStr> Exception thrown",
    "\tzombie.core.properties.IsoPropertyType$IsoPropertyTypeNotFoundException: " +
        "Property Name not found: WindowShape at IsoPropertyType.lookup(IsoPropertyType.java:277). " +
        "Message: Property Name not found: WindowShape",
    "\tStack trace:",
    "\t\tzombie.core.properties.IsoPropertyType.lookup(IsoPropertyType.java:277)",
    "\t\tzombie.core.properties.IsoPropertyType.lookupOrDefaultStr(IsoPropertyType.java:285)",
    "LOG  : Network      f:0 st:187,790,832> *** SERVER STARTED ****",
    "LOG  : Lua          f:0 st:187,790,844> [ZUL_TEST] PASS S_SERVER effectiveLevel=30",
    'LOG  : Lua          f:0 st:187,790,844> [ZUL_TEST] RAW side=server GlobalLogLevel=3 ' +
        'PrintHookMode=2 IncludeMods="" ExcludeMods="" loaded=true hook=unified',
    "ERROR: Lua          f:0 st:187,785,768 at Lua(Vanilla).handleMannequinZone    > " +
        "ERROR: Mannequin zone missing properties in media/maps/Muldraugh, KY/objects.lua " +
        "coords: 13583, 1299, 0",
    'LOG  : General      f:1 st:187,787,539> 111ERROR: not adding suspicious zone "" "Nav" ' +
        "8343,12316,0 2244x18",
    "ERROR: General      f:0 st:187,788,100 at Basements.mergeRoomsOntoMetaCell    > " +
        "duplicate RoomDef.metaID for room at 10707,9484,0",
    "LOG  : Lua          f:0 st:187,790,853> [ZUL_TEST] SUMMARY side=server passed=18 failed=0",
    "LOG  : Lua          f:0 st:187,790,853> [ZUL_TEST] VERDICT PASS",
    'LOG  : General      f:33 st:187,806,518> command entered via server console (System.in): "quit"',
    "LOG  : General      f:34 st:187,816,542> Shutdown handling finished",
].join("\r\n");

const DEBUG_LOG =
    `[14-12-26 05:29:23.001] ${GENERAL}768,682> AdvancedAnimator$1.visitFileFailed> Exception thrown.\r\n`;

// The end of the console of a server whose two ports another process held: the last seven
// lines of the console file of the run of 2026-12-20 20:32, game 42.23.0. About 90 seconds
// after the start of the server, the world being loaded before the network, the ports are
// taken and `UdpEngine.<init>` throws, in GameServer.main: the anchor of the throw, then the
// exception of the port under it, with its stack trace. The line of the exception ends with
// a space.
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
const ANCHOR = PORT_FAILURE[1];
const PORT_LINE = PORT_FAILURE[2];
const PORT_MESSAGE =
    "the server could not take its ports 16300 and 16301 (Connection Startup Failed): " +
    "is another server running?";

const SIGNALS = [
    [
        `${GENERAL}690,858> Error: unknown option '-nope'`,
        "the server rejected an option (see server-console.txt)",
    ],
    ["Enter new administrator password:", "the server asks for an administrator password"],
    [PORT_LINE, PORT_MESSAGE],
    [ANCHOR, "the server threw in main (see server-console.txt)"],
];

const PORT = 16300;

const BRIEF_ARGS = ["-e", "setTimeout(() => process.exit(3), 150)"];
function launchBrief() {
    let child;
    const launch = (_file, _args, options) => {
        child = spawn(process.execPath, BRIEF_ARGS, options);
        return child;
    };
    return { launch, child: () => child };
}

class FakeChild extends EventEmitter {
    constructor() {
        super();
        this.pid = 0;
        this.stdout = new EventEmitter();
        this.stderr = new EventEmitter();
        this.stdin = new EventEmitter();
    }
}

class FakeHost extends EventEmitter {
    constructor() {
        super();
        this.exitCodes = [];
    }

    exit(code) {
        this.exitCodes.push(code);
    }
}

const SCENARIO = { id: "probe", title: "a scenario of the unit test" };

function runnerCfg(dir) {
    const pzHome = path.join(dir, "game");
    fs.mkdirSync(pzHome, { recursive: true });
    return {
        pzHome,
        cacheDir: path.join(dir, "cache"),
        artifactRoot: path.join(dir, "run"),
        javaArgs: ["-Xmx1g"],
        serverName: "zul_gate3",
        port: 16300,
        adminUser: "admin",
    };
}

// The helper makes the folder of scratch(t), for the sake of its after hook. A test that goes
// red before its tail skips the close of its streams there; the hook lets the exits be heard
// of and waits for that close, or the errors of the streams that open too late would be seen
// by the next test. Node runs the after hooks of a test in the order of their registration,
// so the hook is registered before the folder gets its own, which removes it. It costs
// nothing when the body got to its tail first.
function fakeKills(t, makeCfg) {
    const streams = [];
    const openStream = fs.createWriteStream.bind(fs);
    t.mock.method(fs, "createWriteStream", (file, options) => {
        const stream = openStream(file, options);
        streams.push(stream);
        return stream;
    });
    const starts = [];
    const closed = () =>
        Promise.all(
            streams.map((stream) =>
                stream.closed ? null : new Promise((resolve) => stream.once("close", resolve)),
            ),
        );
    t.after(async () => {
        for (const { child } of starts) child.emit("close", 1);
        await Promise.all(starts.map(({ run }) => run.exit));
        await closed();
    });
    const cfg = makeCfg(scratch(t));
    let number = 0;
    return {
        starts,
        start(taskkill) {
            const host = new FakeHost();
            const child = new FakeChild();
            const asked = [];
            const root = path.join(cfg.artifactRoot, String(++number));
            const run = createServerRunner(
                { ...cfg, artifactRoot: root },
                host,
                () => child,
                (pid) => {
                    assert.equal(pid, 0, "the pid of the process the runner started, and no other");
                    asked.push(pid);
                    return taskkill(pid);
                },
            ).start(SCENARIO);
            const log = path.join(root, "probe", "java-output.log");
            const made = { host, run, child, asked, log };
            starts.push(made);
            return made;
        },
        closed,
    };
}

test("serverArgs: eleven tokens, an equals sign on -cachedir only, two different ports", () => {
    const args = serverArgs(
        { cacheDir: "cache dir with spaces", serverName: "zul_gate3", port: 16300, adminUser: "admin" },
        "a-password",
    );
    assert.deepEqual(args, [
        "-cachedir=cache dir with spaces",
        "-servername",
        "zul_gate3",
        "-port",
        "16300",
        "-udpport",
        "16301",
        "-adminusername",
        "admin",
        "-adminpassword",
        "a-password",
    ]);
    assert.equal(args.length, 11);
    assert.deepEqual(
        args.filter((arg) => arg.includes("=")),
        ["-cachedir=cache dir with spaces"],
    );
    for (const option of ["-servername", "-port", "-udpport", "-adminusername", "-adminpassword"]) {
        assert.equal(args[args.indexOf(option) + 1].startsWith("-"), false, option);
    }
    assert.notEqual(args[4], args[6]);
    const other = serverArgs({ cacheDir: "c", serverName: "s", port: 20000, adminUser: "u" }, "p");
    assert.deepEqual(other.slice(3, 7), ["-port", "20000", "-udpport", "20001"]);
});

test("the administrator password of a start: sixteen hex characters, a new one every time", () => {
    const first = newPassword();
    assert.match(first, /^[0-9a-f]{16}$/);
    assert.equal(first.startsWith("-"), false);
    assert.notEqual(first, newPassword());
});

test("setupErrorOf: the noise of a clean start holds no signal, its Exception thrown lines neither", () => {
    assert.equal(setupErrorOf(NOISE, PORT), null);
    assert.equal(setupErrorOf(NOISE + "\r\n" + DEBUG_LOG, PORT), null);
    assert.match(NOISE, /^ERROR: /m);
    assert.match(NOISE, /Exception thrown\r\n/);
    assert.match(NOISE, /GameServer\.main\(GameServer\.java:816\)/);
    assert.equal(NOISE.includes("Connection Startup Failed"), false);
});

test("setupErrorOf: each of the four signals behind the header of the engine, in both files", () => {
    for (const [line, message] of SIGNALS) {
        assert.equal(setupErrorOf(NOISE + "\r\n" + line, PORT), message, line);
        assert.equal(setupErrorOf(line, PORT), message, line);
        const copy = `[14-12-26 05:29:23.001] ${line}.`;
        assert.equal(setupErrorOf(copy, PORT), message, copy);
    }
});

test("setupErrorOf: the message of the port signal names the two ports of the run", () => {
    const [line] = SIGNALS[2];
    assert.equal(
        setupErrorOf(line, 20000),
        "the server could not take its ports 20000 and 20001 (Connection Startup Failed): " +
            "is another server running?",
    );
    assert.equal(setupErrorOf("Connection Startup Failed", PORT), PORT_MESSAGE);
});

test("setupErrorOf: of the signals the text holds, the first row of the table wins", () => {
    const rows = (from) => SIGNALS.slice(from).map(([line]) => line).join("\r\n");
    assert.equal(setupErrorOf(NOISE + "\r\n" + rows(0), PORT), SIGNALS[0][1]);
    assert.equal(setupErrorOf(NOISE + "\r\n" + rows(1), PORT), SIGNALS[1][1]);
    // The last two rows in the order of the table, the port line over the anchor: the port.
    assert.equal(setupErrorOf(NOISE + "\r\n" + rows(2), PORT), SIGNALS[2][1]);
    assert.equal(setupErrorOf(SIGNALS[3][0], PORT), SIGNALS[3][1]);
});

test("setupErrorOf: a port the server could not take is thrown in main too: both signals give the message of the port", () => {
    // The console of the run: the block as the engine wrote it.
    assert.equal(setupErrorOf(NOISE + "\r\n" + PORT_FAILURE.join("\r\n"), PORT), PORT_MESSAGE);
    // The anchor and the line of the port, in either order: the order of the table decides,
    // not that of the text.
    assert.equal(setupErrorOf(`${ANCHOR}\r\n${PORT_LINE}`, PORT), PORT_MESSAGE);
    assert.equal(setupErrorOf(`${PORT_LINE}\r\n${ANCHOR}`, PORT), PORT_MESSAGE);
    // Each alone.
    assert.equal(setupErrorOf(PORT_LINE, PORT), PORT_MESSAGE);
    assert.equal(setupErrorOf(ANCHOR, PORT), SIGNALS[3][1]);
    // The copy in the DebugLog file, as the engine wrote it there: an entry for the line
    // before, and one for the throw. Each entry has its timestamp in front of its first line
    // and its period after its last; the four lines between the anchor and the last have neither.
    const copy =
        `[20-12-26 20:33:40.245] ${PORT_FAILURE[0]}.\r\n` +
        `[20-12-26 20:33:40.351] ${PORT_FAILURE.slice(1).join("\r\n")}.`;
    assert.equal(setupErrorOf(copy, PORT), PORT_MESSAGE);
});

test("setupErrorOf: the last row is anchored on GameServer.main>, on one line", () => {
    assert.equal(setupErrorOf(SIGNALS[3][0]), SIGNALS[3][1]);
    assert.equal(
        setupErrorOf(
            "ERROR: General      f:0 st:187,768,682> zombie.network.GameServer.main> Exception thrown",
        ),
        SIGNALS[3][1],
    );
    for (const logger of [
        "AdvancedAnimator$1.visitFileFailed",
        "IsoPropertyType.lookupOrDefaultStr",
        "GameServer",
        "GameServer.mainExtra",
    ]) {
        assert.equal(
            setupErrorOf(`ERROR: General      f:0 st:187,768,682> ${logger}> Exception thrown`),
            null,
            logger,
        );
    }
    assert.equal(
        setupErrorOf(
            `${GENERAL}690,858> GameServer.main> at zombie.network.GameServer.main(GameServer.java:816)\r\n` +
                `${GENERAL}690,858> Other.main> Exception thrown`,
        ),
        null,
    );
});

test("the text layer: the console file, then the DebugLog copy; the last verdict", (t) => {
    const dir = scratch(t);
    const logsDir = path.join(dir, "Logs");
    fs.mkdirSync(logsDir);
    const consoleFile = path.join(dir, "server-console.txt");
    const debugLog = path.join(logsDir, "2026-12-14_05-29_DebugLog-server.txt");
    const reader = createConsoleReader(consoleFile, logsDir);
    assert.equal(reader.text(), "");
    assert.equal(reader.verdict(), null);
    assert.equal(reader.setupError(), null);

    const lua = (message) => `LOG  : Lua          f:0 st:187,790,853> [ZUL_TEST] VERDICT ${message}`;
    fs.writeFileSync(consoleFile, `${NOISE}\r\n${lua("PASS")}\r\n`);
    assert.equal(reader.verdict(), "PASS");
    fs.writeFileSync(debugLog, `[14-12-26 05:30:52.001] ${lua("PASS")}.\r\n`);
    const both = reader.text();
    assert.ok(both.startsWith(`${NOISE}\r\n${lua("PASS")}\r\n[14-12-26 05:30:52.001] `), both.slice(-80));
    assert.equal(reader.verdict(), "PASS");
    assert.equal(reader.setupError(), null);
    assert.equal(reader.text(), both);
    fs.appendFileSync(consoleFile, `${lua("FAIL")}\r\n`);
    fs.appendFileSync(debugLog, `[14-12-26 05:30:52.002] ${lua("FAIL")}.\r\n`);
    assert.equal(reader.verdict(), "FAIL");
});

test("the listeners last as long as the run, and never touch a process that was seen to end", { timeout: 20000 }, async (t) => {
    const stderr = captureErrors(t);
    const host = new FakeHost();
    const brief = launchBrief();
    const run = createServerRunner(runnerCfg(scratch(t)), host, brief.launch).start(SCENARIO);
    t.after(() => brief.child()?.kill());
    assert.deepEqual([...host.eventNames()].sort(), LISTENED);

    assert.deepEqual(await run.exit, { code: 3, seconds: 0 });
    assert.deepEqual(host.eventNames(), []);
    host.emit("SIGINT");
    host.emit("exit");
    assert.deepEqual(host.exitCodes, []);
    assert.deepEqual(stderr, []);
    assert.deepEqual(
        run.kill("too late"),
        { outcome: "ended", failure: null },
        "a process that was seen to end is left alone",
    );
});

test("an interrupt with no server to kill still ends the harness with 130", { timeout: 20000 }, async (t) => {
    const stderr = captureErrors(t);
    const host = new FakeHost();
    const run = createServerRunner(runnerCfg(scratch(t)), host).start(SCENARIO);
    assert.equal(run.pid, null);
    assert.deepEqual([...host.eventNames()].sort(), LISTENED);
    host.emit("SIGINT");
    assert.deepEqual(host.exitCodes, [130]);
    assert.deepEqual(stderr.splice(0), ["GATE3: SIGINT: no server was running"]);
    assert.deepEqual(host.eventNames(), []);

    assert.deepEqual(await run.exit, { code: null, seconds: 0 });
    assert.match(run.setupError(), /the server could not be started: spawn .*java\.exe ENOENT/);
    assert.deepEqual(run.kill("nothing to kill"), { outcome: "ended", failure: null });
    assert.doesNotThrow(() => run.send("quit"));
    assert.equal(run.text(), "");
    assert.equal(run.verdict(), null);
    assert.deepEqual(stderr, []);
});

test("what the harness says of a kill: killed only when taskkill ended the server, could not end the server when it failed", async (t) => {
    const stderr = captureErrors(t);
    const kills = fakeKills(t, runnerCfg);
    const start = kills.start;
    const PID = "(pid 0)";
    const ALIVE = "; it may still be alive (taskkill: exit 1)";

    const ended = start(() => null);
    assert.deepEqual(ended.run.kill("a test"), { outcome: "killed", failure: null });
    assert.deepEqual(stderr.splice(0), [], "a kill that went well is not news");
    for (const signal of INTERRUPTS) {
        const { host } = start(() => null);
        host.emit(signal);
        assert.deepEqual(host.exitCodes, [130], signal);
        assert.deepEqual(stderr.splice(0), [`GATE3: ${signal}: killed the server of probe ${PID}`]);
        assert.deepEqual(host.eventNames(), []);
    }
    const exiting = start(() => null);
    exiting.host.emit("exit");
    assert.deepEqual(stderr.splice(0), [`GATE3: the harness exited: killed the server of probe ${PID}`]);

    const refuses = () => "exit 1";
    const failed = start(refuses);
    assert.deepEqual(failed.run.kill("a test"), { outcome: "failed", failure: "exit 1" });
    assert.deepEqual(stderr.splice(0), [`GATE3: could not end the server of probe ${PID}${ALIVE}`]);
    for (const signal of INTERRUPTS) {
        const { host } = start(refuses);
        host.emit(signal);
        assert.deepEqual(host.exitCodes, [130], signal);
        assert.deepEqual(
            stderr.splice(0),
            [`GATE3: ${signal}: could not end the server of probe ${PID}${ALIVE}`],
        );
        assert.deepEqual(host.eventNames(), []);
    }
    const leaving = start(refuses);
    leaving.host.emit("exit");
    assert.deepEqual(
        stderr.splice(0),
        [`GATE3: the harness exited: could not end the server of probe ${PID}${ALIVE}`],
    );

    for (const { child } of kills.starts) child.emit("close", 1);
    await Promise.all(kills.starts.map(({ run }) => run.exit));
    await kills.closed();
    assert.deepEqual(stderr.splice(0), [], "nothing else on the error stream");
    const log = fs.readFileSync(leaving.log, "utf8");
    assert.ok(
        log.includes("[gate3] kill: the harness exited\n[gate3] kill failed: exit 1\n"),
        log,
    );
});

test("a process the runner killed is not killed again while its exit is not heard of: one taskkill, and the second kill says killed", async (t) => {
    const stderr = captureErrors(t);
    const kills = fakeKills(t, runnerCfg);
    const PID = "(pid 0)";
    const KILLED = { outcome: "killed", failure: null };
    const start = () => {
        let calls = 0;
        return kills.start(() => [null, "exit 128"][calls++]);
    };

    const interrupted = start();
    interrupted.host.emit("SIGINT");
    assert.deepEqual(stderr.splice(0), [`GATE3: SIGINT: killed the server of probe ${PID}`]);
    assert.deepEqual(
        interrupted.run.kill("the scenario ended while the server was alive"),
        KILLED,
        "the second kill says what the first did",
    );
    assert.deepEqual(interrupted.asked, [0], "taskkill ran once for one process");
    assert.deepEqual(stderr.splice(0), [], "no line says the kill failed");

    const signalled = start();
    assert.deepEqual(signalled.run.kill("a test"), KILLED);
    signalled.host.emit("SIGTERM");
    assert.deepEqual(signalled.host.exitCodes, [130]);
    assert.deepEqual(stderr.splice(0), [`GATE3: SIGTERM: killed the server of probe ${PID}`]);
    const leaving = start();
    assert.deepEqual(leaving.run.kill("a test"), KILLED);
    leaving.host.emit("exit");
    assert.deepEqual(
        stderr.splice(0),
        [`GATE3: the harness exited: killed the server of probe ${PID}`],
    );
    assert.deepEqual([signalled.asked, leaving.asked], [[0], [0]], "one taskkill each");

    const refusing = kills.start(() => "exit 1");
    const FAILED = { outcome: "failed", failure: "exit 1" };
    assert.deepEqual(refusing.run.kill("a test"), FAILED);
    assert.deepEqual(refusing.run.kill("once more"), FAILED);
    assert.deepEqual(refusing.asked, [0, 0], "taskkill ran again");
    const ALIVE =
        `GATE3: could not end the server of probe ${PID}; ` +
        "it may still be alive (taskkill: exit 1)";
    assert.deepEqual(stderr.splice(0), [ALIVE, ALIVE]);

    for (const { child } of kills.starts) child.emit("close", 1);
    await Promise.all(kills.starts.map(({ run }) => run.exit));
    assert.deepEqual(interrupted.run.kill("too late"), { outcome: "ended", failure: null });
    assert.deepEqual(interrupted.asked, [0]);
    await kills.closed();
    assert.deepEqual(stderr.splice(0), [], "nothing else on the error stream");
});

test("a process taskkill does not find is one that ended by itself in the instant before: the kill says ended, and no line says the server may still be alive", async (t) => {
    const stderr = captureErrors(t);
    const kills = fakeKills(t, runnerCfg);
    const start = () => kills.start(() => "exit 128");

    const gone = start();
    assert.deepEqual(gone.run.kill("a test"), { outcome: "ended", failure: null });
    assert.deepEqual(stderr.splice(0), [], "no line says the server may still be alive");

    for (const signal of INTERRUPTS) {
        const { host } = start();
        host.emit(signal);
        assert.deepEqual(host.exitCodes, [130], signal);
        assert.deepEqual(stderr.splice(0), [`GATE3: ${signal}: no server was running`]);
    }
    const leaving = start();
    leaving.host.emit("exit");
    assert.deepEqual(stderr.splice(0), []);

    for (const { child } of kills.starts) child.emit("close", 0);
    await Promise.all(kills.starts.map(({ run }) => run.exit));
    await kills.closed();
    const log = fs.readFileSync(gone.log, "utf8");
    assert.ok(log.includes("[gate3] kill: a test\n[gate3] kill failed: exit 128\n"), log);
    assert.deepEqual(stderr.splice(0), [], "nothing else on the error stream");
});

after(() => {
    try {
        fs.rmdirSync(TMP);
    } catch {}
});
