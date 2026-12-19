import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, loadConfig } from "../lib/config.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const UNIT = path.join(REPO, ".tmp", "gate3", "unit");
let gameCount = 0;

function fakeGame(t) {
    const dir = path.join(UNIT, `game-${process.pid}-${++gameCount}`);
    for (const f of ["jre64/bin/java.exe", "projectzomboid.jar"]) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), "");
    }
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

test("pzHome comes from the flag, then the environment, then the local file", (t) => {
    const a = fakeGame(t);
    const b = fakeGame(t);
    const run = (flags, env, localConfig) => loadConfig({ flags, env, repoRoot: REPO, localConfig });
    assert.equal(run(parseArgs([]), {}, { pzHome: a, workshopOut: "x" }).pzHome, a);
    assert.equal(run(parseArgs([]), { PZ_HOME: b }, { pzHome: a, workshopOut: "x" }).pzHome, b);
    assert.equal(run(parseArgs(["--pzhome", a]), { PZ_HOME: b }, { pzHome: a, workshopOut: "x" }).pzHome, a);
});

test("pzHome is required", () => {
    assert.throws(
        () => loadConfig({ flags: parseArgs([]), env: {}, repoRoot: REPO, localConfig: {} }),
        /pzHome is not set/,
    );
});

test("workshopOut is required unless --from-source", (t) => {
    const local = { pzHome: fakeGame(t) };
    assert.throws(
        () => loadConfig({ flags: parseArgs([]), env: {}, repoRoot: REPO, localConfig: local }),
        /workshopOut is not set/,
    );
    assert.equal(
        loadConfig({ flags: parseArgs(["--from-source"]), env: {}, repoRoot: REPO, localConfig: local }).fromSource,
        true,
    );
});

test("a port outside 1024-65534 is a setup error", (t) => {
    const local = { pzHome: fakeGame(t), workshopOut: "x" };
    assert.throws(
        () => loadConfig({ flags: parseArgs(["--port", "80"]), env: {}, repoRoot: REPO, localConfig: local }),
        /port must be 1024-65534, got 80/,
    );
});

test("the defaults: cache dir, port, heap, the filter", (t) => {
    const local = { pzHome: fakeGame(t), workshopOut: "x" };
    const cfg = loadConfig({ flags: parseArgs(["disabled", "permod"]), env: {}, repoRoot: REPO, localConfig: local });
    assert.equal(cfg.cacheDir, path.join(REPO, ".tmp", "gate3", "cache"));
    assert.equal(cfg.port, 16300);
    assert.deepEqual(cfg.javaArgs, ["-Xms512m", "-Xmx3072m"]);
    assert.deepEqual(cfg.filter, ["disabled", "permod"]);
    assert.equal(cfg.serverName, "zul_gate3");
});

test("an unknown flag is a setup error", () => {
    assert.throws(() => parseArgs(["--nope"]), /unknown flag: --nope/);
});

test("a flag without a value is a setup error", () => {
    assert.throws(() => parseArgs(["--port"]), /missing value for flag: --port/);
});

// The folder of the scratch files goes when the last test file is done with it.
after(() => {
    try {
        fs.rmdirSync(UNIT);
    } catch {
        // Another test file still has its scratch files in it, or it is gone already.
    }
});
