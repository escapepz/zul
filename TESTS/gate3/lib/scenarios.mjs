const MODS = ["zul2", "zul_test", "zul_test_dep"];

const SETTLE_UNIFIED = { in: "log", suffix: "_ZUL_Prints.txt", text: "probe-after-start" };
const SETTLE_CONSOLE = { in: "console", text: "probe-after-start" };

const traceAll = {
    id: "trace-all",
    title: "Global TRACE, Print Hook Mode 2",
    mods: MODS,
    sandbox: { GlobalLogLevel: 1, PrintHookMode: 2, IncludeMods: "", ExcludeMods: "" },
    verdict: true,
    settle: SETTLE_UNIFIED,
    expect: {
        console: { has: [], lacks: ["probe-after-start", "probe-at-boot"] },
        logs: {
            "_ZUL_Shared.txt": { has: ["Shared TRACE", "Shared DEBUG"] },
            "_ZUL_Dep.txt": { has: ["Dep TRACE", "Dep DEBUG"] },
            "_ZUL_Prints.txt": { has: ["probe-at-boot", "probe-after-start"] },
        },
    },
};

const unifiedDefault = {
    id: "unified-default",
    title: "Print Hook Mode 2, default level",
    mods: MODS,
    sandbox: { GlobalLogLevel: 3, PrintHookMode: 2, IncludeMods: "", ExcludeMods: "" },
    verdict: true,
    settle: SETTLE_UNIFIED,
    expect: {
        console: { has: [], lacks: ["probe-after-start", "probe-at-boot"] },
        logs: {
            "_ZUL_Dep.txt": { has: ["Dep INFO"], lacks: ["Dep DEBUG"] },
            "_ZUL_Server.txt": { has: ["Server INFO - Should be VISIBLE"] },
            "_ZUL_Prints.txt": {
                has: [
                    "[zul_test] probe-at-boot",
                    "[zul_test] runtime print inside OnInitGlobalModData handler",
                    "[zul_test] probe-after-start",
                    "[zul_test] probe-tab-a\tprobe-tab-b",
                ],
            },
        },
    },
};

const disabled = {
    id: "disabled",
    title: "Print Hook Mode 1, default level",
    mods: MODS,
    sandbox: { GlobalLogLevel: 3, PrintHookMode: 1, IncludeMods: "", ExcludeMods: "" },
    verdict: true,
    settle: SETTLE_CONSOLE,
    expect: {
        console: {
            has: [
                "[zul_test] probe-at-boot",
                "[zul_test] probe-after-start",
                "[zul_test] runtime print inside OnInitGlobalModData handler",
            ],
            lacks: [],
        },
        logs: {
            "_ZUL_Prints.txt": { exists: false },
        },
    },
};

const warnGate = {
    id: "warn-gate",
    title: "Global WARN, Print Hook Mode 2",
    mods: MODS,
    sandbox: { GlobalLogLevel: 4, PrintHookMode: 2, IncludeMods: "", ExcludeMods: "" },
    verdict: true,
    settle: null,
    expect: {
        console: { has: [], lacks: ["probe-at-boot", "probe-after-start"] },
        logs: {
            "_ZUL_Shared.txt": { has: ["Shared WARN"], lacks: ["Shared INFO"] },
            "_ZUL_Dep.txt": { has: ["Dep WARN"], lacks: ["Dep INFO"] },
            "_ZUL_Prints.txt": { exists: false },
        },
    },
};

const permod = {
    id: "permod",
    title: "Print Hook Mode 3, default level",
    mods: MODS,
    sandbox: { GlobalLogLevel: 3, PrintHookMode: 3, IncludeMods: "", ExcludeMods: "" },
    verdict: true,
    settle: { in: "log", suffix: "_zul_test_prints.txt", text: "probe-after-start" },
    expect: {
        console: { has: [], lacks: ["probe-at-boot", "probe-after-start"] },
        logs: {
            "_zul_test_prints.txt": {
                has: ["[zul_test] probe-at-boot", "[zul_test] probe-after-start"],
            },
            "_zul_test_dep_prints.txt": { has: ["[zul_test_dep] print-after-start"] },
            "_ZUL_Prints.txt": { lacks: ["[zul_test]", "[zul_test_dep]"] },
        },
    },
};

const permodExclude = {
    id: "permod-exclude",
    title: "Print Hook Mode 3, default level, zul_test excluded",
    mods: MODS,
    sandbox: { GlobalLogLevel: 3, PrintHookMode: 3, IncludeMods: "", ExcludeMods: "zul_test" },
    verdict: true,
    settle: SETTLE_CONSOLE,
    expect: {
        console: { has: ["[zul_test] probe-at-boot", "[zul_test] probe-after-start"], lacks: [] },
        logs: {
            "_zul_test_prints.txt": { exists: false },
            "_zul_test_dep_prints.txt": { has: ["[zul_test_dep] print-after-start"] },
            "_ZUL_Prints.txt": { lacks: ["[zul_test]"] },
        },
    },
};

const EXCLUDE_EXPECT = {
    console: { has: [], lacks: [] },
    logs: {
        "_ZUL_Shared.txt": { has: ["Shared INFO"], lacks: ["Shared TRACE", "Shared DEBUG"] },
        "_ZUL_Dep.txt": { has: ["Dep TRACE"] },
        "_ZUL_Prints.txt": { has: ["probe-after-start"] },
    },
};

