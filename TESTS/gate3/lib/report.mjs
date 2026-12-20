// The report of a run (spec 7.10): a table, then every failed expectation with what was
// expected and the lines that came closest, then the verdict.
//
// A result is what run.mjs keeps for one scenario:
//   { id, lua, files, exit, seconds, result, ok, failures, closest }
// lua, files, exit, seconds and result are the columns of the table. failures holds the
// messages of judge. closest holds, for a failure that has lines, { failure, lines }.
// A result passes only when its ok is true.

const COLUMNS = ["id", "lua", "files", "exit", "seconds", "result"];

// A value that is not there shows as a dash, so that the row keeps its columns.
function show(value) {
    return value === undefined || value === null || value === "" ? "-" : String(value);
}

// A result passes only when it says so: a missing ok is not a pass.
function passed(result) {
    return result.ok === true;
}

/**
 * @param {string} header the first line of the table, as the caller wrote it
 * @param {object[]} results one per scenario, in the order they ran
 * @param {{ total: number, why: string } | null} [stopped] a run that stopped before its
 *   end: how many scenarios it was to run, and why it stopped. Its verdict is INCOMPLETE,
 *   whatever passed before: a run that did not run every scenario does not pass. The
 *   scenarios without a result are counted as not run, the one that stopped the run included.
 * @returns {string} the report, ending with a line break
 */
export function formatReport(header, results, stopped = null) {
    const lines = [header];
    for (const result of results) {
        lines.push(COLUMNS.map((column) => show(result[column])).join("  "));
    }
    for (const result of results) {
        if (passed(result)) continue;
        lines.push(`FAIL ${show(result.id)}`);
        for (const failure of result.failures ?? []) {
            lines.push(`    ${failure}`);
            const entry = (result.closest ?? []).find((candidate) => candidate.failure === failure);
            for (const line of entry?.lines ?? []) lines.push(`        closest: ${line}`);
        }
    }
    const count = results.filter(passed).length;
    if (stopped !== null) {
        const notRun = stopped.total - results.length;
        lines.push(
            `GATE3 VERDICT: INCOMPLETE (passed ${count} of ${stopped.total}; ` +
                `${notRun} not run: ${stopped.why})`,
        );
    } else {
        // PASS only for at least one result, and all of them passed.
        lines.push(
            count > 0 && count === results.length
                ? "GATE3 VERDICT: PASS"
                : `GATE3 VERDICT: FAIL (passed ${count} of ${results.length})`,
        );
    }
    return lines.join("\n") + "\n";
}

/**
 * 2 for a setup error, a run that stopped; 0 only for at least one result, and all of them
 * passed; else 1.
 */
export function exitCode(results, setupError) {
    if (setupError) return 2;
    return results.length > 0 && results.every(passed) ? 0 : 1;
}
