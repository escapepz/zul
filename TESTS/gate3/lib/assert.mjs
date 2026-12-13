// The judge of one scenario (spec 7.8): the evidence the server left behind against the
// expectations of the scenario. Every failed expectation is collected; none stops the
// others. For a line that is missing, the judge also names the lines that came closest.

const SUMMARY_MARK = "[ZUL_TEST] SUMMARY";
const VERDICT_MARK = "[ZUL_TEST] VERDICT";
const RAW_MARK = "[ZUL_TEST] RAW";
const PASS = "PASS";

// server-console.txt:               LOG  : Lua          f:0 st:135,338,359> <message>
// Logs/<time>_DebugLog-server.txt:  [13-12-26 14:56:53.052] LOG  : Lua          f:0 st:135,338,359> <message>.
const DEBUGLOG_COPY = /^\[\d\d-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}\] /;
const LOG_HEADER = /^LOG  : \S+\s+f:\d+ st:[\d,]+> /;

const CLOSEST_MAX = 3;
const CLOSEST_WIDTH = 200;

// The message of a line, and whether it is the copy of the DebugLog file: the line without
// the timestamp, without the header, and without the period that copy ends it with.
function splitLine(line) {
    if (!DEBUGLOG_COPY.test(line)) {
        return { timestamped: false, message: line.replace(LOG_HEADER, "") };
    }
    const message = line.replace(DEBUGLOG_COPY, "").replace(LOG_HEADER, "").replace(/\.$/, "");
    return { timestamped: true, message };
}

// The lines whose message begins with the marker. The console text holds every line
// twice, once per file, so each file is counted on its own and the larger count is used.
function countLines(consoleText, marker) {
    let consoleFile = 0;
    let debugLog = 0;
    for (const line of consoleText.split("\n")) {
        const { timestamped, message } = splitLine(line);
        if (!message.startsWith(marker)) continue;
        if (timestamped) debugLog++;
        else consoleFile++;
    }
    return Math.max(consoleFile, debugLog);
}

// A token is a run of characters without whitespace.
function tokens(text) {
    return text.split(/\s+/).filter((token) => token !== "");
}

// The lines of a text that came closest to an expected text, compared on their message:
// those that share at least one token with it, compared as is. The console text holds every
// line twice, once per file, so a message is kept once, at its first occurrence. The
// closest first: the most shared tokens, then the fewest tokens in the message (a line
// about as long as the expected text is the closer one), then the order of the text.
function closestLines(expected, text) {
    const wanted = new Set(tokens(expected));
    const seen = new Set();
    const ranked = [];
    const lines = text.split(/\r\n|\n|\r/);
    for (let order = 0; order < lines.length; order++) {
        const { message } = splitLine(lines[order]);
        if (seen.has(message)) continue;
        seen.add(message);
        const found = tokens(message);
        let shared = 0;
        for (const token of found) {
            if (wanted.has(token)) shared++;
        }
        if (shared > 0) ranked.push({ shared, length: found.length, order, line: lines[order] });
    }
    return ranked
        .sort((a, b) => b.shared - a.shared || a.length - b.length || a.order - b.order)
        .slice(0, CLOSEST_MAX)
        .map((entry) => entry.line.slice(0, CLOSEST_WIDTH));
}

// The value of a field of the RAW line as the suite printed it: 3, 3.0, "" or " OtherMod ".
function rawValue(line, field) {
    const match = new RegExp(`(^|[\\s>])${field}=("[^"]*"|\\S*)`).exec(line);
    return match === null ? null : match[2];
}

// The first field of the sandbox that the RAW line does not show with the written value,
// as a failure; null when the line shows every value.
function rawFailure(line, sandbox) {
    for (const [field, expected] of Object.entries(sandbox)) {
        const value = rawValue(line, field);
        const printed = typeof expected === "string" ? `"${expected}"` : String(expected);
        // The suite prints the numbers with tostring, which may write 3 or 3.0.
        const same =
            typeof expected === "number"
                ? value !== null && Number(value) === expected
                : value === printed;
        if (!same) {
            const got = value === null ? `no ${field}` : `${field}=${value}`;
            return `RAW line: expected ${field}=${printed}, got ${got}`;
        }
    }
    return null;
}

// The text of the log whose file name ends with the suffix, or undefined.
function findLog(logs, suffix) {
    for (const [name, text] of logs) {
        if (name.endsWith(suffix)) return text;
    }
    return undefined;
}

/**
 * Judges the evidence of one run of a scenario.
 * @param {object} scenario after withCommon
 * @param {{ console: string, logs: Map<string, string>, verdict: string | null, forced: boolean }} evidence
 * @param {{ strictExit: boolean }} cfg
 * @returns {{ ok: boolean, failures: string[], closest: { failure: string, lines: string[] }[] }}
 */
export function judge(scenario, evidence, cfg) {
    const failures = [];
    const closest = [];
    const consoleText = evidence.console ?? "";
    const logs = evidence.logs ?? new Map();

    // 1. The verdict: one suite ran, and it passed.
    if (scenario.verdict !== false) {
        const verdict = evidence.verdict ?? null;
        if (verdict === null) {
            failures.push("verdict: PASS expected, got no verdict line");
        } else if (verdict !== PASS) {
            failures.push(`verdict: PASS expected, got ${verdict}`);
        }
        const verdictLines = countLines(consoleText, VERDICT_MARK);
        if (verdictLines > 1) failures.push(`verdict: ${verdictLines} VERDICT lines, expected 1`);
        const summaryLines = countLines(consoleText, SUMMARY_MARK);
        if (summaryLines > 1) failures.push(`verdict: ${summaryLines} SUMMARY lines, expected 1`);
    }

    // 2. The RAW line: the suite saw the values the harness wrote.
    if (scenario.sandbox != null) {
        const rawLine = consoleText.split("\n").find((line) => line.includes(RAW_MARK));
        if (rawLine === undefined) {
            failures.push("RAW line: not found");
        } else {
            const failure = rawFailure(rawLine, scenario.sandbox);
            if (failure !== null) failures.push(failure);
        }
    }

    // 3. The console text.
    const consoleExpect = scenario.expect?.console ?? {};
    for (const wanted of consoleExpect.has ?? []) {
        const failure = `console must have "${wanted}"`;
        if (consoleText.includes(wanted)) continue;
        failures.push(failure);
        const lines = closestLines(wanted, consoleText);
        if (lines.length > 0) closest.push({ failure, lines });
    }
    for (const unwanted of consoleExpect.lacks ?? []) {
        if (consoleText.includes(unwanted)) failures.push(`console must not have "${unwanted}"`);
    }

    // 4. The log files.
    for (const [suffix, expect] of Object.entries(scenario.expect?.logs ?? {})) {
        const text = findLog(logs, suffix);
        if (expect.exists === false) {
            if (text !== undefined) failures.push(`log ${suffix} must not exist`);
            continue;
        }
        if (text === undefined) {
            failures.push(`log ${suffix} must exist`);
            continue;
        }
        for (const wanted of expect.has ?? []) {
            const failure = `log ${suffix} must have "${wanted}"`;
            if (text.includes(wanted)) continue;
            failures.push(failure);
            const lines = closestLines(wanted, text);
            if (lines.length > 0) closest.push({ failure, lines });
        }
        for (const unwanted of expect.lacks ?? []) {
            if (text.includes(unwanted)) failures.push(`log ${suffix} must not have "${unwanted}"`);
        }
    }

    // 5. The way the server ended.
    if (evidence.forced && cfg.strictExit) failures.push("server was killed");

    return { ok: failures.length === 0, failures, closest };
}