const excludeUpper = {
    id: "exclude-upper",
    title: "Global TRACE, Print Hook Mode 2, ZUL_Shared excluded",
    mods: MODS,
    sandbox: { GlobalLogLevel: 1, PrintHookMode: 2, IncludeMods: "", ExcludeMods: "ZUL_Shared" },
    verdict: true,
    settle: SETTLE_UNIFIED,
    expect: EXCLUDE_EXPECT,
};

const excludeLower = {
    id: "exclude-lower",
    title: "Global TRACE, Print Hook Mode 2, zul_shared excluded",
    mods: MODS,
    sandbox: { GlobalLogLevel: 1, PrintHookMode: 2, IncludeMods: "", ExcludeMods: "zul_shared" },
    verdict: true,
    settle: SETTLE_UNIFIED,
    expect: EXCLUDE_EXPECT,
};

const includeOther = {
    id: "include-other",
    title: "Global TRACE, Print Hook Mode 2, only OtherMod included",
    mods: MODS,
    sandbox: { GlobalLogLevel: 1, PrintHookMode: 2, IncludeMods: "OtherMod", ExcludeMods: "" },
    verdict: true,
    settle: SETTLE_UNIFIED,
    expect: {
        console: { has: [], lacks: [] },
        logs: {
            "_ZUL.txt": { has: ["Filtering enabled for 1 mods"] },
            "_ZUL_Shared.txt": { lacks: ["Shared DEBUG"] },
            "_ZUL_Dep.txt": { lacks: ["Dep DEBUG"] },
            "_ZUL_Prints.txt": { has: ["probe-after-start"] },
        },
    },
};

const errorFramework = {
    id: "error-framework",
    title: "Global ERROR, Print Hook Mode 2, only OtherMod included",
    mods: MODS,
    sandbox: { GlobalLogLevel: 5, PrintHookMode: 2, IncludeMods: "OtherMod", ExcludeMods: "" },
    verdict: true,
    settle: null,
    expect: {
        console: { has: [], lacks: ["probe-at-boot", "probe-after-start"] },
        logs: {
            "_ZUL_Shared.txt": { has: ["Shared INFO"], lacks: ["Shared DEBUG"] },
            "_ZUL_Dep.txt": { has: ["Dep INFO"], lacks: ["Dep DEBUG"] },
            "_ZUL_Prints.txt": { exists: false },
        },
    },
};

const v1Only = {
    id: "v1-only",
    title: "ZUL 1 alone, no verdict",
    mods: ["zul"],
    verdict: false,
    settle: null,
    expect: {
        console: {
            has: ["[ZUL] ZUL 2 is now available on the Workshop"],
            lacks: ["[ZUL_TEST]"],
        },
        logs: {
            "_ZUL.txt": { has: ["ZUL Framework initialized with sandbox settings"] },
            "_ZUL_Prints.txt": { exists: false },
        },
    },
};

/**
 * A scenario: which mods the server loads, which ZUL values the harness writes into the
 * sandbox file, what the suite of zul_test has to leave behind, and which line tells the
 * harness that the print hook has flushed.
 * @typedef {object} Scenario
 * @property {string} id
 * @property {string} title
 * @property {string[]} mods the mods the server loads
 * @property {Object<string, number | string>} [sandbox] the ZUL values written into the
 *   sandbox file; absent when the scenario writes none
 * @property {boolean} verdict whether the suite of zul_test has to leave the word PASS
 * @property {Settle | null} settle null where no line comes
 * @property {object} expect what the server has to leave behind
 * @property {{ has?: string[], lacks?: string[] }} expect.console the lines the console
 *   text must hold, and must not hold
 * @property {Object<string, { exists?: boolean, has?: string[], lacks?: string[] }>} expect.logs
 *   by the end of the file name: a log with `exists: false` must not be there; any other
 *   log must exist, and then hold its `has` lines and none of its `lacks` lines
 */

/**
 * The settle of a scenario: the line that says the print hook has flushed, and the place the
 * scenario expects it in.
 * @typedef {object} Settle
 * @property {"log" | "console"} in a file of Logs/, or the console text
 * @property {string} [suffix] the end of the name of the log; not for the console
 * @property {string} text the line
 */

export const SCENARIOS = [
    traceAll,
    unifiedDefault,
    disabled,
    warnGate,
    permod,
    permodExclude,
    excludeUpper,
    excludeLower,
    includeOther,
    errorFramework,
    v1Only,
];

const COMMON_LOG = "[SERVER] [INFO] ZUL Framework initialized with sandbox settings";
const COMMON_CONSOLE_LACKS = [
    "[ZUL] identity mismatch",
    "[ZUL] print() was wrapped",
    "[ZUL] Print hook: per-mod attribution unavailable",
];

/** The scenario with the expectations that every scenario with zul2 shares. */
export function withCommon(scenario) {
    if (!scenario.mods?.includes("zul2")) return scenario;
    const logs = { ...scenario.expect.logs };
    const zul = logs["_ZUL.txt"] ?? {};
    logs["_ZUL.txt"] = { ...zul, has: [...new Set([COMMON_LOG, ...(zul.has ?? [])])] };
    const consoleExpect = scenario.expect.console ?? {};
    return {
        ...scenario,
        expect: {
            ...scenario.expect,
            console: {
                ...consoleExpect,
                lacks: [...new Set([...(consoleExpect.lacks ?? []), ...COMMON_CONSOLE_LACKS])],
            },
            logs,
        },
    };
}

/** @returns {object | undefined} the scenario of the table with that id, before withCommon */
export function findScenario(id) {
    return SCENARIOS.find((scenario) => scenario.id === id);
}
