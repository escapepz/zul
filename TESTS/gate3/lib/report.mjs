// The report of a run (spec 7.10): a table, then every failed expectation with what was
// expected and the lines that came closest, then the verdict.
//
// A result is what run.mjs keeps for one scenario:
//   { id, lua, files, exit, seconds, result, ok, failures, closest }
// lua, files, exit, seconds and result are the columns of the table. failures holds the
// messages of judge. closest holds, for a failure that has lines, { failure, lines }.

const COLUMNS = ["id", "lua", "files", "exit", "seconds", "result"];

// A value that is not there shows as a dash, so that the row keeps its columns.
function show(value) {
    return value === undefined || value === null || value === "" ? "-" : String(value);
}

function failed(result) {
    return result.ok === false;
}

/**
 * @param {string} header the first line of the table, as the caller wrote it
 * @param {object[]} results one per scenario, in the order they ran
 * @returns {string} the report, ending with a line break
 */
export function formatReport(header, results) {
    const lines = [header];
    for (const result of results) {
        lines.push(COLUMNS.map((column) => show(result[column])).join("  "));
    }
    for (const result of results) {
        if (!failed(result)) continue;
        lines.push(`FAIL ${show(result.id)}`);
        for (const failure of result.failures ?? []) {
            lines.push(`    ${failure}`);
            const entry = (result.closest ?? []).find((candidate) => candidate.failure === failure);
            for (const line of entry?.lines ?? []) lines.push(`        closest: ${line}`);
        }
    }
    const passed = results.length - results.filter(failed).length;
    lines.push(
        passed === results.length
            ? "GATE3 VERDICT: PASS"
            : `GATE3 VERDICT: FAIL (passed ${passed} of ${results.length})`,
    );
    return lines.join("\n") + "\n";
}

/** 2 for a setup error, 1 for any result that is not ok, else 0. */
export function exitCode(results, setupError) {
    if (setupError) return 2;
    return results.some(failed) ? 1 : 0;
}
