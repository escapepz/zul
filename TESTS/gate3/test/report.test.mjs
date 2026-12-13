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
