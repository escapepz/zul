// The scenario table against the flow and the judge that read it. Nothing here starts a
// server and nothing is written to disk. The evidence of a scenario is built from the lists
// of its own row, so a row that contradicts itself, or that the judge cannot read, fails
// here and not after a start of the server.

import { test } from "node:test";
import assert from "node:assert/strict";
import { judge } from "../lib/assert.mjs";
import { iniText, sandboxText } from "../lib/provision.mjs";
import { SCENARIOS, findScenario, withCommon } from "../lib/scenarios.mjs";

// The ids in the order of spec 7.9.
const IDS = [
    "trace-all",
    "unified-default",
    "disabled",
    "warn-gate",
    "permod",
    "permod-exclude",
    "exclude-upper",
    "exclude-lower",
    "include-other",
    "error-framework",
    "v1-only",
];
const MODS = ["zul2", "zul_test", "zul_test_dep"];
const INIT_LINE = "[SERVER] [INFO] ZUL Framework initialized with sandbox settings";
const CONSOLE_NEVER = [
    "[ZUL] identity mismatch",
    "[ZUL] print() was wrapped",
    "[ZUL] Print hook: per-mod attribution unavailable",
];
const CFG = { strictExit: false };

// The table of spec 7.9 a second time, apart from lib/scenarios.mjs: for each id its mods,
// its verdict, and its sandbox as [GlobalLogLevel, PrintHookMode, IncludeMods, ExcludeMods],
// or null where the row has none. A wrong level, mode or list in a row passes every other
// test of this file and costs a start of the server.
const SANDBOX_KEYS = ["GlobalLogLevel", "PrintHookMode", "IncludeMods", "ExcludeMods"];
const PLAN = {
    "trace-all": [MODS, true, [1, 2, "", ""]],
    "unified-default": [MODS, true, [3, 2, "", ""]],
    "disabled": [MODS, true, [3, 1, "", ""]],
    "warn-gate": [MODS, true, [4, 2, "", ""]],
    "permod": [MODS, true, [3, 3, "", ""]],
    "permod-exclude": [MODS, true, [3, 3, "", "zul_test"]],
    "exclude-upper": [MODS, true, [1, 2, "", "ZUL_Shared"]],
    "exclude-lower": [MODS, true, [1, 2, "", "zul_shared"]],
    "include-other": [MODS, true, [1, 2, "OtherMod", ""]],
    "error-framework": [MODS, true, [5, 2, "OtherMod", ""]],
    "v1-only": [["zul"], false, null],
};

// Part of the same table a third time, for four rows: where the probes of the suite must not
// be, and what the file of the print hook has to be. `console` is expect.console of the row
// as it is, where it is given; `prints` is its cell for _ZUL_Prints.txt. A row that is wrong
// here passes every other test of this file and costs a start of the server.
const PROBES = {
    "exclude-upper": { prints: { has: ["probe-after-start"] } },
    "exclude-lower": { prints: { has: ["probe-after-start"] } },
    "include-other": { prints: { has: ["probe-after-start"] } },
    "error-framework": {
        console: { has: [], lacks: ["probe-at-boot", "probe-after-start"] },
        prints: { exists: false },
    },
};

// A log is read by the end of its name; the names here carry a time in front, as the engine
// writes it: "<time>_<name>.txt".
const fileName = (suffix) => `2026-12-14_05-29${suffix}`;

// The RAW line of the suite for the sandbox of a scenario, as zul_test/check.lua prints it:
// the raw values, the lists in quotes, the hook as a word.
const HOOK_OF = { 1: "off", 2: "unified", 3: "permod" };
function rawLine(sandbox) {
    const { GlobalLogLevel, PrintHookMode, IncludeMods, ExcludeMods } = sandbox;
    return (
        `[ZUL_TEST] RAW side=server GlobalLogLevel=${GlobalLogLevel}` +
        ` PrintHookMode=${PrintHookMode} IncludeMods="${IncludeMods}"` +
        ` ExcludeMods="${ExcludeMods}" loaded=true hook=${HOOK_OF[PrintHookMode]}`
    );
}

