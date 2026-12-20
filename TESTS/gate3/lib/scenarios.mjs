// The scenarios of Gate 3 (spec 7.9). A scenario says which mods the server loads, which
// ZUL values the harness writes into the sandbox file, what the suite of zul_test has to
// leave behind, and which line tells the harness that the print hook has flushed (settle).
//
// A console text is the console file plus the DebugLog file of the server. A log is read
// by the end of its name: "_ZUL.txt" is the file "<time>_ZUL.txt". judge receives a
// scenario after withCommon.
//
// The levels and the modes are counted as the sandbox counts them: a level from 1 (TRACE)
// to 6 (FATAL), a mode 1 (off), 2 (unified) or 3 (per mod). A log with `exists: false` must
// not be there; any other log must exist, and then hold its `has` lines and none of its
// `lacks` lines.

const MODS = ["zul2", "zul_test", "zul_test_dep"];

// The settle of a scenario: the line that says the print hook has flushed, and the place the
// scenario expects it in. null where no line comes.
// - In Mode 2 every print goes to the unified file; the probe of OnServerStarted ends it.
// - On the console: with the hook off, or in Mode 3 for a print the hook hands back.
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
        // Every logger follows the global level; the hook captures the probes. What zul_test
        // prints while its files load is on the console, as in every scenario.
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
        // In Mode 2 the hook captures the probes into _ZUL_Prints.txt; none reaches the console.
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
        // With the hook off, every print goes to the console and no file is made.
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
    // Above INFO the hook drops every print: there is no line to wait for.
    settle: null,
    expect: {
        // The probes are in no file and not on the console. A managed mod writes WARN and is
        // silent at INFO.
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
        // In Mode 3 the file is named after the mod that printed: <mod id>_prints. The unified
        // file keeps only what belongs to no mod. The probes are on no console.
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
    // The print of an excluded mod goes to the console the moment it is made.
    settle: SETTLE_CONSOLE,
    expect: {
        // In Mode 3 the hook hands the print of an excluded mod back to the console.
        console: { has: ["[zul_test] probe-at-boot", "[zul_test] probe-after-start"], lacks: [] },
        logs: {
            "_zul_test_prints.txt": { exists: false },
            "_zul_test_dep_prints.txt": { has: ["[zul_test_dep] print-after-start"] },
            "_ZUL_Prints.txt": { lacks: ["[zul_test]"] },
        },
    },
};

// The same scenario with the excluded mod spelled in upper case and in lower case: ZUL
// compares the names of the lists in lower case, so the spelling does not matter.
const EXCLUDE_EXPECT = {
    console: { has: [], lacks: [] },
    logs: {
        // An excluded mod keeps the level INFO, whatever the global level is; the others follow it.
        "_ZUL_Shared.txt": { has: ["Shared INFO"], lacks: ["Shared TRACE", "Shared DEBUG"] },
        "_ZUL_Dep.txt": { has: ["Dep TRACE"] },
        // The row settles on the probe in the unified file, so the file is checked: the judge
        // then names a probe that never came.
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
        // With an include list only its members follow the global level. The others keep the
        // level INFO, so they write no DEBUG line.
        console: { has: [], lacks: [] },
        logs: {
            "_ZUL.txt": { has: ["Filtering enabled for 1 mods"] },
            "_ZUL_Shared.txt": { lacks: ["Shared DEBUG"] },
            "_ZUL_Dep.txt": { lacks: ["Dep DEBUG"] },
            // The row settles on the probe in the unified file, so the file is checked: the judge
            // then names a probe that never came.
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
    // Above INFO the hook drops every print: there is no line to wait for.
    settle: null,
    expect: {
        // The init line of the framework is in the common expectations: it is written at Global
        // ERROR although the framework is not in the include list. The two managed loggers are
        // not in the list either, so they keep the level INFO whatever the global level is
        // (zul.lua, getEffectiveLevel): their files exist, with INFO lines and without DEBUG.
        // The gate of the hook is the global level, not the include list: above INFO it drops
        // the probes as in warn-gate, so no file is made and none is on the console.
        console: { has: [], lacks: ["probe-at-boot", "probe-after-start"] },
        logs: {
            "_ZUL_Shared.txt": { has: ["Shared INFO"], lacks: ["Shared DEBUG"] },
            "_ZUL_Dep.txt": { has: ["Dep INFO"], lacks: ["Dep DEBUG"] },
            "_ZUL_Prints.txt": { exists: false },
        },
    },
};

// The only scenario without ZUL 2: no sandbox to write, no verdict to wait for, and none of
// the common expectations (withCommon gives them to a scenario that loads zul2 only).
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

// What every scenario with zul2 has to show (spec 7.9).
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
