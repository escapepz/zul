import { test } from "node:test";
import assert from "node:assert/strict";
import { judge } from "../lib/assert.mjs";

const scenario = {
    id: "x",
    verdict: true,
    sandbox: { GlobalLogLevel: 3, PrintHookMode: 2, IncludeMods: "", ExcludeMods: "" },
    expect: {
        console: { has: ["[ZUL_TEST] probe-after-start"], lacks: ["[ZUL] identity mismatch"] },
        logs: {
            "_ZUL.txt": { exists: true, has: ["ZUL Framework initialized"] },
            "_ZUL_Prints.txt": { exists: false },
        },
    },
};
const RAW = '[ZUL_TEST] RAW side=server GlobalLogLevel=3 PrintHookMode=2 IncludeMods="" ExcludeMods="" loaded=true hook=unified';
const evidence = (over = {}) => ({
    console: RAW + "\n[ZUL_TEST] probe-after-start",
    logs: new Map([["2026-12-13_14-52_ZUL.txt", "[SERVER] [INFO] ZUL Framework initialized with sandbox settings"]]),
    verdict: "PASS",
    forced: false,
    ...over,
});
const cfg = { strictExit: false };
// The two shapes a Lua print has in the two files the console text is made of. The DebugLog
// file repeats every line of the console file, with a timestamp in front and a period at the end.
const CONSOLE_FILE = "LOG  : Lua          f:0 st:135,338,359> ";
const DEBUG_LOG = "[13-12-26 14:56:53.052] LOG  : Lua          f:0 st:135,338,359> ";
const bothFiles = (lines) =>
    lines.map((line) => CONSOLE_FILE + line).join("\n") +
    "\n" +
    lines.map((line) => DEBUG_LOG + line + ".").join("\n");

test("passes when every expectation holds", () => {
    const r = judge(scenario, evidence(), cfg);
    assert.equal(r.ok, true);
    assert.deepEqual(r.failures, []);
});

test("names the line that is missing", () => {
    const r = judge(scenario, evidence({ logs: new Map([["x_ZUL.txt", "nothing"]]) }), cfg);
    assert.equal(r.ok, false);
    assert.deepEqual(r.failures, ['log _ZUL.txt must have "ZUL Framework initialized"']);
});

test("verdict PASS with a missing probe is a failure that names the probe", () => {
    const r = judge(scenario, evidence({ console: RAW }), cfg);
    assert.deepEqual(r.failures, ['console must have "[ZUL_TEST] probe-after-start"']);
});

test("the RAW line must show the values that were written", () => {
    const r = judge(
        scenario,
        evidence({ console: evidence().console.replace("GlobalLogLevel=3", "GlobalLogLevel=4") }),
        cfg,
    );
    assert.deepEqual(r.failures, ["RAW line: expected GlobalLogLevel=3, got GlobalLogLevel=4"]);
});

test("collects every failure, verdict first, and never stops at the first", () => {
    assert.deepEqual(judge(scenario, evidence({ console: "", verdict: null }), cfg).failures, [
        "verdict: PASS expected, got no verdict line",
        "RAW line: not found",
        'console must have "[ZUL_TEST] probe-after-start"',
    ]);
});

test("a verdict other than PASS fails", () => {
    assert.deepEqual(judge(scenario, evidence({ verdict: "FAIL" }), cfg).failures, [
        "verdict: PASS expected, got FAIL",
    ]);
});

test("two VERDICT lines are a failure", () => {
    const lines = [RAW, "[ZUL_TEST] probe-after-start", "[ZUL_TEST] VERDICT PASS", "[ZUL_TEST] VERDICT PASS"];
    assert.deepEqual(judge(scenario, evidence({ console: lines.join("\n") }), cfg).failures, [
        "verdict: 2 VERDICT lines, expected 1",
    ]);
});

test("two SUMMARY lines are a failure", () => {
    const summary = "[ZUL_TEST] SUMMARY side=server passed=18 failed=0";
    const lines = [RAW, "[ZUL_TEST] probe-after-start", summary, summary, "[ZUL_TEST] VERDICT PASS"];
    assert.deepEqual(judge(scenario, evidence({ console: lines.join("\n") }), cfg).failures, [
        "verdict: 2 SUMMARY lines, expected 1",
    ]);
});

test("the numbers of the RAW line compare as numbers", () => {
    const consoleText = evidence()
        .console.replace("GlobalLogLevel=3", "GlobalLogLevel=3.0")
        .replace("PrintHookMode=2", "PrintHookMode=2.0");
    const r = judge(scenario, evidence({ console: consoleText }), cfg);
    assert.equal(r.ok, true);
    assert.deepEqual(r.failures, []);
});

test("one suite run is one verdict in the shapes of the two files", () => {
    const lines = [RAW, "[ZUL_TEST] probe-after-start", "[ZUL_TEST] VERDICT PASS"];
    const r = judge(scenario, evidence({ console: bothFiles(lines) }), cfg);
    assert.equal(r.ok, true);
    assert.deepEqual(r.failures, []);
});

test("a second verdict in one file only is two verdicts", () => {
    const lines = [RAW, "[ZUL_TEST] probe-after-start", "[ZUL_TEST] VERDICT PASS"];
    const consoleText = bothFiles(lines) + "\n" + DEBUG_LOG + "[ZUL_TEST] VERDICT PASS.";
    assert.deepEqual(judge(scenario, evidence({ console: consoleText }), cfg).failures, [
        "verdict: 2 VERDICT lines, expected 1",
    ]);
});

test("a failed expectation names the lines that came closest", () => {
    const r = judge(scenario, evidence({ console: RAW + "\n[ZUL_TEST] probe-after-the-start" }), cfg);
    const failure = 'console must have "[ZUL_TEST] probe-after-start"';
    assert.deepEqual(r.failures, [failure]);
    assert.deepEqual(r.closest, [{ failure, lines: ["[ZUL_TEST] probe-after-the-start", RAW] }]);
});

test("a killed server fails only under strictExit", () => {
    assert.deepEqual(judge(scenario, evidence({ forced: true }), cfg).failures, []);
    assert.deepEqual(judge(scenario, evidence({ forced: true }), { strictExit: true }).failures, [
        "server was killed",
    ]);
});

test("a log that must not exist", () => {
    const logs = new Map([
        ["x_ZUL.txt", "[SERVER] [INFO] ZUL Framework initialized with sandbox settings"],
        ["x_ZUL_Prints.txt", "captured"],
    ]);
    assert.deepEqual(judge(scenario, evidence({ logs }), cfg).failures, ["log _ZUL_Prints.txt must not exist"]);
});