// What the server leaves behind when a scenario holds exactly as its row says: every line
// the row wants is where the row wants it, no line it forbids is anywhere, no file that must
// not exist is there.
function evidenceOf(row) {
    const scenario = withCommon(row);
    const lines = [...(scenario.expect.console.has ?? [])];
    if (scenario.sandbox !== undefined) lines.push(rawLine(scenario.sandbox));
    const verdict = scenario.verdict === false ? null : "PASS";
    if (verdict !== null) lines.push("[ZUL_TEST] VERDICT PASS");
    const logs = new Map();
    for (const [suffix, log] of Object.entries(scenario.expect.logs)) {
        if (log.exists === false) continue;
        logs.set(fileName(suffix), (log.has ?? []).join("\n"));
    }
    return { console: lines.join("\n"), logs, verdict, forced: false };
}

// The evidence with one file holding other lines, there or not there yet.
function withLog(evidence, suffix, lines) {
    const logs = new Map(evidence.logs);
    logs.set(fileName(suffix), lines.join("\n"));
    return { ...evidence, logs };
}

// The evidence without one file.
function withoutLog(evidence, suffix) {
    const logs = new Map(evidence.logs);
    logs.delete(fileName(suffix));
    return { ...evidence, logs };
}

test("the table holds the eleven scenarios of spec 7.9, each id once, and finds them by id", () => {
    assert.deepEqual(
        SCENARIOS.map((scenario) => scenario.id),
        IDS,
    );
    assert.equal(new Set(IDS).size, IDS.length);
    for (const id of IDS) assert.equal(findScenario(id)?.id, id);
    assert.equal(findScenario("no-such-scenario"), undefined);
});

test("every row has the keys the flow and the judge read", () => {
    const linesOf = (list, what) => {
        assert.ok(Array.isArray(list), `${what} is an array`);
        for (const line of list) assert.equal(typeof line, "string", `${what} holds strings`);
    };
    for (const scenario of SCENARIOS) {
        const { id, title, mods, verdict, settle, expect } = scenario;
        assert.equal(typeof id, "string");
        assert.match(id, /^[a-z0-9-]+$/);
        assert.ok(
            typeof title === "string" && title.trim() !== "" && !/\r|\n/.test(title),
            `${id}: one line of title`,
        );
        linesOf(mods, `${id}: mods`);
        assert.ok(mods.length > 0, `${id}: the server loads at least one mod`);
        assert.equal(typeof verdict, "boolean", `${id}: verdict`);
        assert.ok(Object.hasOwn(scenario, "settle"), `${id}: settle is there, or is null`);
        if (settle !== null) {
            const where = settle.in === "log" || settle.in === "console";
            assert.ok(where, `${id}: where the settle looks`);
            assert.equal(typeof settle.text, "string", `${id}: the settle text`);
            if (settle.in === "log") {
                assert.equal(typeof settle.suffix, "string", `${id}: the settle file`);
            }
        }
        assert.ok(typeof expect?.console === "object", `${id}: expect.console`);
        linesOf(expect.console.has ?? [], `${id}: console has`);
        linesOf(expect.console.lacks ?? [], `${id}: console lacks`);
        assert.ok(typeof expect?.logs === "object", `${id}: expect.logs`);
        const suffixes = Object.keys(expect.logs);
        assert.ok(suffixes.length > 0, `${id}: at least one log`);
        for (const [suffix, log] of Object.entries(expect.logs)) {
            assert.match(suffix, /^_\w+\.txt$/, `${id}: a log is read by the end of its name`);
            if (log.exists === false) {
                assert.ok(
                    log.has === undefined && log.lacks === undefined,
                    `${id}: ${suffix} cannot be absent and have lines`,
                );
                continue;
            }
            assert.ok(log.exists === undefined, `${id}: ${suffix} exists, unless it says false`);
            linesOf(log.has ?? [], `${id}: ${suffix} has`);
            linesOf(log.lacks ?? [], `${id}: ${suffix} lacks`);
        }
        // The judge takes the first file whose name ends with the suffix. Two suffixes of one
        // row where one ends with the other could make it read a file for another.
        for (const a of suffixes) {
            for (const b of suffixes) {
                if (a !== b) assert.ok(!a.endsWith(b), `${id}: "${a}" ends with "${b}"`);
            }
        }
    }
});

test("every row has the mods, the verdict and the sandbox that spec 7.9 gives it", () => {
    assert.deepEqual(Object.keys(PLAN), IDS);
    for (const scenario of SCENARIOS) {
        const [mods, verdict, values] = PLAN[scenario.id];
        assert.deepEqual(scenario.mods, mods, `${scenario.id}: mods`);
        assert.equal(scenario.verdict, verdict, `${scenario.id}: verdict`);
        if (values === null) {
            assert.equal(Object.hasOwn(scenario, "sandbox"), false, `${scenario.id}: no sandbox`);
            continue;
        }
        const sandbox = {};
        SANDBOX_KEYS.forEach((key, i) => {
            sandbox[key] = values[i];
        });
        assert.deepEqual(scenario.sandbox, sandbox, `${scenario.id}: sandbox`);
    }
});

