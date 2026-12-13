// The scenarios of Gate 3 (spec 7.9). A scenario says which mods the server loads, which
// ZUL values the harness writes into the sandbox file, what the suite of zul_test has to
// leave behind, and which line tells the harness that the print hook has flushed (settle).
//
// A console text is the console file plus the DebugLog file of the server. A log is read
// by the end of its name: "_ZUL.txt" is the file "<time>_ZUL.txt". judge receives a
// scenario after withCommon.

const MODS = ["zul2", "zul_test", "zul_test_dep"];

const unifiedDefault = {
    id: "unified-default",
    title: "Print Hook Mode 2, default level",
    mods: MODS,
    sandbox: { GlobalLogLevel: 3, PrintHookMode: 2, IncludeMods: "", ExcludeMods: "" },
    verdict: true,
    settle: { in: "log", suffix: "_ZUL_Prints.txt", text: "probe-after-start" },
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
    settle: { in: "console", text: "probe-after-start" },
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

export const SCENARIOS = [unifiedDefault, disabled];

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
