/**
 * What run.mjs keeps for one scenario. lua, files, exit, seconds and result are the columns
 * of the table. A result passes only when its ok is true.
 * @typedef {object} Result
 * @property {string} id
 * @property {string} lua the word of the verdict line, or none
 * @property {"ok" | "FAIL"} files
 * @property {"killed" | number | null} exit
 * @property {number} seconds
 * @property {"PASS" | "FAIL"} result
 * @property {boolean} ok
 * @property {string[]} failures the messages of judge, those of the flow in front
 * @property {{ failure: string, lines: string[] }[]} closest for a failure that has lines
 */

const COLUMNS = ["id", "lua", "files", "exit", "seconds", "result"];

function show(value) {
    return value === undefined || value === null || value === "" ? "-" : String(value);
}

function passed(result) {
    return result.ok === true;
}

/**
 * @param {string} header the first line of the table, as the caller wrote it
 * @param {Result[]} results one per scenario, in the order they ran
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
