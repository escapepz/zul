import { test } from "node:test";
import assert from "node:assert/strict";
import { formatReport, exitCode } from "../lib/report.mjs";

test("a missing ok is not a pass, and an empty list fails", () => {
    const silent = { id: "x", lua: "PASS", files: "ok", exit: 0, seconds: 1, result: "PASS" };
    assert.equal(exitCode([silent], null), 1);
    assert.ok(formatReport("scenario", [silent]).endsWith("GATE3 VERDICT: FAIL (passed 0 of 1)\n"));
    assert.equal(exitCode([], null), 1);
    assert.equal(formatReport("scenario", []), "scenario\nGATE3 VERDICT: FAIL (passed 0 of 0)\n");
    // The control: a result that says it passed is one.
    assert.equal(exitCode([{ ...silent, ok: true }], null), 0);
    assert.ok(formatReport("scenario", [{ ...silent, ok: true }]).endsWith("GATE3 VERDICT: PASS\n"));
});

const HEADER = "scenario  Lua verdict  files  exit  seconds  result";
// An output as the flow writes it: its lines, each with its line break.
const report = (...lines) => `${lines.join("\n")}\n`;
// A result as run.mjs keeps it: the columns of the table, then whether it passed.
const result = (id, ok) => ({
    id,
    lua: "PASS",
    files: "ok",
    exit: 0,
    seconds: 1,
    result: ok ? "PASS" : "FAIL",
    ok,
    failures: ok ? [] : ["no verdict within 300 s"],
    closest: [],
});
// The verdict of a run that stopped on a setup error: what passed, of how many, and how many
// scenarios have no result.
const INCOMPLETE = (passed, total, notRun) =>
    `GATE3 VERDICT: INCOMPLETE (passed ${passed} of ${total}; ${notRun} not run: ` +
    "stopped on a setup error)";
// A run of two scenarios that stopped on a setup error.
const stopped = { total: 2, why: "stopped on a setup error" };

test("a run that stopped on a setup error is INCOMPLETE, whatever passed: never PASS", () => {
    // The first passed, then the setup error: that is not a pass, and the scenario that has
    // no result is counted as not run.
    const one = [result("a", true)];
    assert.equal(
        formatReport(HEADER, one, stopped),
        report(HEADER, "a  PASS  ok  0  1  PASS", INCOMPLETE(1, 2, 1)),
    );
    // Nothing ran: the header, and the verdict that says so.
    assert.equal(formatReport(HEADER, [], stopped), report(HEADER, INCOMPLETE(0, 2, 2)));
    // The first failed before the setup error: its block, and INCOMPLETE still, not FAIL.
    // None passed, one failed and one has no result.
    assert.equal(
        formatReport(HEADER, [result("a", false)], stopped),
        report(
            HEADER,
            "a  PASS  ok  0  1  FAIL",
            "FAIL a",
            "    no verdict within 300 s",
            INCOMPLETE(0, 2, 1),
        ),
    );
    // The exit code says what ended the run.
    for (const results of [one, [], [result("a", false)]]) assert.equal(exitCode(results, stopped), 2);

    // The control: the same results of a run that went to its end.
    assert.equal(
        formatReport(HEADER, one),
        report(HEADER, "a  PASS  ok  0  1  PASS", "GATE3 VERDICT: PASS"),
    );
    assert.equal(formatReport(HEADER, one, null), formatReport(HEADER, one));
    assert.equal(
        formatReport(HEADER, [result("a", false)]).split("\n").at(-2),
        "GATE3 VERDICT: FAIL (passed 0 of 1)",
    );
    assert.equal(exitCode(one, null), 0);
});