test("four rows hold the probes and the file of the print hook that spec 7.9 gives them", () => {
    for (const [id, planned] of Object.entries(PROBES)) {
        const row = findScenario(id);
        assert.ok(row !== undefined, `${id}: a row of the table`);
        if (planned.console !== undefined) {
            assert.deepEqual(row.expect.console, planned.console, `${id}: the console`);
        }
        assert.deepEqual(
            row.expect.logs["_ZUL_Prints.txt"],
            planned.prints,
            `${id}: _ZUL_Prints.txt`,
        );
    }
});

test("v1-only alone has no verdict, no sandbox and the mod zul", () => {
    assert.deepEqual(
        SCENARIOS.filter((scenario) => scenario.verdict !== true).map((scenario) => scenario.id),
        ["v1-only"],
    );
    const v1Only = findScenario("v1-only");
    assert.equal(v1Only.verdict, false);
    assert.deepEqual(v1Only.mods, ["zul"]);
    assert.equal(Object.hasOwn(v1Only, "sandbox"), false);
    for (const scenario of SCENARIOS) {
        if (scenario !== v1Only) assert.deepEqual(scenario.mods, MODS);
    }
});

test("the files the flow writes for a scenario name its mods and its four values", () => {
    for (const scenario of SCENARIOS) {
        assert.ok(iniText(scenario.mods, 16300).includes(`Mods=${scenario.mods.join(";")}`));
        const text = sandboxText(scenario.sandbox);
        if (scenario.sandbox === undefined) {
            // No values: the ZUL block is empty. What ZUL 1 then finds in SandboxVars.ZUL is
            // the engine's doing. Read in the source of game 42.23.0 on 2026-12-20, and not
            // seen at run time before the first run of v1-only: the server calls
            // SandboxOptions.instance.toLua() after it loads <server>_SandboxVars.lua
            // (GameServer.java:1489-1502); toLua writes every registered option into
            // SandboxVars (SandboxOptions.java:283-289); an option takes a value from the
            // file only when the key is there and keeps its default otherwise (fromTable,
            // SandboxOptions.java:1417-1430); and toTable creates the group when it is
            // absent (SandboxOptions.java:1433-1439).
            assert.deepEqual(
                text.split("\n").map((line) => line.trim()).filter((line) => line !== ""),
                ["SandboxVars = {", "ZUL = {", "},", "}"],
            );
            continue;
        }
        assert.deepEqual(Object.keys(scenario.sandbox).sort(), [
            "ExcludeMods",
            "GlobalLogLevel",
            "IncludeMods",
            "PrintHookMode",
        ]);
        const { GlobalLogLevel, PrintHookMode, IncludeMods, ExcludeMods } = scenario.sandbox;
        assert.ok(Number.isInteger(GlobalLogLevel) && GlobalLogLevel >= 1 && GlobalLogLevel <= 6);
        assert.ok(Number.isInteger(PrintHookMode) && PrintHookMode >= 1 && PrintHookMode <= 3);
        assert.equal(typeof IncludeMods, "string");
        assert.equal(typeof ExcludeMods, "string");
        for (const [option, value] of Object.entries(scenario.sandbox)) {
            const line = `    ${option} = ${typeof value === "string" ? `"${value}"` : value},`;
            assert.ok(text.includes(`${line}\n`), `${scenario.id}: the sandbox file has ${line}`);
        }
    }
});

test("the common expectations hold the init line for every scenario with a verdict", () => {
    for (const row of SCENARIOS) {
        const scenario = withCommon(row);
        if (row.verdict === false) {
            // v1-only loads no zul2: it is given nothing, and it is not changed. Its own row
            // names the init line, without the tag of the side.
            assert.equal(scenario, row);
            assert.deepEqual(
                row.expect.logs["_ZUL.txt"].has,
                ["ZUL Framework initialized with sandbox settings"],
            );
            continue;
        }
        assert.ok(scenario.expect.logs["_ZUL.txt"].has.includes(INIT_LINE), row.id);
        for (const line of CONSOLE_NEVER) assert.ok(scenario.expect.console.lacks.includes(line));
        assert.notEqual(scenario, row);
    }
});

for (const row of SCENARIOS) {
    test(`the judge passes ${row.id} on evidence built from its own lists`, () => {
        const r = judge(withCommon(row), evidenceOf(row), CFG);
        assert.deepEqual(r.failures, []);
        assert.deepEqual(r.closest, []);
        assert.equal(r.ok, true);
    });
}

test("every expectation of every row is one the judge enforces", () => {
    for (const row of SCENARIOS) {
        const scenario = withCommon(row);
        const good = evidenceOf(row);
        // [the evidence with one thing wrong, the failure the judge must name]
        const cases = [];
        for (const wanted of scenario.expect.console.has ?? []) {
            const wrong = { ...good, console: good.console.replace(wanted, "") };
            cases.push([wrong, `console must have "${wanted}"`]);
        }
        for (const unwanted of scenario.expect.console.lacks) {
            const wrong = { ...good, console: `${good.console}\n${unwanted}` };
            cases.push([wrong, `console must not have "${unwanted}"`]);
        }
        for (const [suffix, log] of Object.entries(scenario.expect.logs)) {
            const text = good.logs.get(fileName(suffix)) ?? "";
            if (log.exists === false) {
                const wrong = withLog(good, suffix, ["a file that must not be there"]);
                cases.push([wrong, `log ${suffix} must not exist`]);
                continue;
            }
            cases.push([withoutLog(good, suffix), `log ${suffix} must exist`]);
            for (const wanted of log.has ?? []) {
                const wrong = withLog(good, suffix, text.replace(wanted, "").split("\n"));
                cases.push([wrong, `log ${suffix} must have "${wanted}"`]);
            }
            for (const unwanted of log.lacks ?? []) {
                const wrong = withLog(good, suffix, [...text.split("\n"), unwanted]);
                cases.push([wrong, `log ${suffix} must not have "${unwanted}"`]);
            }
        }
        if (scenario.verdict !== false) {
            cases.push([{ ...good, verdict: "FAIL" }, "verdict: PASS expected, got FAIL"]);
            cases.push([{ ...good, verdict: null }, "verdict: PASS expected, got no verdict line"]);
        }
        if (scenario.sandbox !== undefined) {
            // The suite saw another level than the harness wrote.
            const level = scenario.sandbox.GlobalLogLevel;
            const other = (level % 6) + 1;
            const wrong = {
                ...good,
                console: good.console.replace(`GlobalLogLevel=${level}`, `GlobalLogLevel=${other}`),
            };
            const failure =
                `RAW line: expected GlobalLogLevel=${level}, got GlobalLogLevel=${other}`;
            cases.push([wrong, failure]);
        }
        for (const [evidence, failure] of cases) {
            const r = judge(scenario, evidence, CFG);
            assert.equal(r.ok, false, `${row.id}: ${failure} should fail`);
            assert.ok(
                r.failures.includes(failure),
                `${row.id}: expected "${failure}", got ${JSON.stringify(r.failures)}`,
            );
        }
        // Each row asked for its lines, its files and its console.
        assert.ok(cases.length >= 5, `${row.id}: only ${cases.length} expectations`);
    }
});

test("no verdict is expected from v1-only: the judge ignores the Lua verdict there", () => {
    const evidence = { ...evidenceOf(findScenario("v1-only")), verdict: "FAIL" };
    assert.deepEqual(judge(findScenario("v1-only"), evidence, CFG).failures, []);
});

test("the settle text of a row is among the lines the row wants where the settle looks", () => {
    for (const row of SCENARIOS) {
        const { settle } = row;
        if (settle === null) continue;
        const scenario = withCommon(row);
        const place =
            settle.in === "console" ? scenario.expect.console : scenario.expect.logs[settle.suffix];
        // The file of the settle can be one the row does not check: nothing to compare then.
        if (place === undefined) continue;
        assert.notEqual(
            place.exists,
            false,
            `${row.id}: the settle waits for a file that must not exist`,
        );
        for (const unwanted of place.lacks ?? []) {
            assert.ok(
                !settle.text.includes(unwanted) && !unwanted.includes(settle.text),
                `${row.id}: the settle text and a line the place must not have overlap`,
            );
        }
        assert.ok(
            (place.has ?? []).some((line) => line.includes(settle.text)),
            `${row.id}: the settle text is not among the lines the ${settle.in} place must have`,
        );
    }
});
